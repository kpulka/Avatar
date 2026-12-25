import { describe, expect, it, vi } from 'vitest';
import { TypedEventBus } from '../src/app/events';
import { AppEvents, CompareResultEvent } from '../src/app/app-types';
import { CharAlignment, FramesClip } from '../src/types/avatar';
import { LastTurnBuffer } from '../src/features/last-turn-buffer';
import { CompareController, rmsDiff } from '../src/features/compare-controller';
import { createDefaultAnimationSources } from '../src/lipsync/animation-sources';
import { defined } from './helpers/defined';

const ALIGNMENT: CharAlignment = {
  chars: ['a', 'b'],
  char_start_times_ms: [0, 50],
  char_durations_ms: [50, 50],
  source: 'elevenlabs',
};

const CLIP: FramesClip = {
  frames: [
    { timeSec: 0, weights: { jawOpen: 0.2 } },
    { timeSec: 0.05, weights: { jawOpen: 0.4 } },
  ],
  fps: 30,
  shapes: ['jawOpen'],
  carriesEyes: false,
};

function makeEngine() {
  let epoch = 0;
  let tail = 0;
  return {
    ctx: { currentTime: 0 },
    playChunk: vi.fn((bytes: Uint8Array, sampleRate: number) => {
      tail += bytes.byteLength / 2 / sampleRate;
      return tail;
    }),
    hardStop: vi.fn(() => {
      epoch += 1;
      tail = 0;
    }),
    getEpoch: vi.fn(() => epoch),
    getTailTime: vi.fn(() => tail),
    hasPendingAudio: vi.fn(() => false),
  };
}

function makeFaceController(initial: 'viseme' | 'frames' = 'viseme') {
  const sequence: string[] = [];
  const modeAtLiveChunk: string[] = [];
  const modeAtFrames: string[] = [];
  let mode = initial;
  return {
    sequence,
    modeAtLiveChunk,
    modeAtFrames,
    faceController: {
      get mode() {
        return mode;
      },
      onAudioChunk: vi.fn(() => {
        sequence.push('live');
        modeAtLiveChunk.push(mode);
      }),
      feedFrames: vi.fn(() => {
        sequence.push('a2f');
        modeAtFrames.push(mode);
      }),
      getState: vi.fn(() => 'IDLE'),
      getAnimationMode: vi.fn(() => mode),
      setAnimationMode: vi.fn((next: 'viseme' | 'frames') => {
        mode = next;
      }),
      onInterruption: vi.fn(),
    },
  };
}

interface HarnessOptions {
  predict?: ReturnType<typeof vi.fn>;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  withTurn?: boolean;
  pendingAudio?: boolean;
  initialMode?: 'viseme' | 'frames';
}

function makeHarness(options: HarnessOptions = {}) {
  const events = new TypedEventBus<AppEvents>();
  const buffer = new LastTurnBuffer({ events });
  if (options.withTurn !== false) {
    events.emit('audio:chunk', {
      bytes: new Uint8Array([1, 2, 3, 4]),
      alignment: ALIGNMENT,
      epoch: 0,
      startTime: 0,
      sampleRate: 16000,
    });
    events.emit('audio:chunk', {
      bytes: new Uint8Array([5, 6, 7, 8]),
      alignment: ALIGNMENT,
      epoch: 0,
      startTime: 0,
      sampleRate: 16000,
    });
    events.emit('transcript:agent', 'Test turn');
  }

  const engine = makeEngine();
  if (options.pendingAudio) engine.hasPendingAudio.mockReturnValue(true);
  const { faceController, sequence, modeAtLiveChunk, modeAtFrames } = makeFaceController(options.initialMode);
  const predict = options.predict ?? vi.fn(async () => ({ parsed: { clip: CLIP }, predictMs: 120 }));
  const results: CompareResultEvent[] = [];
  events.on('compare:result', (result) => results.push(result));

  const controller = new CompareController({
    buffer,
    audioEngine: engine as never,
    getFaceController: () => faceController as never,
    getA2fUrl: () => 'http://127.0.0.1:8000',
    events,
    sleep: options.sleep ?? (async () => undefined),
    random: options.random ?? (() => 0.1),
    predict: predict as never,
  });

  return { events, buffer, engine, faceController, sequence, modeAtLiveChunk, modeAtFrames, predict, results, controller };
}

