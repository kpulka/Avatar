import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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

describe('parseWavPcm16: the length in the header', () => {
  /** The file of `wav()` with `tail` behind it; `declared` bytes more are announced than it had. */
  const longer = (tail: string, declared: number): ArrayBuffer => {
    const file = Buffer.concat([Buffer.from(wav()), Buffer.from(tail)]);
    file.writeUInt32LE(file.readUInt32LE(4) + declared, 4);
    return new Uint8Array(file).buffer;
  };

  it.each([
    ['half a chunk header, the rest announced', longer('LIST', 8)],
    ['half a chunk header', longer('LIST', 4)],
    ['more announced than there is', longer('', 2)],
    ['an odd chunk without its padding byte', longer('LIST\x01\x00\x00\x00x', 9)],
  ])('throws for %s', (_name, file) => {
    expect(() => parseWavPcm16(file)).toThrow();
  });
});

// R03
describe('parseWavPcm16: a file that is cut off or wrong', () => {
  const bytes = (): Uint8Array => new Uint8Array(wav());
  /** Offset of a chunk in the file of `wav()`. */
  const at = (name: string): number => Buffer.from(bytes()).indexOf(name);
  const patched = (offset: number, value: number): ArrayBuffer => {
    const file = bytes();
    new DataView(file.buffer).setUint32(offset, value, true);
    return file.buffer as ArrayBuffer;
  };

  it.each<[string, () => ArrayBuffer]>([
    ['less sound than announced', () => patched(at('data') + 4, 606_720)],
    ['a chunk after the sound that is cut off', () => new Uint8Array([...bytes(), ...Buffer.from('LIST'), 9, 0, 0, 0, 1]).buffer],
    ['half a sample', () => wav({ pcm: [1, 2, 3] })],
    ['a format chunk that is too small', () => patched(at('fmt ') + 4, 14)],
  ])('throws for %s', (_name, file) => {
    expect(() => parseWavPcm16(file())).toThrow();
  });
});

// R04: every case gets a fake key and a fake `fetch`, so nothing can be sent or paid for.
describe('scripts/make-demo-clip.mjs', () => {
  const script = resolve('scripts/make-demo-clip.mjs');
  const fakeFetch = "data:text/javascript,globalThis.fetch=async()=>{console.log('SENT');return new Response('',{status:500})}";
  const run = (args: string[], cwd = tmpdir()) =>
    spawnSync(process.execPath, ['--import', fakeFetch, script, ...args], {
      cwd, // nothing may be written into the repository
      env: { ...process.env, ELEVENLABS_API_KEY: 'fake-test-key' },
      encoding: 'utf8',
    });

  it.each([[['--result=', '--pcm=']], [['--result=']], [['--result=x.json', '--pcm=']], [['--result', 'x.json']]])(
    '%j is an error, and nothing is sent',
    (args) => {
      const { status, stdout, stderr } = run(args);
      expect(stdout).not.toContain('SENT');
      expect(status).toBe(2);
      expect(stderr).toContain('Usage:');
    },
    60_000
  );

  /** Two frames of silence, 144 bytes each: MPEG 2, layer III, 48 kbit/s, 24 kHz. */
  const mp3 = Buffer.alloc(288);
  for (const at of [0, 144]) mp3.set([0xff, 0xf3, 0x64, 0xc4], at);

  it.each([
    ['sound that begins with -1', Buffer.from([0xff, 0xff, 0xff, 0xff, 0xfe, 0xff]), true],
    ['sound that begins with 255', Buffer.from([0xff, 0x00, 0xff, 0x00]), true],
    ['sound that begins like one MP3 frame', Buffer.concat([mp3.subarray(0, 4), Buffer.alloc(284)]), true],
    ['an MP3 file', mp3, false],
    ['an MP3 file with a tag', Buffer.from('ID3\x04\x00\x00'), false],
    ['a WAV file', Buffer.from('RIFF\x00\x00\x00\x00'), false],
    ['an Ogg file', Buffer.from('OggS\x00\x02'), false],
  ])(
    'A-10: %s',
    (_name, pcm, isAccepted) => {
      const dir = mkdtempSync(join(tmpdir(), 'demo-clip-'));
      try {
        writeFileSync(join(dir, 'sound.pcm'), pcm);
        const timestamps = { characters: ['H'], character_start_times_seconds: [0], character_end_times_seconds: [0.1] };
        writeFileSync(join(dir, 'result.json'), JSON.stringify({ timestamps }));
        const { status, stderr } = run(['--result', 'result.json', '--pcm', 'sound.pcm'], dir);
        expect(stderr).toBe(isAccepted ? '' : 'Ask fal.ai for output_format pcm_24000\n');
        expect(status).toBe(isAccepted ? 0 : 1);
        expect(existsSync(join(dir, 'public/demo/demo-hello.wav'))).toBe(isAccepted);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    60_000
  );

  it('without an option it prints its help, and nothing is sent', () => {
    const { status, stdout } = run([]);
    expect(stdout).not.toContain('SENT');
    expect(stdout).toContain('--generate');
    expect(status).toBe(0);
  }, 60_000);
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
