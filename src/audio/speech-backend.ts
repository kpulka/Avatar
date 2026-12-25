import { SpeechBackend, CharAlignment } from '../types/avatar';
import { RawWssClient } from './raw-wss-client';
import { MicCapture } from './mic-capture';
import { AudioEngine } from './audio-engine';
import { base64ToPcmBytes, int16ToBase64 } from './pcm-resampler';
import { AudioEventPayload } from '../types/audio';
import { generateEnergyFallbackAlignment, detectSpeechBounds } from './energy-fallback';
import { normalizeAlignmentPayload } from './alignment-normalize';
import { rescaleAlignmentToAudio } from './alignment-rescale';
import { ulawToPcm16 } from './ulaw';

/** What `MicCapture` sends. */
const MIC_FORMAT = 'pcm_16000';
/** After the "Interrupt" button: this long without a chunk means that the skipped answer is over. */
const SKIP_QUIET_MS = 2000;

export class MicAccessError extends Error {
  public readonly reason: 'denied' | 'not-found' | 'other';
  constructor(cause: unknown) {
    const name = (cause as { name?: string } | null)?.name;
    const reason =
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'denied'
        : name === 'NotFoundError' || name === 'OverconstrainedError'
          ? 'not-found'
          : 'other';
    super(
      reason === 'denied'
        ? 'Microphone access is blocked. Allow it via the icon in the address bar, then press Start again.'
        : reason === 'not-found'
          ? 'No microphone was found. Connect one and press Start again.'
          : 'The microphone could not be started.'
    );
    this.name = 'MicAccessError';
    this.reason = reason;
  }
}

/** End of the last character minus the start of the first (ms) — the span the text claims to cover. */
function alignmentSpanMs(alignment: CharAlignment): number {
  const n = alignment.chars.length;
  if (n === 0 || alignment.char_durations_ms.length !== n) return 0;
  return (alignment.char_start_times_ms[n - 1] ?? 0) + (alignment.char_durations_ms[n - 1] ?? 0);
}

export class ElevenAgentsSpeechBackend implements SpeechBackend {
  public onAudioChunk: (
    pcm: ArrayBuffer,
    alignment: CharAlignment,
    epoch: number,
    scheduledStartTime: number | undefined,
    sampleRate: number
  ) => void = () => {};
  public onError: (err: Error) => void = () => {};
  public onInterruption: (reason: string) => void = () => {};
  public onUserTranscript: (text: string) => void = () => {};
  public onAgentResponse: (text: string) => void = () => {};
  /** Corrected agent text after a barge-in (what was actually spoken); replaces the stale caption. */
  public onAgentCorrection: (text: string) => void = () => {};
  public onStateChange: (state: 'listening' | 'speaking' | 'thinking' | 'idle') => void = () => {};

  private readonly wssClient: RawWssClient;
  private readonly micCapture: MicCapture;
  private readonly audioEngine: AudioEngine;

  private isRunning = false;
  private startPromise: Promise<void> | null = null;
  private startGeneration = 0;
  private isMuted = false;
  private agentOutputSampleRate = 16000; // default 16000 for ElevenLabs ConvAI, adapted from metadata
  private agentOutputIsUlaw = false;

  // Audio that must not be heard any more (docs/2, "Which audio is dropped")
  /** Audio with a lower event id belongs to an answer that the server has interrupted. */
  private firstValidEventId = 0;
  /** An answer has begun and its end was not seen. */
  private replyOpen = false;
  /** Set while the rest of an answer that the visitor skipped is dropped. */
  private skipTimer: ReturnType<typeof setTimeout> | undefined;

  // AV sync diagnostics (docs/3): state per utterance (epoch)
  private diagChunkIndex = 0;
  private diagEpoch = -1;
  private diagPrevChunkEndSec = 0;

  constructor(
    audioEngine: AudioEngine,
    private readonly getAgentId: () => string
  ) {
    this.audioEngine = audioEngine;
    this.micCapture = new MicCapture(this.audioEngine.ctx);
    this.wssClient = new RawWssClient(this.getAgentId());

    this.setupWssListeners();
  }

