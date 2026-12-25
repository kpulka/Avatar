import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOUND_LOST_MS } from '../src/features/sound-watch';
import { CLIP, letters, pageStub, RATE, sound, speechFixture } from './helpers/speech-fixture';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SpeechOutput', () => {
  it('a new claim stops the sound, closes the mouth and tells the old owner once', () => {
    const { output, engine, face, sounding } = speechFixture();
    const cancelled = vi.fn();
    const first = output.claim('studio', { cancelled });
    first.play(sound(500), RATE, { alignment: letters() });
    const second = output.claim('live');
    expect([first.active, second.active, output.owner()]).toEqual([false, true, 'live']);
    expect(engine.hardStop).toHaveBeenCalledTimes(1);
    expect(face.onInterruption).toHaveBeenCalledTimes(1);
    expect(sounding).toEqual([
      ['studio', true],
      ['studio', false],
    ]);
    first.cancel();
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(second.active).toBe(true);
  });

  it('a playback that is over cannot play any more', () => {
    const { output, engine } = speechFixture();
    const old = output.claim('demo');
    output.claim('live');
    expect(old.play(sound(100), RATE, null)).toBe(0);
    expect(engine.playChunk).not.toHaveBeenCalled();
  });

  it('allows sound in the click: unlock is called before claim() returns', () => {
    const { output, engine } = speechFixture();
    output.claim('demo');
    expect(engine.unlock).toHaveBeenCalledTimes(1);
  });

  it('unlocked tells whether the browser allows sound, and nobody has to listen', async () => {
    const { output, engine } = speechFixture();
    await expect(output.claim('live').unlocked).resolves.toBeUndefined();
    engine.unlock.mockRejectedValue(new Error('no sound'));
    output.claim('demo'); // an unhandled rejection would fail this test file
    await expect(output.claim('live').unlocked).rejects.toThrow('no sound');
  });

  it('the data chooses the track of the face, and nothing has to be restored', () => {
    const { output, face } = speechFixture();
    output.claim('studio').play(sound(100), RATE, { clip: CLIP });
    expect(face.setAnimationMode).toHaveBeenLastCalledWith('frames');
    expect(face.feedFrames).toHaveBeenCalledWith(CLIP, 0, 0);
    output.claim('live').play(sound(100), RATE, { alignment: letters() });
    expect(face.setAnimationMode).toHaveBeenLastCalledWith('viseme');
    expect(face.onAudioChunk).toHaveBeenCalledWith(letters(), 0, 1);
  });

  it('drained comes when the end was heard, 300 ms after the end of the rendered sound', () => {
    const { output, sounding } = speechFixture({ latencySec: 0.3 });
    const drained = vi.fn();
    output.claim('compare', { drained }).play(sound(200), RATE, null);
    vi.advanceTimersByTime(490);
    expect(drained).not.toHaveBeenCalled();
    expect(output.sounding).toBe(true);
    vi.advanceTimersByTime(30);
    expect(drained).toHaveBeenCalledTimes(1);
    expect(sounding.at(-1)).toEqual(['compare', false]);
  });

  it('more sound moves drained back, and it fires again for sound that is queued after it', () => {
    const { output } = speechFixture();
    const drained = vi.fn();
    const playback = output.claim('live', { drained });
    playback.play(sound(200), RATE, null);
    vi.advanceTimersByTime(100);
    playback.play(sound(200), RATE, null);
    vi.advanceTimersByTime(290);
    expect(drained).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20);
    expect(drained).toHaveBeenCalledTimes(1);
    expect(playback.active).toBe(true);
    playback.play(sound(100), RATE, null);
    vi.advanceTimersByTime(110);
    expect(drained).toHaveBeenCalledTimes(2);
  });

  it('nothing fires after a cancel', () => {
    const { output } = speechFixture();
    const hooks = { drained: vi.fn(), cancelled: vi.fn() };
    output.claim('demo', hooks).play(sound(200), RATE, null);
    output.cancel();
    output.cancel();
    vi.advanceTimersByTime(1000);
    expect(hooks.drained).not.toHaveBeenCalled();
    expect(hooks.cancelled).toHaveBeenCalledTimes(1);
    expect(output.owner()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a clock that stands (suspended context): drained waits, cancel() works at once', () => {
    const { output, events, clock, engine } = speechFixture();
    const cuts: string[] = [];
    events.on('speech:interruption', (reason) => cuts.push(reason));
    const hooks = { drained: vi.fn(), cancelled: vi.fn() };
    const playback = output.claim('live', hooks);
    playback.play(sound(200), RATE, null);
    clock.suspended = true;
    vi.advanceTimersByTime(60_000);
    expect(hooks.drained).not.toHaveBeenCalled();
    expect(output.sounding).toBe(true);
    playback.cancel('stopped');
    expect(cuts).toEqual(['stopped']);
    expect(hooks.cancelled).toHaveBeenCalledTimes(1);
    expect(engine.hardStop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a cancel stops the sound first, then tells the others, its owner last', () => {
    const log: string[] = [];
    const { output, engine, face, events } = speechFixture({ onSounding: (_owner, on) => log.push(`sounding ${on}`) });
    engine.hardStop.mockImplementation(() => void log.push('hardStop'));
    face.onInterruption.mockImplementation(() => log.push('face'));
    events.on('speech:interruption', () => log.push('event'));
    output.claim('live', { cancelled: () => log.push('cancelled') }).play(sound(200), RATE, null);
    log.length = 0;
    output.cancel();
    expect(log).toEqual(['hardStop', 'face', 'event', 'sounding false', 'cancelled']);
  });

  it('speech:interruption: once per cut, with the reason, and only for sound that was not heard yet', () => {
    const { output, events } = speechFixture({ latencySec: 0.3 });
    const cuts: string[] = [];
    events.on('speech:interruption', (reason) => cuts.push(reason));
    output.claim('live');
    output.claim('live').cancel(); // nothing was queued
    expect(cuts).toEqual([]);
    const answer = output.claim('live');
    answer.play(sound(200), RATE, null);
    vi.advanceTimersByTime(400); // rendered to its end, but still on the way to the ear
    answer.cancel('client_interrupted');
    answer.cancel('client_interrupted');
    expect(cuts).toEqual(['client_interrupted']);
    output.claim('demo').play(sound(200), RATE, null);
    vi.advanceTimersByTime(600);
    output.claim('live'); // the demo was heard
    expect(cuts).toHaveLength(1);
    output.claim('studio').play(sound(200), RATE, null);
    output.claim('live');
    expect(cuts).toEqual(['client_interrupted', 'replaced']);
  });

  it.each([
    ['live', 1],
    ['demo', 1],
    ['studio', 1],
    ['compare', 0],
  ] as const)('audio:chunk for %s: %i', (owner, count) => {
    const { output, events } = speechFixture();
    const seen = vi.fn();
    events.on('audio:chunk', seen);
    const playback = output.claim(owner);
    playback.play(sound(100), RATE, { alignment: letters() });
    playback.play(sound(100), RATE, null);
    playback.play(sound(100), RATE, { clip: CLIP });
    expect(seen).toHaveBeenCalledTimes(count);
    if (count)
      expect(seen).toHaveBeenCalledWith({ bytes: sound(100), alignment: letters(), epoch: 0, startTime: 0, sampleRate: RATE, owner });
  });
});

