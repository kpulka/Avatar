import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TypedEventBus } from '../src/app/events';
import { Answer, AppEvents, CompareResultEvent } from '../src/app/app-types';
import { CharAlignment } from '../src/types/avatar';
import type { SessionPhase } from '../src/types/voice';
import { LastTurnBuffer } from '../src/features/last-turn-buffer';
import { CompareController, rmsDiff } from '../src/features/compare-controller';
import { predictFrames } from '../src/lipsync/a2f-backend';
import { createDefaultAnimationSources } from '../src/lipsync/animation-sources';
import { defined } from './helpers/defined';
import { CLIP, letters, RATE, sound, speechFixture } from './helpers/speech-fixture';

const ALIGNMENT: CharAlignment = {
  chars: ['a', 'b'],
  char_start_times_ms: [0, 50],
  char_durations_ms: [50, 50],
  source: 'elevenlabs',
};

interface HarnessOptions {
  latencySec?: number;
  random?: () => number;
  predict?: (...args: Parameters<typeof predictFrames>) => Promise<unknown>;
  withTurn?: boolean;
  withFace?: boolean;
  url?: string;
}

/** One turn of 400 ms and 600 ms. The sound runs on the fake timers, see `speechFixture`. */
function makeHarness(options: HarnessOptions = {}) {
  const speech = speechFixture({ latencySec: options.latencySec });
  const { events, face } = speech;
  const buffer = new LastTurnBuffer({ events });
  if (options.withTurn !== false) {
    events.emit('audio:chunk', { bytes: sound(400, 1), alignment: letters(), epoch: 0, startTime: 0, sampleRate: RATE, owner: 'live' });
    events.emit('audio:chunk', { bytes: sound(600, 2), alignment: letters(), epoch: 0, startTime: 0.4, sampleRate: RATE, owner: 'live' });
    events.emit('transcript:agent', 'Test turn');
  }
  /** What the face gets, with the mode in which it gets it. */
  const sequence: string[] = [];
  face.onAudioChunk.mockImplementation(() => sequence.push(`live ${face.getAnimationMode()}`));
  face.feedFrames.mockImplementation(() => sequence.push(`a2f ${face.getAnimationMode()}`));
  const states: string[] = [];
  const results: CompareResultEvent[] = [];
  const toasts: AppEvents['toast'][] = [];
  events.on('compare:state', (state) => states.push(state));
  events.on('compare:cancelled', () => states.push('cancelled'));
  events.on('compare:result', (result) => results.push(result));
  events.on('toast', (toast) => toasts.push(toast));
  const predict = vi.fn(options.predict ?? (async () => ({ parsed: { clip: CLIP }, predictMs: 120 })));
  const controller = new CompareController({
    buffer,
    output: speech.output,
    getFaceController: () => (options.withFace === false ? null : (face as never)),
    getA2fUrl: () => options.url ?? 'http://127.0.0.1:8000',
    events,
    random: options.random ?? (() => 0.1),
    predict: predict as never,
  });
  return { ...speech, buffer, sequence, states, results, toasts, predict, controller };
}

/** Longer than a whole run: two tracks of 1 s and the pause. */
const WHOLE_RUN_MS = 3000;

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
      events.emit('audio:chunk', {
        bytes: new Uint8Array(44100 * 2),
        alignment: ALIGNMENT,
        epoch: 0,
        startTime: i,
        sampleRate: 44100,
        owner: 'live',
      });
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
      events.emit('audio:chunk', {
        bytes: new Uint8Array(sampleRate * 2),
        alignment: ALIGNMENT,
        epoch: 0,
        startTime: 0,
        sampleRate,
        owner: 'live',
      });
    }
    const turn = buffer.getLastTurn()!;
    expect(turn.chunks).toHaveLength(1);
    expect(turn.sampleRate).toBe(44100);
    expect(buffer.getDurationSec()).toBe(1);
  });
});

