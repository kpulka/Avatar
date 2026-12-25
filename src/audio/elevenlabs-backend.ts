/**
 * ElevenLabsBackend: an ElevenLabs agent as a `VoiceBackend`.
 *
 * It translates messages and formats, nothing else. Playback, turns, limits and errors for the visitor belong to
 * `VoiceSession`. Every call gets its own socket client, so nothing survives from one call into the next.
 */
import type { CharAlignment } from '../types/avatar';
import type { AudioEventPayload } from '../types/audio';
import type { VoiceAudioChunk, VoiceBackend, VoiceBackendEvents } from '../types/voice';
import { normalizeAlignmentPayload } from './alignment-normalize';
import { rescaleAlignmentToAudio } from './alignment-rescale';
import { MIC_RATE, base64ToPcmBytes, int16ToBase64 } from './pcm-resampler';
import { formatName, RawWssClient, type WireTap, type WssClientCallbacks } from './raw-wss-client';
import { ulawToPcm16 } from './ulaw';

export interface AudioFormat {
  codec: 'pcm' | 'ulaw';
  sampleRate: number;
}

const DEFAULT_FORMAT: AudioFormat = { codec: 'pcm', sampleRate: 16000 };
const NO_SOUND = new Uint8Array(0);
/** Chunks shorter than this often carry the letters of their neighbour. Their times say nothing. */
const MIN_CHECKED_MS = 150;

/** `pcm_44100` or `ulaw_8000`; null for everything else. */
export function parseAudioFormat(name: string): AudioFormat | null {
  const match = /^(pcm|ulaw)_(\d+)$/.exec(name);
  const sampleRate = Number(match?.[2] ?? 0);
  return match && sampleRate > 0 ? { codec: match[1] as AudioFormat['codec'], sampleRate } : null;
}

export class ElevenLabsBackend implements VoiceBackend {
  private client: RawWssClient | null = null;

  /** `listen` is asked at the start of every call whether somebody wants to follow its messages. */
  constructor(
    private readonly getAgentId: () => string,
    private readonly listen?: (agentId: string) => WireTap | undefined
  ) {}

  public connect(events: VoiceBackendEvents, signal: AbortSignal): void {
    if (signal.aborted) return;
    let format = DEFAULT_FORMAT;
    let chunkNo = 0;
    const agentId = this.getAgentId();
    const callbacks: WssClientCallbacks = {
      onMetadata: ({ conversationId, outputFormat, inputFormat }) => {
        const known = outputFormat ? parseAudioFormat(outputFormat) : format;
        if (!known)
          console.warn(
            `[ElevenLabs] Unknown audio format '${formatName(outputFormat ?? '')}', reading it as ${format.codec}_${format.sampleRate}.`
          );
        format = known ?? format;
        if (inputFormat && inputFormat !== `pcm_${MIC_RATE}`) {
          console.warn(`[ElevenLabs] The agent expects '${formatName(inputFormat)}', the microphone sends pcm_${MIC_RATE}.`);
        }
        events.ready(conversationId);
      },
      onAudioChunk: (payload) => events.audio(readChunk(payload, format, chunkNo++)),
      onInterruption: (firstValidEventId) => events.interrupted(firstValidEventId),
      onReplyDone: () => events.replyDone(),
      onUserTranscript: (text) => events.userText(text),
      onAgentResponse: (text) => events.agentText(text, false),
      onAgentCorrection: (text) => events.agentText(text, true),
      onToolCall: (call) => events.toolCall(call),
      onStateChange: (state) => {
        if (state === 'reconnecting') events.reconnecting();
      },
      onEnded: (reason) => events.ended(reason),
    };
    const client = new RawWssClient(agentId, callbacks, this.listen?.(agentId));
    this.client = client;
    signal.addEventListener(
      'abort',
      () => {
        client.disconnect();
        if (this.client === client) this.client = null;
      },
      { once: true }
    );
    client.connect();
  }

  public sendMic(pcm: Int16Array): void {
    this.client?.sendUserAudio(int16ToBase64(pcm));
  }

  public sendToolResult(id: string, result: string, isError: boolean): void {
    this.client?.sendToolResult(id, result, isError);
  }
}

function readChunk(payload: AudioEventPayload, format: AudioFormat, chunkNo: number): VoiceAudioChunk {
  const bytes = payload.audio_base_64 ? base64ToPcmBytes(payload.audio_base_64) : NO_SOUND;
  const pcm = format.codec === 'ulaw' ? ulawToPcm16(bytes) : bytes;
  const { sampleRate } = format;
  const audioMs = (pcm.length / 2 / sampleRate) * 1000;
  const letters = pcm.length > 0 ? normalizeAlignmentPayload(payload) : null;
  if (pcm.length > 0) traceTiming(letters, audioMs, chunkNo);
  return {
    pcm,
    sampleRate,
    alignment: letters && rescaleAlignmentToAudio(letters, audioMs),
    eventId: payload.event_id ?? Infinity, // without an id a chunk never counts as old
    isLast: payload.is_final === true,
  };
}

/** Letter times that do not fit the sound are the first thing to look at when the lips are late. */
function traceTiming(letters: CharAlignment | null, audioMs: number, chunkNo: number): void {
  const last = letters ? letters.chars.length - 1 : -1;
  const lettersMs = letters ? (letters.char_start_times_ms[last] ?? 0) + (letters.char_durations_ms[last] ?? 0) : 0;
  const share = lettersMs / audioMs;
  const line = `[AlignDiag] #${chunkNo} audio=${audioMs.toFixed(0)}ms letters=${lettersMs.toFixed(0)}ms`;
  if (!letters) console.warn(`${line}: no letter times, the lips follow the loudness`);
  else if (audioMs >= MIN_CHECKED_MS && (share < 0.5 || share > 2.5)) console.warn(`${line}: the times do not fit the sound`);
  else if (chunkNo < 4) console.debug(line);
}