describe('AnimationSourceRegistry', () => {
  it('registers the built-in sources and accepts a2f-cloud as data (F10)', () => {
    const registry = createDefaultAnimationSources();
    expect(registry.list().map((spec) => spec.id)).toEqual(['viseme', 'a2f-local']);

    registry.register({
      id: 'a2f-cloud',
      label: 'A2F (cloud)',
      short: 'A2F',
      available: () => true,
      apply: (ctx) => ctx.setSource('frames'),
    });
    expect(registry.list().map((spec) => spec.id)).toContain('a2f-cloud');
    expect(registry.get('a2f-cloud')?.short).toBe('A2F');
  });
});

describe('LastTurnBuffer sample rate', () => {
  it('preserves two seconds of 44100 Hz audio', () => {
    const events = new TypedEventBus<AppEvents>();
    const buffer = new LastTurnBuffer({ events });
    for (let i = 0; i < 2; i++) {
      events.emit('audio:chunk', { bytes: new Uint8Array(44100 * 2), alignment: ALIGNMENT, epoch: 0, startTime: i, sampleRate: 44100 });
    }
    const turn = buffer.getLastTurn()!;
    expect(turn.sampleRate).toBe(44100);
    expect(turn.chunks.reduce((sum, chunk) => sum + chunk.bytes.byteLength, 0) / 2 / turn.sampleRate).toBe(2);
    expect(buffer.getDurationSec()).toBe(2);
  });

  it('starts again when the rate changes: a turn has one rate, or the replay gets the wrong pitch', () => {
    const events = new TypedEventBus<AppEvents>();
    const buffer = new LastTurnBuffer({ events });
    // An answer of the agent (16 kHz), then a sample phrase of the Studio (44.1 kHz).
    for (const sampleRate of [16000, 16000, 44100]) {
      events.emit('audio:chunk', { bytes: new Uint8Array(sampleRate * 2), alignment: ALIGNMENT, epoch: 0, startTime: 0, sampleRate });
    }
    const turn = buffer.getLastTurn()!;
    expect(turn.chunks).toHaveLength(1);
    expect(turn.sampleRate).toBe(44100);
    expect(buffer.getDurationSec()).toBe(1);
  });
});

