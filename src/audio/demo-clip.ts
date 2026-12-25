/** The recorded sentence of "Play demo": a sound and the times of its letters (made with scripts/make-demo-clip.mjs). */
import type { CharAlignment } from '../types/avatar';

const CLIP_URL = `${import.meta.env.BASE_URL}demo/demo-hello`;

export interface DemoScript {
  text: string;
  alignment: CharAlignment;
}

export interface DemoSound {
  sampleRate: number;
  pcm: Uint8Array;
}

/** Walks the RIFF chunks. Only 16 bit mono; otherwise it throws. The browser decoder would change the sample rate. */
export function parseWavPcm16(file: ArrayBuffer): DemoSound {
  const view = new DataView(file);
  const id = (at: number): string => String.fromCharCode(...new Uint8Array(file, at, 4));
  if (file.byteLength < 12 || id(0) !== 'RIFF' || id(8) !== 'WAVE') throw new Error('Not a WAV file');
  let sampleRate = 0;
  for (let at = 12; at + 8 <= file.byteLength;) {
    const name = id(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (name === 'fmt ') {
      const [format, channels, bits] = [view.getUint16(body, true), view.getUint16(body + 2, true), view.getUint16(body + 14, true)];
      if (format !== 1 || channels !== 1 || bits !== 16) throw new Error('Not a WAV file with 16 bit mono');
      sampleRate = view.getUint32(body + 4, true);
    } else if (name === 'data' && size > 0 && sampleRate > 0) {
      return { sampleRate, pcm: new Uint8Array(file.slice(body, body + size)) };
    }
    at = body + size + (size % 2); // a chunk of odd length has a padding byte
  }
  throw new Error('A WAV file without sound');
}

/** The .json file. `null` when it is missing or not usable; never throws. */
export async function loadDemoScript(): Promise<DemoScript | null> {
  try {
    const response = await fetch(`${CLIP_URL}.json`);
    if (!response.ok) return null;
    // A development server answers a missing file with a web page: that is not JSON and counts as missing.
    const script = (await response.json()) as Partial<DemoScript> | null;
    const { chars, char_start_times_ms: starts, char_durations_ms: durations } = script?.alignment ?? {};
    const isUsable =
      typeof script?.text === 'string' &&
      Array.isArray(chars) &&
      Array.isArray(starts) &&
      Array.isArray(durations) &&
      chars.length > 0 &&
      chars.length === starts.length &&
      chars.length === durations.length;
    return isUsable ? (script as DemoScript) : null;
  } catch {
    return null;
  }
}

let sound: Promise<DemoSound> | null = null;

/** The .wav file, loaded once. After a failure the next call tries again. */
export function loadDemoSound(): Promise<DemoSound> {
  sound ??= fetchSound().catch((error: unknown) => {
    sound = null;
    throw error;
  });
  return sound;
}

async function fetchSound(): Promise<DemoSound> {
  const response = await fetch(`${CLIP_URL}.wav`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseWavPcm16(await response.arrayBuffer());
}
