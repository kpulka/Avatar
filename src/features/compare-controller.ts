/**
 * CompareController: plays the last answer twice, once with letters and once with frames from the local
 * Audio2Face server. Both tracks use exactly the same sound from `LastTurnBuffer`.
 *
 * Track A is the track that is heard first, whatever its source; `CompareResultEvent.order` names the sources.
 * A2F is asked before the first sound, so nothing plays when the server does not answer, and no pause between
 * the tracks gives away which one had to wait for it.
 *
 * One claim of `SpeechOutput` covers a whole run. When another speaker claims the output, or the visitor
 * speaks, the run is over.
 */
import type { FaceController } from '../lipsync/face-controller';
import type { FramesClip } from '../types/avatar';
import { predictFrames } from '../lipsync/a2f-backend';
import { encodeWav } from '../audio/pcm-to-wav';
import type { LastTurn, LastTurnBuffer } from './last-turn-buffer';
import type { Playback, SpeechOutput } from './speech-output';
import type { TypedEventBus, Unsub } from '../app/events';
import type { AppEvents, CompareResultEvent, CutReason } from '../app/app-types';
import { t } from '../app/copy';
import { errorKind, safeUrl } from '../app/safe-url';

export type CompareState = 'idle' | 'ready' | 'predicting' | 'playing-a' | 'playing-b' | 'done' | 'error';

const RUNNING: readonly CompareState[] = ['ready', 'predicting', 'playing-a', 'playing-b'];
/** Silence between the two tracks. */
const PAUSE_MS = 150;

export interface CompareControllerDeps {
  buffer: LastTurnBuffer;
  output: SpeechOutput;
  getFaceController: () => FaceController | null;
  getA2fUrl: () => string;
  events: TypedEventBus<AppEvents>;
  /** Injected for tests (defaults to setTimeout). */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  predict?: typeof predictFrames;
}

interface A2fPrepared {
  clip: FramesClip;
  predictMs: number;
}

/** Normalized RMS difference of two waveforms (0 = identical). */
export function rmsDiff(a: Float32Array, b: Float32Array): number {
  const length = Math.min(a.length, b.length);
  if (length === 0) return 0;
  let diffSum = 0;
  let baseSum = 0;
  for (let i = 0; i < length; i += 1) {
    const av = a[i] ?? 0; // i < length = min(a.length, b.length)
    const bv = b[i] ?? 0;
    const diff = av - bv;
    diffSum += diff * diff;
    baseSum += av * av;
  }
  const diffRms = Math.sqrt(diffSum / length);
  const baseRms = Math.sqrt(baseSum / length);
  return baseRms > 1e-9 ? diffRms / baseRms : diffRms;
}

export class CompareController {
  private state: CompareState = 'idle';
  private playback: Playback | null = null;
  /** Why `cancel()` ends the present run. Without it somebody else has ended the sound. */
  private cancelReason: CutReason | null = null;
  private readonly subscriptions: Unsub[] = [];
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly predict: typeof predictFrames;

  constructor(private readonly deps: CompareControllerDeps) {
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = deps.random ?? Math.random;
    this.predict = deps.predict ?? predictFrames;
    this.subscriptions.push(deps.events.on('transcript:user', () => this.cancel('user_interrupted')));
  }

  public getState(): CompareState {
    return this.state;
  }

  public canCompare(): boolean {
    if (this.isRunning()) return false;
    // Without an avatar a comparison makes no sense, and a moving mouth has to come to rest first.
    if (this.deps.getFaceController()?.getState() !== 'IDLE') return false;
    if (this.deps.output.sounding) return false;
    return this.deps.buffer.getLastTurn() !== null;
  }

