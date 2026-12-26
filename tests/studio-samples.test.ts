import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleSpeech, StudioSamples } from '../src/features/studio-samples';
import { predictFrames } from '../src/lipsync/a2f-backend';
import { CLIP, letters, RATE, sound, speechFixture } from './helpers/speech-fixture';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function samples(
  options: { file?: boolean; url?: string; face?: boolean; predict?: (...args: Parameters<typeof predictFrames>) => Promise<unknown> } = {}
) {
  const speech = speechFixture();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: options.file !== false, arrayBuffer: async () => new ArrayBuffer(8) }))
  );
  const log: string[] = [];
  speech.events.on('a2f:stats', (stats) => log.push(`stats ${stats.source}`));
  speech.events.on('speech:interruption', (reason) => log.push(reason));
  speech.events.on('toast', ({ type }) => log.push(`toast ${type}`));
  const audio = {
    length: 16000,
    duration: 1,
    sampleRate: 16000,
    numberOfChannels: 2,
    getChannelData: () => new Float32Array(16000).fill(0.5),
  };
  const service = new StudioSamples({
    output: speech.output,
    events: speech.events,
    hasFace: () => options.face !== false,
    getA2fUrl: () => options.url ?? '',
    decode: async () => audio as never,
    predict: (options.predict ?? (async () => ({ parsed: { clip: CLIP }, predictMs: 100 }))) as never,
  });
  return { ...speech, service, log };
}

describe('StudioSamples', () => {
  it('the sample voice is 2.4 s long and the letters cover it evenly', () => {
    const { pcm, sampleRate, alignment } = sampleSpeech('Hello');
    expect([pcm.length, sampleRate]).toEqual([211_680, 44_100]);
    expect(alignment.char_start_times_ms).toEqual([0, 480, 960, 1440, 1920]);
    expect(Math.max(...new Int16Array(pcm.buffer))).toBeGreaterThan(8000);
  });

  it('a2f: the claim happens in the click, before anything is loaded', () => {
    const s = samples();
    void s.service.a2f();
    expect(s.output.owner()).toBe('studio');
    expect(s.engine.unlock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ url: 'http://127.0.0.1:8000' }, 'local'],
    [{ url: '' }, 'voice'],
    [{ url: 'http://127.0.0.1:8000', predict: () => Promise.reject(new Error('down')) }, 'voice'],
    [{ file: false }, 'synthetic'],
  ])('a2f with %j plays frames from: %s', async (options, source) => {
    const s = samples(options);
    await s.service.a2f();
    expect(s.log).toEqual([`stats ${source}`, 'toast success']);
    expect(s.engine.playChunk).toHaveBeenCalledTimes(1);
    expect(s.face.feedFrames).toHaveBeenCalledTimes(1);
  });

  it('a2f: when somebody else speaks in the meantime, nothing is played', async () => {
    const s = samples({ url: 'http://127.0.0.1:8000' });
    const running = s.service.a2f();
    s.output.claim('live');
    await running;
    expect(s.engine.playChunk).not.toHaveBeenCalled();
    expect(s.log).toEqual([]);
  });

  it('a2f without an avatar says so', async () => {
    const s = samples({ face: false });
    await s.service.a2f();
    expect(s.log).toEqual(['toast error']);
    expect(s.output.owner()).toBeNull();
  });

  it('phrase: only the words of the avatar, then the sample voice with its letters at its real rate', () => {
    const s = samples();
    const texts: string[] = [];
    s.events.on('transcript:user', (text) => texts.push(text));
    s.events.on('transcript:agent', (text) => texts.push(text));
    const chunks = vi.fn();
    s.events.on('audio:chunk', chunks);
    s.service.phrase('pl');
    expect(texts).toEqual([expect.stringMatching(/^Dzie\u0144 dobry!/)]); // nothing is written as said by the visitor
    expect(chunks).toHaveBeenCalledTimes(1);
    expect(chunks.mock.lastCall?.[0]).toMatchObject({ sampleRate: 44_100, startTime: 0, alignment: { chars: [...(texts[0] ?? '')] } });
    expect(s.sounding).toEqual([['studio', true]]);
    vi.advanceTimersByTime(2500);
    expect(s.sounding).toEqual([
      ['studio', true],
      ['studio', false],
    ]);
  });

  it('stress: three sentences, the first two are cut', async () => {
    const s = samples();
    const visitor = vi.fn();
    s.events.on('transcript:user', visitor);
    void s.service.stress();
    await vi.advanceTimersByTimeAsync(600 + 300 + 400 + 300);
    expect(s.engine.playChunk).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.log.filter((entry) => entry !== 'toast success')).toEqual(['client_interrupted', 'client_interrupted']);
    expect(visitor).not.toHaveBeenCalled(); // nobody has said anything
  });

  it.each([
    ['inside the first sentence', 300, 1],
    ['in the first pause', 700, 1],
    ['inside the second sentence', 1000, 2],
    ['in the second pause', 1400, 2],
  ])('stress ends when a live answer begins %s', async (_name, ms, sentences) => {
    const s = samples();
    let ended = false;
    void s.service.stress().then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(ms);
    const live = s.output.claim('live');
    live.play(sound(4000, 9), RATE, { alignment: letters() });
    await vi.advanceTimersByTimeAsync(3000);
    expect(ended).toBe(true);
    expect(live.active).toBe(true);
    expect(s.output.sounding).toBe(true);
    expect(s.engine.playChunk).toHaveBeenCalledTimes(sentences + 1);
  });
});

describe('StudioSamples: what has ended leaves no work behind', () => {
  it('a call ends the upload of a sample to a server that does not answer', async () => {
    const s = samples({ url: 'http://127.0.0.1:8000', predict: predictFrames });
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        const signal = init?.signal;
        if (!signal) return Promise.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
        signals.push(signal);
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error)));
      })
    );
    let ended = false;
    void s.service.a2f().then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(0);
    s.output.claim('live');
    await vi.advanceTimersByTimeAsync(0);
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    expect(ended).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(s.log).toEqual([]);
  });

  it.each([
    ['a phrase', (service: StudioSamples) => service.phrase('en')],
    ['the A2F sample', (service: StudioSamples) => void service.a2f()],
    ['the stress sequence', (service: StudioSamples) => void service.stress()],
  ])('the browser refuses sound: %s ends with one error', async (_name, start) => {
    const s = samples();
    s.clock.suspended = true;
    s.engine.unlock.mockRejectedValue(new Error('NotAllowedError'));
    start(s.service);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.log.filter((entry) => entry === 'toast error')).toHaveLength(1);
    expect(s.output.owner()).toBeNull();
    expect(s.output.sounding).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['the application closes', (s: ReturnType<typeof samples>) => s.output.cancel()],
    [
      'somebody else has spoken and is done',
      (s: ReturnType<typeof samples>) => {
        const other = s.output.claim('compare');
        other.cancel();
      },
    ],
  ])('stress ends when %s in its pause', async (_name, interfere) => {
    const s = samples();
    let ended = false;
    void s.service.stress().then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(700);
    interfere(s);
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.engine.playChunk).toHaveBeenCalledTimes(1);
  });
});
