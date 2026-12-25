/**
 * SpeechOutput: the only caller of `AudioEngine.playChunk` and `AudioEngine.hardStop`.
 *
 * Whoever wants the avatar to speak claims the output first. A new claim ends the old one: its sound stops,
 * the mouth closes, its owner is told. Sound and mouth data of one chunk go out together on one clock.
 */
import type { AudioEngine } from '../audio/audio-engine';
import { createAudibleClock } from '../audio/audible-clock';
import type { FaceController } from '../lipsync/face-controller';
import type { TypedEventBus } from '../app/events';
import type { Answer, AppEvents, CutReason } from '../app/app-types';
import type { AnimationMode, CharAlignment, FramesClip } from '../types/avatar';
import { watchSound, type SoundWatchHooks } from './sound-watch';

export type SpeechOwner = 'live' | 'demo' | 'compare' | 'studio';

/** What the mouth does with the sound: letters with times, or finished frames. */
export type Mouth = { alignment: CharAlignment } | { clip: FramesClip };

export interface PlaybackHooks {
  /** Everything queued so far was heard. Fires again when more sound was queued afterwards. */
  drained?(): void;
  /** Another claim or `cancel()` ended this playback. Fires once. */
  cancelled?(): void;
}

export interface Playback {
  /** False as soon as somebody else has claimed the output, or after `cancel()`. */
  readonly active: boolean;
  /** Settles when the browser allows sound; rejects when it does not. Nobody has to wait for it. */
  readonly unlocked: Promise<void>;
  /**
   * Queues one chunk. Returns its start on the audio clock in seconds, 0 when the playback is over.
   * Who sends an answer in several chunks names it with each of them.
   */
  play(pcm: Uint8Array, sampleRate: number, mouth: Mouth | null, answer?: Answer): number;
  cancel(reason?: CutReason): void;
}

export interface SpeechOutputDeps {
  engine: AudioEngine;
  face: () => FaceController | null;
  events: TypedEventBus<AppEvents>;
  /** Called on a change only: sound begins, or it was heard to its end or stopped. */
  onSounding?: (owner: SpeechOwner, sounding: boolean) => void;
  /** Time that is heard now. For tests; the default follows the output latency. */
  heardSec?: () => number;
}

interface Claim {
  owner: SpeechOwner;
  hooks: PlaybackHooks;
}

/** A timer can fire a moment early; look again after this long. */
const RECHECK_MS = 10;

export class SpeechOutput {
  private current: Claim | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private isSounding = false;
  private endWatch: (() => void) | null = null;
  private readonly heardSec: () => number;

  constructor(private readonly deps: SpeechOutputDeps) {
    this.heardSec = deps.heardSec ?? createAudibleClock(deps.engine.ctx);
  }

  /** Something is queued or heard now. */
  public get sounding(): boolean {
    return this.isSounding;
  }

  /** Who claimed the output last. Stays after the sound has ended, until `cancel()` or the next claim. */
  public owner(): SpeechOwner | null {
    return this.current?.owner ?? null;
  }

  /** For somebody who needs running sound also while nothing is queued: a call. */
  public watch(hooks: SoundWatchHooks): () => void {
    return watchSound(this.deps.engine, hooks);
  }

  /** Call it directly in the click handler, before the first `await`: browsers allow sound only then. */
  public claim(owner: SpeechOwner, hooks: PlaybackHooks = {}): Playback {
    this.cancel('replaced');
    const unlocked = this.deps.engine.unlock();
    unlocked.catch(() => undefined); // who does not wait for it must not get an unhandled rejection
    const claim: Claim = { owner, hooks };
    this.current = claim;
    const isActive = (): boolean => this.current === claim;
    return {
      get active() {
        return isActive();
      },
      unlocked,
      play: (pcm, sampleRate, mouth, answer) => (isActive() ? this.play(claim, pcm, sampleRate, mouth, answer) : 0),
      cancel: (reason) => {
        if (isActive()) this.cancel(reason);
      },
    };
  }

  /** Ends the present playback, whoever owns it. Sound that was not heard yet is cut and reported. */
  public cancel(reason: CutReason = 'stopped'): void {
    const ended = this.current;
    if (!ended) return;
    const isCut = this.deps.engine.getTailTime() > this.heardSec();
    this.current = null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.deps.engine.hardStop();
    this.deps.face()?.onInterruption();
    if (isCut) this.deps.events.emit('speech:interruption', reason);
    this.setSounding(ended.owner, false);
    ended.hooks.cancelled?.();
  }

  private play(claim: Claim, pcm: Uint8Array, sampleRate: number, mouth: Mouth | null, answer?: Answer): number {
    const { engine, events } = this.deps;
    const startTime = engine.playChunk(pcm, sampleRate);
    const epoch = engine.getEpoch();
    const face = this.deps.face();
    if (face && mouth) {
      // The data decides about the track. Nobody has to restore a mode afterwards.
      const mode: AnimationMode = 'clip' in mouth ? 'frames' : 'viseme';
      if (face.getAnimationMode() !== mode) face.setAnimationMode(mode);
      if ('clip' in mouth) face.feedFrames(mouth.clip, startTime, epoch);
      else face.onAudioChunk(mouth.alignment, startTime, epoch);
    }
    this.setSounding(claim.owner, true);
    this.waitUntilHeard(claim);
    if (mouth && 'alignment' in mouth && claim.owner !== 'compare') {
      events.emit('audio:chunk', { bytes: pcm, alignment: mouth.alignment, epoch, startTime, sampleRate, answer });
    }
    return startTime;
  }

  private waitUntilHeard(claim: Claim): void {
    if (this.timer !== null) clearTimeout(this.timer);
    const restMs = (this.deps.engine.getTailTime() - this.heardSec()) * 1000;
    this.timer = setTimeout(
      () => {
        this.timer = null;
        if (this.deps.engine.getTailTime() > this.heardSec()) {
          this.waitUntilHeard(claim);
          return;
        }
        this.setSounding(claim.owner, false);
        claim.hooks.drained?.();
      },
      Math.max(RECHECK_MS, restMs)
    );
  }

  private setSounding(owner: SpeechOwner, sounding: boolean): void {
    if (this.isSounding === sounding) return;
    this.isSounding = sounding;
    this.endWatch?.();
    // While the clock stands nothing is ever heard to its end, so the claim ends without an error.
    this.endWatch = sounding ? this.watch({ lost: () => this.cancel() }) : null;
    this.deps.onSounding?.(owner, sounding);
  }
}
