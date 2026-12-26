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
  if (8 + view.getUint32(4, true) !== file.byteLength) throw new Error('A WAV file of another length than it says');
  let sampleRate = 0;
  let sound: DemoSound | null = null;
  // Every chunk is looked at, also after the sound: a file that is cut off must not be kept.
  for (let at = 12; at < file.byteLength;) {
    const body = at + 8;
    if (body > file.byteLength) throw new Error('A WAV file that is cut off');
    const name = id(at);
    const size = view.getUint32(at + 4, true);
    const next = body + size + (size % 2); // a chunk of odd length has a padding byte
    if (next > file.byteLength) throw new Error('A WAV file that is cut off');
    if (name === 'fmt ') {
      if (size < 16) throw new Error('A WAV file with a broken format chunk');
      const [format, channels, bits] = [view.getUint16(body, true), view.getUint16(body + 2, true), view.getUint16(body + 14, true)];
      if (format !== 1 || channels !== 1 || bits !== 16) throw new Error('Not a WAV file with 16 bit mono');
      sampleRate = view.getUint32(body + 4, true);
    } else if (name === 'data' && size > 0 && sampleRate > 0) {
      if (size % 2) throw new Error('A WAV file with half a sample');
      sound ??= { sampleRate, pcm: new Uint8Array(file.slice(body, body + size)) };
    }
    at = next;
  }
  if (!sound) throw new Error('A WAV file without sound');
  return sound;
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

let loaded: DemoSound | null = null;

/**
 * The .wav file, kept once it has arrived. Until then every attempt has a download of its own: an attempt that was
 * stopped must not decide about the next one.
 */
export async function loadDemoSound(signal?: AbortSignal): Promise<DemoSound> {
  if (loaded) return loaded;
  const response = await fetch(`${CLIP_URL}.wav`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const sound = parseWavPcm16(await response.arrayBuffer());
  return (loaded = sound);
}