describe('LastTurnBuffer: where a turn ends', () => {
  function setup() {
    const events = new TypedEventBus<AppEvents>();
    const buffer = new LastTurnBuffer({ events });
    const chunk = (mark: number, epoch = 0, answer?: Answer): void =>
      events.emit('audio:chunk', {
        bytes: sound(20, mark),
        alignment: ALIGNMENT,
        epoch,
        startTime: 0,
        sampleRate: RATE,
        owner: 'live',
        answer,
      });
    const session = (phase: SessionPhase): void => events.emit('voice:session', { phase, turn: 'agent', muted: false });
    return { events, buffer, chunk, session, marks: () => buffer.getLastTurn()?.chunks.map(({ bytes }) => bytes[0]) ?? [] };
  }

  it('is kept while the agent listens, and the next answer replaces it', () => {
    const { events, chunk, marks } = setup();
    chunk(1);
    events.emit('voice:state', 'speaking');
    chunk(2);
    events.emit('voice:state', 'listening');
    expect(marks()).toEqual([1, 2]);
    chunk(3);
    events.emit('voice:state', 'speaking');
    chunk(4);
    expect(marks()).toEqual([3, 4]);
  });

  it('A-2: the next answer arrives while the first is heard: only the last one stays, with its own text', () => {
    const { events, buffer, chunk, marks } = setup();
    const first: Answer = { text: '', isOver: true };
    const second: Answer = { text: '', isOver: false };
    chunk(1, 0, first);
    events.emit('voice:state', 'speaking');
    chunk(2, 0, second);
    first.text = 'The first.';
    events.emit('transcript:agent', first.text);
    chunk(3, 0, second);
    second.text = 'The second.';
    expect(marks()).toEqual([2, 3]);
    expect(buffer.getLastTurn()?.text).toBe('The second.');
  });

  it('two samples during a call leave one: the second has another epoch, the state does not change', () => {
    const { events, chunk, marks } = setup();
    events.emit('voice:state', 'listening');
    chunk(1, 4);
    chunk(2, 5);
    chunk(3, 5);
    expect(marks()).toEqual([2, 3]);
  });

  it('a lost connection ends it, also while its sound is still heard', () => {
    const { chunk, session, marks } = setup();
    chunk(1);
    session('reconnecting');
    expect(marks()).toEqual([1]);
    session('live');
    chunk(2);
    chunk(3);
    expect(marks()).toEqual([2, 3]);
  });

  it('two demos in a row leave one: the state may not change between them', () => {
    const { events, chunk, marks } = setup();
    chunk(1);
    events.emit('demo:state', 'loading');
    expect(marks()).toEqual([]);
    chunk(2);
    events.emit('demo:state', 'playing');
    events.emit('demo:state', 'off');
    expect(marks()).toEqual([2]);
  });

  it('text of the visitor empties it', () => {
    const { events, buffer, chunk } = setup();
    chunk(1);
    events.emit('transcript:user', 'Next');
    expect(buffer.hasTurn()).toBe(false);
  });
});