  /** False when it could not start or failed. A run that was cancelled returns true. */
  public async run(options: { blind?: boolean } = {}): Promise<boolean> {
    const blind = options.blind === true;
    const turn = this.deps.buffer.getLastTurn();
    if (!this.canCompare() || !turn) return false;

    let endWait = (): void => undefined;
    let failed = false;
    /** Ends the upload and the wait for the prediction together with the run. */
    const upload = new AbortController();
    const playback = this.deps.output.claim('compare', {
      drained: () => endWait(),
      cancelled: (reason) => {
        upload.abort();
        endWait(); // otherwise run() would wait for ever
        if (!this.isRunning()) return; // the run had ended before
        this.setState('idle');
        this.deps.events.emit('compare:cancelled', this.cancelReason ?? reason);
      },
    });
    this.playback = playback;
    /** Queues one track and waits until it was heard, or until the run is over. */
    const untilHeard = (queue: () => void): Promise<void> =>
      new Promise((resolve) => {
        if (!playback.active) return resolve(); // its end was reported before this wait began
        endWait = resolve;
        queue();
      });
    playback.unlocked.catch((error: unknown) => {
      if (!playback.active) return;
      console.warn('[CompareController] The browser does not allow sound:', error);
      failed = true;
      this.failRun(t('toast.soundBlocked'));
      playback.cancel();
    });
    this.setState('ready');
    // A listener of any state can cancel at once, so look after each one before the next step.
    if (!playback.active) return true;

    const liveFirst = !blind || this.random() < 0.5;
    try {
      const a2f = await this.ensureA2f(turn, playback, upload.signal);
      if (!playback.active) return !failed;
      if (!a2f) {
        playback.cancel(); // nothing will be heard: a late refusal of sound has nothing to report
        return false;
      }
      for (const slot of ['playing-a', 'playing-b'] as const) {
        if (slot === 'playing-b') {
          await this.sleep(PAUSE_MS);
          if (!playback.active) return !failed;
        }
        this.setState(slot);
        if (!playback.active) return !failed;
        const live = (slot === 'playing-a') === liveFirst;
        await untilHeard(() => (live ? this.playLive(playback, turn) : this.playA2f(playback, turn, a2f)));
        if (!playback.active) return !failed;
      }
      const result = this.describe(turn, a2f, liveFirst, blind);
      this.setState('done');
      this.deps.events.emit('compare:result', result);
      return true;
    } catch (error) {
      if (!playback.active) return !failed;
      this.failRun(t('compare.failedToast', { message: (error as Error).message }));
      playback.cancel(); // what is queued of the broken track
      return false;
    }
  }

  /** Safe at any time: it ends only a running comparison, never the sound of somebody else. */
  public cancel(reason: CutReason = 'stopped'): void {
    if (!this.isRunning()) return;
    console.debug(`[CompareController] Replay cancelled (${reason}).`);
    this.cancelReason = reason; // not for the sound: nobody has interrupted an answer of the agent
    this.playback?.cancel();
    this.cancelReason = null;
  }

  public dispose(): void {
    for (const unsub of this.subscriptions.splice(0)) unsub();
  }

  private isRunning(): boolean {
    return RUNNING.includes(this.state);
  }

  private setState(state: CompareState): void {
    this.state = state;
    this.deps.events.emit('compare:state', state);
  }

  private describe(turn: LastTurn, a2f: A2fPrepared, liveFirst: boolean, blind: boolean): CompareResultEvent {
    const liveDurationSec = turn.chunks.reduce((sum, chunk) => sum + chunk.bytes.byteLength, 0) / 2 / turn.sampleRate;
    const a2fDurationSec = a2f.clip.frames.at(-1)?.timeSec ?? 0;
    return {
      order: liveFirst ? ['live', 'a2f'] : ['a2f', 'live'],
      blind,
      live: {},
      a2f: {
        predictMs: a2f.predictMs,
        frames: a2f.clip.frames.length,
        fps: a2f.clip.fps,
        rtf: liveDurationSec > 0 ? a2f.predictMs / (liveDurationSec * 1000) : undefined,
      },
      partial: a2fDurationSec > 0 && liveDurationSec > 0 ? a2fDurationSec < 0.8 * liveDurationSec : undefined,
    };
  }

  private playLive(playback: Playback, turn: LastTurn): void {
    for (const chunk of turn.chunks) playback.play(chunk.bytes, turn.sampleRate, { alignment: chunk.alignment });
  }

  private playA2f(playback: Playback, turn: LastTurn, a2f: A2fPrepared): void {
    turn.chunks.forEach((chunk, index) => {
      playback.play(chunk.bytes, turn.sampleRate, index === 0 ? { clip: a2f.clip } : null);
    });
  }

  private async ensureA2f(turn: LastTurn, playback: Playback, signal: AbortSignal): Promise<A2fPrepared | null> {
    this.setState('predicting');
    if (!playback.active) return null;
    const pcm = this.deps.buffer.concatPcm();
    if (!pcm) return this.failRun(t('compare.noAudioToast'));
    try {
      const { parsed, predictMs } = await this.predict(this.deps.getA2fUrl(), encodeWav(pcm, turn.sampleRate), { signal });
      if (!parsed.clip.frames.length) throw new Error('empty frames from /predict');
      return { clip: parsed.clip, predictMs };
    } catch (error) {
      if (!playback.active) return null;
      const url = safeUrl(this.deps.getA2fUrl());
      console.warn('[CompareController] /predict failed:', errorKind(error), url);
      return this.failRun(t('compare.a2fDownToast', { url }));
    }
  }

  /** A run reports one failure: a second one of the same moment says nothing. */
  private failRun(message: string): null {
    if (this.state === 'error') return null;
    this.setState('error');
    this.deps.events.emit('toast', { message, type: 'error' });
    return null;
  }
}