describe('SpeechOutput: the browser stops the sound', () => {
  it.each(['demo', 'studio', 'compare'] as const)('%s: it tries to go on, and after 20 s the claim ends', (owner) => {
    const page = pageStub();
    const { output, engine, setRunning, stateListeners } = speechFixture();
    const hooks = { drained: vi.fn(), cancelled: vi.fn() };
    output.claim(owner, hooks).play(sound(2000), RATE, null);
    engine.unlock.mockClear();
    setRunning(false);
    page.dispatchEvent(new Event('keydown'));
    expect(engine.unlock).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(SOUND_LOST_MS - 1);
    expect(hooks.cancelled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(hooks.cancelled).toHaveBeenCalledTimes(1);
    expect(hooks.drained).not.toHaveBeenCalled();
    expect(output.sounding).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(stateListeners.size).toBe(0);
  });

  it('sound that comes back is heard to its end, and nobody watches a silent output', () => {
    pageStub();
    const { output, setRunning, stateListeners } = speechFixture();
    const hooks = { drained: vi.fn(), cancelled: vi.fn() };
    output.claim('demo', hooks).play(sound(2000), RATE, null);
    setRunning(false);
    vi.advanceTimersByTime(5000);
    setRunning(true);
    vi.advanceTimersByTime(2100);
    expect(hooks.drained).toHaveBeenCalledTimes(1);
    expect(hooks.cancelled).not.toHaveBeenCalled();
    expect(stateListeners.size).toBe(0);
  });
});
