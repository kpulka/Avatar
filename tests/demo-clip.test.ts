import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadDemoScript, parseWavPcm16, type DemoScript } from '../src/audio/demo-clip';

const ALIGNMENT = { chars: ['H', 'i'], char_start_times_ms: [0, 100], char_durations_ms: [100, 100] };

/** A WAV file with an extra chunk of odd length before the sound, as some programs write it. */
function wav({ channels = 1, bits = 16, rate = 24000, pcm = [1, 2, 3, 4] } = {}): ArrayBuffer {
  const chunk = (id: string, body: number[]): number[] => [
    ...Buffer.from(id),
    ...[0, 8, 16, 24].map((shift) => (body.length >> shift) & 255),
    ...body,
    ...(body.length % 2 ? [0] : []),
  ];
  const format = Buffer.alloc(16);
  format.writeUInt16LE(1, 0);
  format.writeUInt16LE(channels, 2);
  format.writeUInt32LE(rate, 4);
  format.writeUInt32LE((rate * channels * bits) / 8, 8);
  format.writeUInt16LE((channels * bits) / 8, 12);
  format.writeUInt16LE(bits, 14);
  const body = [...Buffer.from('WAVE'), ...chunk('fmt ', [...format]), ...chunk('LIST', [9, 9, 9]), ...chunk('data', pcm)];
  return new Uint8Array(chunk('RIFF', body)).buffer;
}

const answer = (body: string | ArrayBuffer, status = 200): Response => new Response(body, { status });

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseWavPcm16', () => {
  it('gives the rate and the bytes, also with another chunk before the sound', () => {
    const { sampleRate, pcm } = parseWavPcm16(wav());
    expect(sampleRate).toBe(24000);
    expect([...pcm]).toEqual([1, 2, 3, 4]);
  });

  it.each([
    ['stereo', wav({ channels: 2 })],
    ['8 bit', wav({ bits: 8 })],
    ['no sound', wav({ pcm: [] })],
    ['a web page', new TextEncoder().encode('<!doctype html><title>Avatar</title>').buffer],
    ['an empty file', new ArrayBuffer(0)],
  ])('throws for %s', (_name, file) => {
    expect(() => parseWavPcm16(file)).toThrow();
  });
});

describe('loadDemoScript', () => {
  const load = (response: () => Promise<Response>): Promise<DemoScript | null> => {
    vi.stubGlobal('fetch', vi.fn(response));
    return loadDemoScript();
  };

  it('gives the text and the letters', async () => {
    const script = { text: 'Hi', alignment: ALIGNMENT };
    expect(await load(async () => answer(JSON.stringify(script)))).toEqual(script);
    expect(fetch).toHaveBeenCalledWith('/demo/demo-hello.json');
  });

  it.each<[string, () => Promise<Response>]>([
    ['status 404', async () => answer(JSON.stringify({ text: 'Hi', alignment: ALIGNMENT }), 404)],
    ['a web page instead of the file', async () => answer('<!doctype html>')],
    ['no connection', () => Promise.reject(new TypeError('network'))],
    ['null', async () => answer('null')],
    ['no text', async () => answer(JSON.stringify({ alignment: ALIGNMENT }))],
    ['no letters', async () => answer(JSON.stringify({ text: 'Hi' }))],
    [
      'lists of different length',
      async () => answer(JSON.stringify({ text: 'Hi', alignment: { ...ALIGNMENT, char_start_times_ms: [0] } })),
    ],
    [
      'empty lists',
      async () => answer(JSON.stringify({ text: 'Hi', alignment: { chars: [], char_start_times_ms: [], char_durations_ms: [] } })),
    ],
  ])('is null for %s', async (_name, response) => {
    expect(await load(response)).toBeNull();
  });
});

describe('loadDemoSound', () => {
  it('is loaded once, and tried again after a failure', async () => {
    vi.resetModules();
    const { loadDemoSound } = await import('../src/audio/demo-clip');
    const request = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network'))
      .mockResolvedValueOnce(answer('gone', 404))
      .mockResolvedValueOnce(answer(wav()));
    vi.stubGlobal('fetch', request);
    await expect(loadDemoSound()).rejects.toThrow();
    await expect(loadDemoSound()).rejects.toThrow();
    const sound = await loadDemoSound();
    expect(sound.sampleRate).toBe(24000);
    expect(await loadDemoSound()).toBe(sound);
    expect(request).toHaveBeenCalledTimes(3);
  });
});

describe('the shipped clip', () => {
  const file = readFileSync('public/demo/demo-hello.wav');
  const { text, alignment } = JSON.parse(readFileSync('public/demo/demo-hello.json', 'utf8')) as DemoScript;
  const { sampleRate, pcm } = parseWavPcm16(new Uint8Array(file).buffer);

  it('is 24 kHz, and its letters are the text', () => {
    expect(sampleRate).toBe(24000);
    expect(alignment.chars.join('')).toBe(text);
    expect(text).not.toMatch(/\d/);
  });

  it('the letters go forward and end with the sound', () => {
    const { char_start_times_ms: starts, char_durations_ms: durations } = alignment;
    expect(starts.filter((start, i) => start < (starts[i - 1] ?? 0))).toEqual([]);
    const soundMs = (pcm.length / 2 / sampleRate) * 1000;
    expect((starts.at(-1) ?? 0) + (durations.at(-1) ?? 0)).toBeLessThanOrEqual(soundMs + 100);
  });
});