describe('CompareController', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** Runs to the end and returns what `run()` promised. */
  const runToEnd = async (harness: ReturnType<typeof makeHarness>, options?: { blind?: boolean }): Promise<boolean> => {
    const running = harness.controller.run(options);
    await vi.advanceTimersByTimeAsync(WHOLE_RUN_MS);
    return running;
  };

  it('blocks the comparison when there is no avatar (review A1 / P2)', () => {
    expect(makeHarness({ withFace: false }).controller.canCompare()).toBe(false);
    expect(makeHarness().controller.canCompare()).toBe(true);
  });

  it('plays the same turn in both lanes, in the same byte order', async () => {
    const harness = makeHarness();
    expect(await runToEnd(harness)).toBe(true);
    expect(harness.controller.getState()).toBe('done');

    // 2 chunks x 2 lanes
    const calls = harness.engine.playChunk.mock.calls;
    expect(calls).toHaveLength(4);
    expect(defined(calls[0])).toEqual([sound(400, 1), RATE]);
    expect(defined(calls[1])).toEqual([sound(600, 2), RATE]);
    expect(calls.slice(2)).toEqual(calls.slice(0, 2));

    expect(harness.sequence).toEqual(['live viseme', 'live viseme', 'a2f frames']);
    expect(harness.results).toHaveLength(1);
    expect(defined(harness.results[0]).order).toEqual(['live', 'a2f']);
    expect(defined(harness.results[0]).a2f.predictMs).toBe(120);
    expect(defined(harness.results[0]).a2f.frames).toBe(2);
  });

  it('blind randomizes the presentation, but the report keeps the lane mapping', async () => {
    const harness = makeHarness({ random: () => 0.9 });
    await runToEnd(harness, { blind: true });

    expect(defined(harness.results[0]).order).toEqual(['a2f', 'live']);
    expect(harness.sequence).toEqual(['a2f frames', 'live viseme', 'live viseme']);
  });

  it.each([
    { first: 'live', random: 0.1 },
    { first: 'a2f', random: 0.9 },
  ])('asks A2F before any sound; track A is the track that is heard first ($first)', async ({ first, random }) => {
    const harness = makeHarness({ random: () => random });
    const stateAtSound: string[] = [];
    const play = harness.engine.playChunk.getMockImplementation()!;
    harness.engine.playChunk.mockImplementation((bytes, sampleRate) => {
      stateAtSound.push(harness.controller.getState());
      return play(bytes, sampleRate);
    });

    await runToEnd(harness, { blind: true });

    expect(harness.states).toEqual(['ready', 'predicting', 'playing-a', 'playing-b', 'done']);
    expect(stateAtSound).toEqual(['playing-a', 'playing-a', 'playing-b', 'playing-b']);
    expect(harness.sequence[0]).toContain(first);
    expect(defined(harness.results[0]).order[0]).toBe(first);
  });

  it.each([
    { latencySec: 0, random: 0.1 },
    { latencySec: 0.3, random: 0.1 },
    { latencySec: 0.3, random: 0.9 },
  ])(
    'each track is heard to its end ($latencySec s to the ear): then the second track, then the result',
    async ({ latencySec, random }) => {
      const heardMs = 1000 + latencySec * 1000;
      const harness = makeHarness({ latencySec, random: () => random });
      const running = harness.controller.run({ blind: true });
      await vi.advanceTimersByTimeAsync(heardMs - 10);
      expect(harness.states.at(-1)).toBe('playing-a');
      expect(harness.played).toEqual([1, 2]);

      await vi.advanceTimersByTimeAsync(20 + 150); // the pause between the tracks
      expect(harness.states.at(-1)).toBe('playing-b');
      expect(harness.played).toEqual([1, 2, 1, 2]);

      await vi.advanceTimersByTimeAsync(heardMs - 40);
      expect(harness.states.at(-1)).toBe('playing-b');
      expect(harness.results).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(60);
      expect(await running).toBe(true);
      expect(harness.states.at(-1)).toBe('done');
      expect(harness.results).toHaveLength(1);
      expect(harness.engine.hardStop).not.toHaveBeenCalled(); // no track was cut
    }
  );

  it('claims the output in the click, before the prediction', () => {
    const harness = makeHarness();
    void harness.controller.run();
    expect(harness.output.owner()).toBe('compare');
    expect(harness.engine.unlock).toHaveBeenCalledTimes(1);
  });

  it('another speaker during the prediction ends the comparison before any sound', async () => {
    let answer!: () => void;
    const harness = makeHarness({
      predict: () => new Promise((resolve) => (answer = () => resolve({ parsed: { clip: CLIP }, predictMs: 120 }))),
    });
    const running = harness.controller.run();
    expect(harness.controller.getState()).toBe('predicting');
    harness.output.claim('live');
    expect(harness.controller.getState()).toBe('idle');

    answer();
    expect(await running).toBe(true);
    expect(harness.engine.playChunk).not.toHaveBeenCalled();
    expect(harness.states).toEqual(['ready', 'predicting', 'idle', 'cancelled']);
  });

  it.each([
    { order: 'LIVE first', random: 0.1, during: 'playing-a', track: 1 },
    { order: 'LIVE first', random: 0.1, during: 'playing-b', track: 2 },
    { order: 'A2F first', random: 0.9, during: 'playing-a', track: 1 },
    { order: 'A2F first', random: 0.9, during: 'playing-b', track: 2 },
  ])('an interruption during $during ($order) is the last word: no later state, no later sound', async ({ random, during, track }) => {
    const harness = makeHarness({ random: () => random });
    const running = harness.controller.run({ blind: true });
    await vi.advanceTimersByTimeAsync(track === 1 ? 500 : 1500);
    expect(harness.states.at(-1)).toBe(during);
    expect(harness.engine.playChunk).toHaveBeenCalledTimes(2 * track);

    harness.output.cancel('client_interrupted'); // the Interrupt button
    expect(harness.output.sounding).toBe(false);
    expect(await running).toBe(true); // the wait for the end of the track is over too
    await vi.advanceTimersByTimeAsync(WHOLE_RUN_MS);
    expect(harness.states.slice(-2)).toEqual(['idle', 'cancelled']);
    expect(harness.states.filter((state) => state === 'idle')).toHaveLength(1);
    expect(harness.engine.playChunk).toHaveBeenCalledTimes(2 * track);
    expect(harness.results).toHaveLength(0);
  });

  it('an interruption in the pause between the tracks: the second track does not begin', async () => {
    const harness = makeHarness();
    const running = harness.controller.run();
    await vi.advanceTimersByTimeAsync(1100);
    harness.output.cancel('client_interrupted');
    await vi.advanceTimersByTimeAsync(WHOLE_RUN_MS);
    expect(await running).toBe(true);
    expect(harness.played).toEqual([1, 2]);
    expect(harness.states).toEqual(['ready', 'predicting', 'playing-a', 'idle', 'cancelled']);
  });

  it('a live answer ends the comparison, and its first chunk is not cut', async () => {
    const harness = makeHarness();
    const running = harness.controller.run();
    await vi.advanceTimersByTimeAsync(200);
    const live = harness.output.claim('live');
    live.play(sound(100, 9), RATE, { alignment: letters() });
    expect(await running).toBe(true);
    await vi.advanceTimersByTimeAsync(WHOLE_RUN_MS);
    expect(live.active).toBe(true);
    expect(harness.played).toEqual([1, 2, 9]);
    expect(harness.engine.hardStop).toHaveBeenCalledTimes(1); // the comparison, before the chunk
    expect(harness.controller.getState()).toBe('idle');
    expect(harness.face.feedFrames).not.toHaveBeenCalled();
  });

  it('a question of the visitor ends the comparison', async () => {
    const harness = makeHarness();
    const running = harness.controller.run();
    await vi.advanceTimersByTimeAsync(200);
    harness.events.emit('transcript:user', 'Next question');
    expect(await running).toBe(true);
    expect(harness.states.slice(-2)).toEqual(['idle', 'cancelled']);
    expect(harness.output.sounding).toBe(false);
  });

  it('predict offline → error state, no sound, also not the LIVE track that would come first', async () => {
    const harness = makeHarness({ predict: () => Promise.reject(new Error('ECONNREFUSED')) });
    expect(await runToEnd(harness)).toBe(false);
    expect(harness.controller.getState()).toBe('error');
    expect(harness.engine.playChunk).not.toHaveBeenCalled();
    expect(harness.face.feedFrames).not.toHaveBeenCalled();
    expect(harness.results).toHaveLength(0);
    expect(harness.toasts).toEqual([expect.objectContaining({ type: 'error' })]);
    expect(harness.controller.canCompare()).toBe(true); // it can be tried again
  });

  it('the toast names the address that does not answer, and the technical message goes to the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = new Error('ECONNREFUSED');
    const harness = makeHarness({ predict: () => Promise.reject(error) });
    await runToEnd(harness);
    expect(harness.toasts[0]?.message).toContain('http://127.0.0.1:8000');
    expect(harness.toasts[0]?.message).not.toContain('ECONNREFUSED');
    expect(warn).toHaveBeenCalledWith('[CompareController] /predict failed:', 'Error', 'http://127.0.0.1:8000');
    warn.mockRestore();
  });

  // R05
  it('neither the toast nor the console shows user, password, query or fragment of the address', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const address = 'https://admin:s3cret@a2f.example/base?token=t0ken#frag';
    const harness = makeHarness({
      url: address,
      predict: () => Promise.reject(new TypeError(`Request cannot be constructed from a URL with credentials: ${address}/predict`)),
    });
    await runToEnd(harness);
    expect(harness.toasts[0]?.message).toContain('https://a2f.example/base');
    const shown = [harness.toasts[0]?.message, ...warn.mock.calls.flat().map(String)].join(' ');
    expect(shown).not.toMatch(/admin|s3cret|t0ken|frag/);
    warn.mockRestore();
  });

  it('an address with an apostrophe or a space: no part of its secrets reaches the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const address = "https://a:p'ass word@a2f.example/base?token=t0ken";
    const harness = makeHarness({
      url: address,
      predict: () => Promise.reject(new TypeError(`Failed to parse URL from ${address}/predict`)),
    });
    await runToEnd(harness);
    expect(warn.mock.calls.flat().map(String).join(' ')).not.toMatch(/ass|word|t0ken/);
    warn.mockRestore();
  });

  it('a refused sound in the same task as a failed prediction: one message', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let fail!: (error: Error) => void;
    let refuse!: (error: Error) => void;
    const harness = makeHarness({ predict: () => new Promise((_resolve, reject) => (fail = reject)) });
    harness.engine.unlock.mockImplementation(() => new Promise<undefined>((_resolve, reject) => (refuse = reject)));
    const running = harness.controller.run();
    await vi.advanceTimersByTimeAsync(0);
    fail(new Error('ECONNREFUSED'));
    refuse(new Error('NotAllowedError'));
    await vi.advanceTimersByTimeAsync(0);
    expect(await running).toBe(false);
    expect(harness.toasts).toHaveLength(1);
    expect(harness.states).toEqual(['ready', 'predicting', 'error']);
    warn.mockRestore();
  });

  // R07
  it('a failed prediction gives the sound back: a later refusal says nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const harness = makeHarness({ predict: () => Promise.reject(new Error('ECONNREFUSED')) });
    let refuse!: (error: Error) => void;
    harness.engine.unlock.mockImplementation(() => new Promise<undefined>((_resolve, reject) => (refuse = reject)));
    expect(await runToEnd(harness)).toBe(false);
    expect(harness.output.owner()).toBeNull();
    refuse(new Error('NotAllowedError'));
    await vi.advanceTimersByTimeAsync(0);
    expect(harness.toasts).toHaveLength(1);
    expect(harness.states).toEqual(['ready', 'predicting', 'error']);
    warn.mockRestore();
  });

  it('empty last turn ends in error with a toast', async () => {
    const harness = makeHarness();
    vi.spyOn(harness.buffer, 'concatPcm').mockReturnValue(null);
    expect(await runToEnd(harness)).toBe(false);
    expect(harness.controller.getState()).toBe('error');
    expect(harness.toasts).toEqual([expect.objectContaining({ type: 'error' })]);
  });

  it('a track that cannot be played ends in error with a toast, and nothing of it goes on', async () => {
    const harness = makeHarness();
    harness.face.onAudioChunk.mockImplementation(() => {
      throw new Error('broken');
    });
    expect(await runToEnd(harness)).toBe(false);
    expect(harness.states).toEqual(['ready', 'predicting', 'playing-a', 'error']);
    expect(harness.toasts).toEqual([expect.objectContaining({ message: expect.stringContaining('broken') as string, type: 'error' })]);
    expect(harness.output.sounding).toBe(false);
  });

  it('live lane renders visemes even when A2F mode is selected', async () => {
    const harness = makeHarness();
    harness.face.setAnimationMode('frames');
    expect(await runToEnd(harness)).toBe(true);
    expect(harness.sequence).toEqual(['live viseme', 'live viseme', 'a2f frames']);
  });

  it('cancel() ends a run at once, and run() returns true without a result', async () => {
    const harness = makeHarness();
    const running = harness.controller.run();
    await vi.advanceTimersByTimeAsync(200);
    harness.controller.cancel('stopped');
    expect(harness.states.slice(-2)).toEqual(['idle', 'cancelled']);
    expect(harness.output.owner()).toBeNull();
    expect(await running).toBe(true);
    expect(harness.results).toHaveLength(0);
  });

  it.each<[string, (harness: ReturnType<typeof makeHarness>) => void, AppEvents['compare:cancelled']]>([
    ['the button', ({ controller }) => controller.cancel(), 'stopped'],
    ['a question of the visitor', ({ events }) => events.emit('transcript:user', 'And?'), 'user_interrupted'],
    ['somebody else who speaks', ({ output }) => void output.claim('studio'), 'replaced'],
    ['Skip', ({ output }) => output.cancel('client_interrupted'), 'client_interrupted'],
  ])('D-02: the event says that %s has ended the run', async (_name, end, reason) => {
    const harness = makeHarness();
    const reasons: unknown[] = [];
    const cuts: unknown[] = [];
    harness.events.on('compare:cancelled', (why) => reasons.push(why));
    harness.events.on('speech:interruption', (why) => cuts.push(why));
    void harness.controller.run();
    await vi.advanceTimersByTimeAsync(200);
    end(harness);
    expect(reasons).toEqual([reason]);
    expect(cuts).not.toContain('user_interrupted'); // telemetry counts that as an interrupted answer
  });

  it('cancel() is safe before, after and while somebody else speaks', async () => {
    const harness = makeHarness();
    harness.controller.cancel();
    expect(harness.states).toEqual([]);

    expect(await runToEnd(harness)).toBe(true);
    harness.controller.cancel();
    harness.output.claim('live').play(sound(500, 9), RATE, null); // a claim after the end changes nothing either
    harness.controller.cancel();
    expect(harness.output.owner()).toBe('live');
    expect(harness.output.sounding).toBe(true);
    expect(harness.controller.getState()).toBe('done');
    expect(harness.states).not.toContain('cancelled');
  });

  it('a cancelled run cannot touch a new one', async () => {
    const answers: Array<() => void> = [];
    const harness = makeHarness({
      predict: () => new Promise((resolve) => answers.push(() => resolve({ parsed: { clip: CLIP }, predictMs: 120 }))),
    });
    const oldRun = harness.controller.run();
    harness.controller.cancel('stopped');
    const newRun = harness.controller.run();
    defined(answers[0])(); // the server answers the old run late
    expect(await oldRun).toBe(true);
    expect(harness.controller.getState()).toBe('predicting');
    expect(harness.engine.playChunk).not.toHaveBeenCalled();

    defined(answers[1])();
    await vi.advanceTimersByTimeAsync(WHOLE_RUN_MS);
    expect(await newRun).toBe(true);
    expect(harness.played).toEqual([1, 2, 1, 2]);
    expect(harness.results).toHaveLength(1);
    expect(harness.states.filter((state) => state === 'cancelled')).toHaveLength(1);
  });

  /** How `run()` has ended, or 'running' while its promise is open. */
  const outcome = (running: Promise<boolean>): (() => boolean | 'running') => {
    let result: boolean | 'running' = 'running';
    void running.then((value) => (result = value));
    return () => result;
  };

  it.each(['ready', 'predicting', 'playing-a', 'playing-b'])('cancel() from inside the news "%s" ends the run', async (when) => {
    const harness = makeHarness();
    harness.events.on('compare:state', (state) => {
      if (state === when) harness.controller.cancel('stopped');
    });
    const result = outcome(harness.controller.run());
    await vi.advanceTimersByTimeAsync(WHOLE_RUN_MS);
    expect(result()).toBe(true);
    expect(harness.controller.getState()).toBe('idle');
    expect(harness.states.at(-1)).toBe('cancelled');
    expect(harness.predict).toHaveBeenCalledTimes(when === 'ready' || when === 'predicting' ? 0 : 1);
    expect(harness.played).toEqual(when === 'playing-b' ? [1, 2] : []);
  });

  it.each([
    ['cancel()', (harness: ReturnType<typeof makeHarness>) => harness.controller.cancel('stopped')],
    ['the start of a call', (harness: ReturnType<typeof makeHarness>) => void harness.output.claim('live')],
    ['the end of the application', (harness: ReturnType<typeof makeHarness>) => harness.output.cancel()],
  ])('%s stops the upload to a server that does not answer, and run() ends', async (_name, end) => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const signal = init.signal as AbortSignal;
        signals.push(signal);
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error)));
      })
    );
    const harness = makeHarness({ predict: predictFrames });
    const result = outcome(harness.controller.run());
    end(harness);
    await vi.advanceTimersByTimeAsync(0);
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    expect(result()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(harness.toasts).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('the browser refuses sound: one error, the run ends and nothing is left waiting', async () => {
    const harness = makeHarness();
    harness.clock.suspended = true;
    harness.engine.unlock.mockRejectedValueOnce(new Error('NotAllowedError'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const result = outcome(harness.controller.run());
    await vi.advanceTimersByTimeAsync(WHOLE_RUN_MS);
    expect(result()).toBe(false);
    expect(harness.controller.getState()).toBe('error');
    expect(harness.states).not.toContain('cancelled');
    expect(harness.toasts).toEqual([expect.objectContaining({ type: 'error' })]);
    expect(harness.output.owner()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not start while audio is playing or when there is no turn', async () => {
    const busy = makeHarness({ latencySec: 0.3 });
    busy.output.claim('live').play(sound(200, 9), RATE, null);
    await vi.advanceTimersByTimeAsync(400); // rendered, but still on the way to the ear
    expect(await busy.controller.run()).toBe(false);
    expect(busy.played).toEqual([9]);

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