describe('CompareController', () => {
  it('blocks the comparison when there is no avatar (review A1 / P2)', () => {
    const events = new TypedEventBus<AppEvents>();
    const buffer = new LastTurnBuffer({ events });
    events.emit('audio:chunk', {
      bytes: new Uint8Array([1, 2, 3, 4]),
      alignment: ALIGNMENT,
      epoch: 0,
      startTime: 0,
      sampleRate: 16000,
    });
    events.emit('transcript:agent', 'Test turn');

    const controller = new CompareController({
      buffer,
      audioEngine: makeEngine() as never,
      getFaceController: () => null,
      getA2fUrl: () => 'http://127.0.0.1:8000',
      events,
      sleep: async () => undefined,
      random: () => 0.1,
      predict: vi.fn() as never,
    });

    expect(controller.canCompare()).toBe(false);
  });

  it('plays the same turn in both lanes, in the same byte order', async () => {
    const harness = makeHarness();
    const ok = await harness.controller.run();

    expect(ok).toBe(true);
    expect(harness.controller.getState()).toBe('done');

    // 2 chunks × 2 lanes
    expect(harness.engine.playChunk).toHaveBeenCalledTimes(4);
    const calls = harness.engine.playChunk.mock.calls;
    expect(Array.from(defined(calls[0])[0])).toEqual([1, 2, 3, 4]);
    expect(Array.from(defined(calls[2])[0])).toEqual([1, 2, 3, 4]);
    expect(Array.from(defined(calls[1])[0])).toEqual([5, 6, 7, 8]);
    expect(Array.from(defined(calls[3])[0])).toEqual([5, 6, 7, 8]);
    expect(defined(calls[0])[1]).toBe(defined(calls[2])[1]);

    expect(harness.faceController.onAudioChunk).toHaveBeenCalledTimes(2);
    expect(harness.faceController.feedFrames).toHaveBeenCalledTimes(1);
    expect(harness.sequence).toEqual(['live', 'live', 'a2f']);
    expect(harness.results).toHaveLength(1);
    expect(defined(harness.results[0]).order).toEqual(['live', 'a2f']);
    expect(defined(harness.results[0]).a2f.predictMs).toBe(120);
    expect(defined(harness.results[0]).a2f.frames).toBe(2);
  });

  it('blind randomizes the presentation, but the report keeps the lane mapping', async () => {
    const harness = makeHarness({ random: () => 0.9 });
    await harness.controller.run({ blind: true });

    expect(defined(harness.results[0]).order).toEqual(['a2f', 'live']);
    expect(harness.sequence[0]).toBe('a2f');
    expect(harness.faceController.feedFrames).toHaveBeenCalledTimes(1);
  });

  it.each([
    { first: 'live', random: 0.1 },
    { first: 'a2f', random: 0.9 },
  ])('asks A2F before any sound; track A is the track that is heard first ($first)', async ({ first, random }) => {
    const harness = makeHarness({ random: () => random });
    const states: string[] = [];
    harness.events.on('compare:state', (state) => states.push(state));
    const stateAtSound: string[] = [];
    const play = harness.engine.playChunk.getMockImplementation()!;
    harness.engine.playChunk.mockImplementation((bytes, sampleRate) => {
      stateAtSound.push(harness.controller.getState());
      return play(bytes, sampleRate);
    });

    await harness.controller.run({ blind: true });

    expect(states).toEqual(['ready', 'predicting', 'playing-a', 'playing-b', 'done']);
    expect(stateAtSound).toEqual(['playing-a', 'playing-a', 'playing-b', 'playing-b']);
    expect(harness.sequence[0]).toBe(first);
    expect(defined(harness.results[0]).order[0]).toBe(first);
  });

  it('an interruption during the prediction ends the comparison before any sound', async () => {
    let answer!: () => void;
    const predict = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ parsed: { clip: CLIP }, predictMs: 120 });
        })
    );
    const harness = makeHarness({ predict });

    const running = harness.controller.run();
    expect(harness.controller.getState()).toBe('predicting');
    harness.events.emit('speech:interruption', 'user');
    expect(harness.controller.getState()).toBe('idle');

    answer();
    expect(await running).toBe(true);
    expect(harness.engine.playChunk).not.toHaveBeenCalled();
    expect(harness.controller.getState()).toBe('idle');
  });

  it.each([
    { order: 'LIVE first', random: 0.1, during: 'playing-a', track: 1 },
    { order: 'LIVE first', random: 0.1, during: 'playing-b', track: 2 },
    { order: 'A2F first', random: 0.9, during: 'playing-a', track: 1 },
    { order: 'A2F first', random: 0.9, during: 'playing-b', track: 2 },
  ])('an interruption during $during ($order) is the last word: no later state, no later sound', async ({ random, during, track }) => {
    const releases: Array<() => void> = [];
    const harness = makeHarness({ random: () => random, sleep: () => new Promise<void>((resolve) => releases.push(resolve)) });
    const states: string[] = [];
    harness.events.on('compare:state', (state) => states.push(state));

    const running = harness.controller.run({ blind: true });
    for (let i = 0; i < 20 && releases.length < 1; i++) await Promise.resolve();
    if (track === 2) {
      defined(releases[0])();
      for (let i = 0; i < 20 && releases.length < 2; i++) await Promise.resolve();
    }
    expect(states.at(-1)).toBe(during);
    expect(harness.engine.playChunk).toHaveBeenCalledTimes(2 * track);

    harness.events.emit('speech:interruption', 'user');
    for (const release of releases) release();
    expect(await running).toBe(true);
    expect(states.at(-1)).toBe('idle');
    expect(states.filter((state) => state === 'idle')).toHaveLength(1);
    expect(harness.engine.playChunk).toHaveBeenCalledTimes(2 * track);
    expect(harness.results).toHaveLength(0);
    expect(harness.faceController.mode).toBe('viseme');
  });

  it('a new audio:chunk (LIVE turn) cancels the replay — hardStop is the safety net', async () => {
    let release = null as (() => void) | null;
    const harness = makeHarness({
      sleep: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    });

    const running = harness.controller.run();
    await Promise.resolve();
    await Promise.resolve();

    const hardStopsBefore = harness.engine.hardStop.mock.calls.length;
    harness.events.emit('audio:chunk', {
      bytes: new Uint8Array([9, 9]),
      alignment: ALIGNMENT,
      epoch: 1,
      startTime: 0,
      sampleRate: 16000,
    });
    expect(harness.engine.hardStop.mock.calls.length).toBe(hardStopsBefore + 1);
    expect(harness.controller.getState()).toBe('idle');

    release?.();
    await running;
    expect(harness.faceController.feedFrames).not.toHaveBeenCalled();
  });

  it('predict offline → error state, no write to FaceDriver in lane B', async () => {
    const failingPredict = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const harness = makeHarness({ predict: failingPredict });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const ok = await harness.controller.run();
    warn.mockRestore();

    expect(ok).toBe(false);
    expect(harness.controller.getState()).toBe('error');
    expect(harness.faceController.feedFrames).not.toHaveBeenCalled();
    expect(harness.results).toHaveLength(0);
  });

  it('predict offline → nothing is played, also not the LIVE track that would come first', async () => {
    const harness = makeHarness({
      predict: vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    });
    expect(await harness.controller.run()).toBe(false);
    expect(harness.engine.playChunk).not.toHaveBeenCalled();
    expect(harness.controller.getState()).toBe('error');
  });

  it('live lane renders visemes even when A2F mode is selected', async () => {
    const harness = makeHarness({ initialMode: 'frames' });
    expect(await harness.controller.run()).toBe(true);
    expect(harness.modeAtLiveChunk).toEqual(['viseme', 'viseme']);
    expect(harness.modeAtFrames).toEqual(['frames']);
    expect(harness.faceController.mode).toBe('frames');
  });

  it('restores the original mode after a failed run', async () => {
    const harness = makeHarness({
      initialMode: 'viseme',
      random: () => 0.9,
      predict: vi.fn(async () => {
        throw new Error('offline');
      }),
    });
    expect(await harness.controller.run({ blind: true })).toBe(false);
    expect(harness.faceController.mode).toBe('viseme');
    expect(harness.controller.getState()).toBe('error');
  });

  it('empty last turn ends in error with a toast', async () => {
    const harness = makeHarness();
    vi.spyOn(harness.buffer, 'concatPcm').mockReturnValue(null);
    const toasts: AppEvents['toast'][] = [];
    harness.events.on('toast', (toast) => toasts.push(toast));
    expect(await harness.controller.run()).toBe(false);
    expect(harness.controller.getState()).toBe('error');
    expect(toasts).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'error' })]));
  });

  it('cancellation still returns true and restores the original mode', async () => {
    let release!: () => void;
    const harness = makeHarness({
      initialMode: 'frames',
      sleep: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    });
    const running = harness.controller.run();
    for (let i = 0; i < 10 && !release; i++) await Promise.resolve();
    harness.controller.cancel('test');
    release();
    expect(await running).toBe(true);
    expect(harness.faceController.mode).toBe('frames');
  });

  it.each([
    { initialMode: 'viseme' as const, random: (): number => 0.1, finalMode: 'frames', finalState: 'playing-b' },
    { initialMode: 'frames' as const, random: (): number => 0.9, finalMode: 'viseme', finalState: 'playing-b' },
  ])('keeps the final lane active until its audio finishes ($finalMode)', async ({ initialMode, random, finalMode, finalState }) => {
    const releases: Array<() => void> = [];
    const harness = makeHarness({ initialMode, random, sleep: () => new Promise<void>((resolve) => releases.push(resolve)) });
    const running = harness.controller.run({ blind: true });
    for (let i = 0; i < 10 && releases.length < 1; i++) await Promise.resolve();
    expect(releases).toHaveLength(1);
    defined(releases[0])();
    for (let i = 0; i < 10 && releases.length < 2; i++) await Promise.resolve();
    expect(releases).toHaveLength(2);
    expect(harness.faceController.mode).toBe(finalMode);
    expect(harness.controller.getState()).toBe(finalState);
    expect(harness.results).toHaveLength(0);
    defined(releases[1])();
    expect(await running).toBe(true);
    expect(harness.faceController.mode).toBe(initialMode);
    expect(harness.results).toHaveLength(1);
  });

  it('waits for the audio engine tail if playback extends past the initial wait', async () => {
    const releases: Array<() => void> = [];
    const harness = makeHarness({ sleep: () => new Promise<void>((resolve) => releases.push(resolve)) });
    const running = harness.controller.run();
    for (let i = 0; i < 10 && releases.length < 1; i++) await Promise.resolve();
    defined(releases[0])();
    for (let i = 0; i < 10 && releases.length < 2; i++) await Promise.resolve();
    harness.engine.hasPendingAudio.mockReturnValue(true);
    defined(releases[1])();
    for (let i = 0; i < 10 && releases.length < 3; i++) await Promise.resolve();
    expect(releases).toHaveLength(3);
    expect(harness.faceController.mode).toBe('frames');
    expect(harness.results).toHaveLength(0);
    harness.engine.hasPendingAudio.mockReturnValue(false);
    defined(releases[2])();
    expect(await running).toBe(true);
    expect(harness.faceController.mode).toBe('viseme');
  });

  it('restores immediately on cancel and a stale run cannot change a new run mode', async () => {
    const releases: Array<() => void> = [];
    const harness = makeHarness({ initialMode: 'frames', sleep: () => new Promise<void>((resolve) => releases.push(resolve)) });
    const oldRun = harness.controller.run();
    for (let i = 0; i < 10 && releases.length < 1; i++) await Promise.resolve();
    expect(harness.faceController.mode).toBe('viseme');
    harness.controller.cancel('test');
    expect(harness.faceController.mode).toBe('frames');
    const newRun = harness.controller.run();
    for (let i = 0; i < 10 && releases.length < 2; i++) await Promise.resolve();
    expect(harness.faceController.mode).toBe('viseme');
    defined(releases[0])();
    expect(await oldRun).toBe(true);
    expect(harness.faceController.mode).toBe('viseme');
    harness.controller.cancel('test');
    defined(releases[1])();
    expect(await newRun).toBe(true);
    expect(harness.faceController.mode).toBe('frames');
  });

  it('does not start while audio is playing or when there is no turn', async () => {
    const pending = makeHarness({ pendingAudio: true });
    expect(await pending.controller.run()).toBe(false);
    expect(pending.engine.playChunk).not.toHaveBeenCalled();

    const empty = makeHarness({ withTurn: false });
    expect(await empty.controller.run()).toBe(false);
  });

  it('rmsDiff: identical tracks = 0, different > 0 (RMS fairness < 1%)', () => {
    const a = new Float32Array([0.1, -0.2, 0.3, -0.4]);
    const b = new Float32Array([0.1, -0.2, 0.3, -0.4]);
    const c = new Float32Array([0.2, -0.1, 0.25, -0.35]);
    expect(rmsDiff(a, b)).toBe(0);
    expect(rmsDiff(a, c)).toBeGreaterThan(0);
    expect(rmsDiff(a, c)).toBeLessThan(1);
  });
});
