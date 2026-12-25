import { vi } from 'vitest';
import { TypedEventBus } from '../../src/app/events';
import type { AppEvents } from '../../src/app/app-types';
import { SpeechOutput, type SpeechOwner } from '../../src/features/speech-output';
import type { AnimationMode, CharAlignment, FramesClip } from '../../src/types/avatar';

export const RATE = 16000;
/** `ms` of sound at 16 kHz. `mark` is the first byte, so that a test can recognise the chunk. */
export function sound(ms: number, mark = 1): Uint8Array {
  const pcm = new Uint8Array((RATE / 1000) * ms * 2);
  pcm[0] = mark;
  return pcm;
}
export const letters = (text = 'ab'): CharAlignment => ({
  chars: [...text],
  char_start_times_ms: [...text].map((_, i) => i * 50),
  char_durations_ms: [...text].map(() => 50),
  source: 'elevenlabs',
});
export const CLIP: FramesClip = {
  frames: [
    { timeSec: 0, weights: { jawOpen: 0.2 } },
    { timeSec: 0.05, weights: { jawOpen: 0.4 } },
  ],
  fps: 30,
  shapes: ['jawOpen'],
  carriesEyes: false,
};

export interface SpeechFixtureOptions {
  /** The way from the audio clock to the ear. */
  latencySec?: number;
  events?: TypedEventBus<AppEvents>;
  onSounding?: (owner: SpeechOwner, sounding: boolean) => void;
}

/**
 * A real `SpeechOutput` on a double of the engine and of the face. The audio clock follows the fake timers of Vitest,
 * so call `vi.useFakeTimers()` first. `clock.suspended = true` lets it stand still, like a phone call on iOS.
 */
export function speechFixture({ latencySec = 0, events = new TypedEventBus<AppEvents>(), onSounding }: SpeechFixtureOptions = {}) {
  const zero = performance.now();
  let stoodAt = 0;
  let suspended = false;
  const now = (): number => (suspended ? stoodAt : (performance.now() - zero) / 1000);
  const clock = {
    set suspended(value: boolean) {
      stoodAt = now();
      suspended = value;
    },
  };
  const stateListeners = new Set<() => void>();
  let tail = 0;
  let epoch = 0;
  const played: number[] = [];
  const engine = {
    ctx: {
      get currentTime() {
        return now();
      },
      outputLatency: latencySec,
      baseLatency: 0,
    },
    isRunning: true,
    onStateChange: (listener: () => void) => {
      stateListeners.add(listener);
      return () => void stateListeners.delete(listener);
    },
    unlock: vi.fn(async () => undefined),
    playChunk: vi.fn((pcm: Uint8Array, rate: number) => {
      const start = Math.max(now(), tail);
      tail = start + pcm.length / 2 / rate;
      played.push(pcm[0] ?? 0);
      return start;
    }),
    hardStop: vi.fn(() => {
      epoch += 1;
      tail = 0;
    }),
    getEpoch: () => epoch,
    getTailTime: () => tail,
    hasPendingAudio: () => tail > now(),
  };
  /** The browser stops or starts the audio context and says so. `unlock` alone changes nothing, as outside of a click. */
  const setRunning = (running: boolean): void => {
    clock.suspended = !running;
    engine.isRunning = running;
    for (const listener of [...stateListeners]) listener();
  };
  let mode: AnimationMode = 'viseme';
  const face = {
    getAnimationMode: () => mode,
    setAnimationMode: vi.fn((next: AnimationMode) => void (mode = next)),
    onAudioChunk: vi.fn(),
    feedFrames: vi.fn(),
    onInterruption: vi.fn(),
    getState: vi.fn(() => 'IDLE'),
  };
  const sounding: Array<[SpeechOwner, boolean]> = [];
  const output = new SpeechOutput({
    engine: engine as never,
    face: () => face as never,
    events,
    onSounding: (owner, on) => {
      sounding.push([owner, on]);
      onSounding?.(owner, on);
    },
  });
  return { output, engine, face, events, sounding, played, clock, setRunning, stateListeners };
}

/** The parts of `document` that `watchSound` uses, for tests without a DOM. */
export function pageStub(): EventTarget & { hidden: boolean } {
  const page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', page);
  return page;
}