  private setupWssListeners(): void {
    this.wssClient.setCallbacks({
      onError: (err) => this.onError(err),
      onMetadata: (format) => {
        // A new conversation: its event ids start again, and an open answer of the one before will never go on.
        this.firstValidEventId = 0;
        this.endReply();

        if (format.inputFormat && format.inputFormat !== MIC_FORMAT) {
          console.warn(`[SpeechBackend] the agent expects '${format.inputFormat}' from the microphone, but this app sends ${MIC_FORMAT}.`);
        }

        const f = format.outputFormat;
        if (!f) return;
        const match = /^(pcm|ulaw)_(\d+)$/.exec(f);
        if (match && Number(match[2]) > 0) {
          this.agentOutputIsUlaw = match[1] === 'ulaw';
          this.agentOutputSampleRate = Number(match[2]);
          console.debug(`[SpeechBackend] Agent audio format: ${f} -> ${this.agentOutputSampleRate} Hz`);
        } else {
          console.warn(
            `[SpeechBackend] unsupported agent output format '${f}' - keeping ${this.agentOutputSampleRate} Hz (expected pcm_<rate> or ulaw_<rate>).`
          );
        }
      },

      onAudioChunk: (payload: AudioEventPayload) => {
        // A chunk without an id is live: rather an old word than a lost answer.
        if ((payload.event_id ?? Infinity) < this.firstValidEventId) return;
        const isLast = payload.is_final === true;
        if (!payload.audio_base_64) {
          // Nothing to play or to decode, but it can still be the end of the answer.
          if (isLast) this.endReply();
          return;
        }
        if (this.skipTimer !== undefined) {
          if (isLast) this.endReply();
          else this.dropRestOfReply();
          return;
        }
        this.replyOpen = !isLast;

        const received = base64ToPcmBytes(payload.audio_base_64);
        const pcmBytes = this.agentOutputIsUlaw ? ulawToPcm16(received) : received;
        const epoch = this.audioEngine.getEpoch();
        const sampleRate = this.agentOutputSampleRate;

        // Play the audio through the Web Audio API at the proper sample rate
        const scheduledStartTime = this.audioEngine.playChunk(pcmBytes, sampleRate, epoch);

        this.onStateChange('speaking');

        // 1. Normalize the alignment metadata (aliases, units, guards) — pure function, unit-tested.
        let alignment: CharAlignment | null = normalizeAlignmentPayload(payload);

        // 1b. RESCALE to the audio axis (v1.1): the text span in the EL alignment chunk often does NOT equal
        // the audio length of the chunk (observed ratio 0.56-2.5x). Text slices are disjoint, so the
        // error accumulates → drift in long sentences. We scale character times so that the end of the
        // last character coincides with the end of the audio chunk (inner proportions preserved).
        // The ratio BEFORE the rescale is the honest telemetry number: after it the ratio is ~1.0 by
        // construction and can never flag anything (17-05 reads rawRatio from the AlignDiag log).
        let rawRatio = -1;
        if (alignment && alignment.source === 'elevenlabs') {
          const audioDurMs = (pcmBytes.byteLength / 2 / sampleRate) * 1000;
          rawRatio = alignmentSpanMs(alignment) / audioDurMs;
          // Anchor on the audible speech (onset/offset) when it can be detected; leading and trailing
          // silence are then not smeared into the words. Falls back to the whole chunk otherwise.
          alignment = rescaleAlignmentToAudio(alignment, audioDurMs, detectSpeechBounds(pcmBytes, sampleRate));
        }

        // 2. FALLBACK: if the ElevenLabs server did not attach alignment metadata or it is empty,
        // we generate a natural alignment straight from the PCM audio sample energy!
        if (!alignment || alignment.chars.length === 0) {
          alignment = generateEnergyFallbackAlignment(pcmBytes, sampleRate);
        }

        this.diagnoseSync(alignment, pcmBytes, epoch, scheduledStartTime, rawRatio);

        this.onAudioChunk(pcmBytes.buffer as ArrayBuffer, alignment, epoch, scheduledStartTime, sampleRate);
      },

      onInterruption: (firstValidEventId) => {
        console.debug(`[SpeechBackend] Interruption from the server, audio is valid from event ${firstValidEventId}`);
        this.firstValidEventId = Math.max(this.firstValidEventId, firstValidEventId);
        // The server has stopped the answer itself, so a skip by the button ends too: going on would swallow the next answer.
        this.endReply();
        this.audioEngine.hardStop();
        this.onInterruption('user_interrupted');
        this.onStateChange('listening');
      },

      onReplyDone: () => this.endReply(),

      onEnded: () => {
        // No hardStop: the last sentence is heard to its end.
        this.isRunning = false;
        this.endReply();
        this.micCapture.stop();
        this.onStateChange('idle');
      },

      onUserTranscript: (text: string) => {
        this.endReply();
        this.onUserTranscript(text);
        this.onStateChange('thinking');
      },

      onAgentResponse: (text: string) => {
        console.debug(`[SpeechBackend] Agent response: ${text}`);
        this.onAgentResponse(text);
      },

      onAgentCorrection: (text: string) => {
        this.onAgentCorrection(text);
      },

      onVadScore: (score: number) => {
        if (score > 0.5 && !this.audioEngine.hasPendingAudio()) {
          this.onStateChange('listening');
        }
      },

      onStateChange: (netState) => {
        if (netState === 'disconnected') {
          this.onStateChange('idle');
        }
      },
    });
  }

  /** The present answer is over, so nothing of it is left to drop. */
  private endReply(): void {
    this.replyOpen = false;
    clearTimeout(this.skipTimer);
    this.skipTimer = undefined;
  }

  /** Drops the present answer until its end is seen, or until no chunk has come for SKIP_QUIET_MS. */
  private dropRestOfReply(): void {
    clearTimeout(this.skipTimer);
    this.skipTimer = setTimeout(() => this.endReply(), SKIP_QUIET_MS);
  }

  public start(): Promise<void> {
    if (this.isRunning) return Promise.resolve();
    if (this.startPromise) return this.startPromise;
    const generation = this.startGeneration;
    const pending = this.startSession(generation);
    this.startPromise = pending;
    void pending
      .finally(() => {
        if (this.startPromise === pending) this.startPromise = null;
      })
      .catch(() => undefined);
    return pending;
  }

  private async startSession(generation: number): Promise<void> {
    this.isMuted = false; // a mute belongs to the call in which it was set
    try {
      await this.audioEngine.unlock();
    } catch (err) {
      if (generation !== this.startGeneration) return;
      throw err;
    }
    if (generation !== this.startGeneration) return;

    try {
      await this.micCapture.start((base64Chunk: string) => {
        if (!this.isMuted && this.isRunning) this.wssClient.sendUserAudio(base64Chunk);
      });
    } catch (err) {
      if (generation !== this.startGeneration) return;
      this.onStateChange('idle');
      throw new MicAccessError(err);
    }
    if (generation !== this.startGeneration) {
      this.micCapture.stop();
      return;
    }

    this.wssClient.connect(this.getAgentId());
    this.isRunning = true;
    this.onStateChange('listening');
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- SpeechBackend.stop() is Promise-returning; async keeps a throw a rejection
  public async stop(): Promise<void> {
    this.startGeneration++;
    this.endReply();
    if (!this.isRunning) return;

    this.isRunning = false;
    this.micCapture.stop();
    this.wssClient.disconnect();
    this.audioEngine.hardStop();
    this.onStateChange('idle');
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    console.debug(`[SpeechBackend] Microphone: ${muted ? 'muted' : 'active'}`);
  }

  public triggerInterruption(reason = 'client_interrupted'): void {
    console.debug(`[SpeechBackend] Forced interruption: ${reason}`);
    this.audioEngine.hardStop();
    // The server does not know about the button and goes on sending. When the last chunk is already here, nothing is left to drop.
    if (this.replyOpen) this.dropRestOfReply();
    this.onInterruption(reason);
    this.onStateChange('listening');
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public getIsRunning(): boolean {
    return this.isRunning;
  }

  /** Input device selection (F11) — applied on the next capture start. */
  public setInputDevice(deviceId: string | null): void {
    this.micCapture.setDeviceId(deviceId);
  }

  public async listInputDevices(): Promise<Array<{ id: string; label: string }>> {
    return this.micCapture.listDevices();
  }

  public getAudioEngine(): AudioEngine {
    return this.audioEngine;
  }

  /**
   * Actual sampleRate of the agent output for the current session (adapted from WSS metadata).
   * Used by LastTurnBuffer/the A/B comparison (F11) among others — never hardcode 44100.
   */
  public getOutputSampleRate(): number {
    return this.agentOutputSampleRate;
  }

  /**
   * AV sync diagnostics (v1.1): logs per chunk the ratio of the FINAL alignment span
   * (after the rescale to the audio axis) to the audio chunk length, and the gaps between chunks.
   * After the rescale the ratio should be ~1.0; deviations signal pathologies (fallback, empty chunk,
   * network jitter), not intentional drift (that is removed by rescaleAlignmentToAudio).
   * `rawRatio` is the same ratio measured BEFORE the rescale (the real drift signal, -1 when unknown);
   * it is logged as `raw=` and flagged when it falls outside the rescale clamp range [0.5, 2.5].
   */
  private diagnoseSync(alignment: CharAlignment, pcmBytes: Uint8Array, epoch: number, scheduledStartTime: number, rawRatio = -1): void {
    if (this.diagEpoch !== epoch) {
      this.diagEpoch = epoch;
      this.diagChunkIndex = 0;
      this.diagPrevChunkEndSec = 0;
    }
    const index = this.diagChunkIndex++;
    const samples = Math.floor(pcmBytes.byteLength / 2);
    const audioDurMs = (samples / this.agentOutputSampleRate) * 1000;

    const isFallback = alignment.source === 'energy-fallback';
    const n = alignment.chars.length;
    const alignEndMs =
      n > 0 && alignment.char_durations_ms.length === n
        ? (alignment.char_start_times_ms[n - 1] ?? 0) + (alignment.char_durations_ms[n - 1] ?? 0)
        : 0;
    const ratio = !isFallback && audioDurMs > 0 && alignEndMs > 0 ? alignEndMs / audioDurMs : -1;

    const gapMs = index > 0 ? (scheduledStartTime - this.diagPrevChunkEndSec) * 1000 : 0;
    if (scheduledStartTime > 0 && index === 0) this.diagPrevChunkEndSec = scheduledStartTime;
    if (scheduledStartTime > 0) {
      this.diagPrevChunkEndSec = Math.max(this.diagPrevChunkEndSec, scheduledStartTime + audioDurMs / 1000);
    }

    const flags: string[] = [];
    if (isFallback) flags.push('FALLBACK (no alignment from EL)');
    else if (alignEndMs <= 0) flags.push('empty alignment');
    // EL boundary chunks (<150 ms) tend to have slightly misaligned text/audio boundaries — skipped.
    else if (audioDurMs >= 150 && (ratio < 0.9 || ratio > 1.1)) flags.push(`ratio=${ratio.toFixed(2)} outside [0.9,1.1]`);
    // A mid-utterance gap (30..1500 ms) = jitter worth noting; otherwise a normal pause between turns.
    if (rawRatio > 0 && audioDurMs >= 150 && (rawRatio < 0.5 || rawRatio > 2.5))
      flags.push(`raw=${rawRatio.toFixed(2)} beyond the rescale clamp`);
    if (gapMs > 30 && gapMs < 1500) flags.push(`GAP ${gapMs.toFixed(0)}ms`);
    if (samples === 0) flags.push('empty chunk');

    // Dump of the first chunk of the utterance — a look at the times (after the rescale).
    if (index === 0) {
      console.debug(
        '[AlignDiag] first-chunk',
        JSON.stringify({
          epoch,
          audioDurMs: Math.round(audioDurMs),
          chars: alignment.chars.slice(0, 40).join('|'),
          startTimesMs: alignment.char_start_times_ms.slice(0, 20),
          dursMs: alignment.char_durations_ms.slice(0, 20),
        })
      );
    }

    const log =
      `[AlignDiag] e${epoch}#${index} audio=${audioDurMs.toFixed(0)}ms` +
      (isFallback
        ? ' align=fallback'
        : ` alignEnd=${alignEndMs.toFixed(0)}ms ratio=${ratio.toFixed(2)}${rawRatio > 0 ? ` raw=${rawRatio.toFixed(2)}` : ''} n=${n}`) +
      ` start=${scheduledStartTime.toFixed(3)}s` +
      (flags.length ? ` ⚠ ${flags.join(' | ')}` : ' ✓');
    if (flags.length) console.warn(log);
    else if (index < 4) console.debug(log);
  }

  /**
   * Simulates an agent utterance (for offline tests and demos without an active API key)
   */
  public triggerDemoSpeech(phrase = 'Hello, I am your interactive 3D avatar.'): void {
    const epoch = this.audioEngine.getEpoch();
    this.onStateChange('speaking');

    // Generate audio samples (modulated speech-like sound)
    const sampleRate = 44100;
    const durationSec = 2.4;
    const totalSamples = Math.floor(sampleRate * durationSec);
    const int16Buffer = new Int16Array(totalSamples);

    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      // Voiced sound with a speech envelope
      const envelope = Math.sin((t / durationSec) * Math.PI);
      const voice = 0.5 * Math.sin(2 * Math.PI * 140 * t) + 0.3 * Math.sin(2 * Math.PI * 280 * t) + 0.2 * Math.sin(2 * Math.PI * 420 * t);
      int16Buffer[i] = Math.floor(voice * envelope * 12000);
    }

    const base64 = int16ToBase64(int16Buffer);
    const pcmBytes = base64ToPcmBytes(base64);

    // Split the phrase into characters with approximate durations
    const chars = phrase.split('');
    const charTimes: number[] = [];
    const charDurs: number[] = [];

    const charDurationMs = (durationSec * 1000) / chars.length;

    for (let i = 0; i < chars.length; i++) {
      charTimes.push(i * charDurationMs);
      charDurs.push(charDurationMs);
    }

    const alignment: CharAlignment = {
      chars,
      char_start_times_ms: charTimes,
      char_durations_ms: charDurs,
    };

    const scheduled = this.audioEngine.playChunk(pcmBytes, sampleRate, epoch);
    this.onAudioChunk(pcmBytes.buffer as ArrayBuffer, alignment, epoch, scheduled, sampleRate);

    setTimeout(
      () => {
        if (!this.audioEngine.hasPendingAudio()) {
          // During a call the microphone is open. "idle" would offer a new call and take the mute button away.
          this.onStateChange(this.isRunning ? 'listening' : 'idle');
        }
      },
      durationSec * 1000 + 300
    );
  }
}
