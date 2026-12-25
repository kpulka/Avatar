import { describe, it, expect } from 'vitest';
import {
  MIC_CHUNK_SAMPLES,
  MIC_RATE,
  MicResampler,
  float32ToInt16,
  int16ToBase64,
  base64ToPcmBytes,
  pcmBytesToFloat32,
} from '../src/audio/pcm-resampler';

const AMPLITUDE = 0.5;

/** One second of a pure tone, pushed in blocks of the given size. */
function resampleTone(inRate: number, hz: number, blockSize = 128): Int16Array[] {
  const input = Float32Array.from({ length: inRate }, (_, i) => AMPLITUDE * Math.sin((2 * Math.PI * hz * i) / inRate));
  const chunks: Int16Array[] = [];
  const resampler = new MicResampler(inRate, (chunk) => chunks.push(chunk));
  for (let i = 0; i < input.length; i += blockSize) resampler.push(input.subarray(i, i + blockSize));
  return chunks;
}

/** The output between -1 and 1, without the first chunk: the filter starts in silence. */
const settled = (chunks: readonly Int16Array[]): number[] =>
  chunks.slice(1).flatMap((chunk) => Array.from(chunk, (value) => value / 32768));

const rms = (samples: readonly number[]): number => Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);

/** Effective value against that of the input tone, in dB. */
const levelDb = (samples: readonly number[]): number => 20 * Math.log10(rms(samples) / (AMPLITUDE / Math.SQRT2));

/** What is left of the output when the tone itself is taken out: noise and distortion. */
function residue(samples: readonly number[], hz: number): number[] {
  const wave = (shape: (angle: number) => number): number[] => samples.map((_, i) => shape((2 * Math.PI * hz * i) / MIC_RATE));
  const [sine, cosine] = [wave(Math.sin), wave(Math.cos)];
  const share = (of: readonly number[]): number => (2 / samples.length) * samples.reduce((sum, value, i) => sum + value * (of[i] ?? 0), 0);
  const [a, b] = [share(sine), share(cosine)];
  return samples.map((value, i) => value - a * (sine[i] ?? 0) - b * (cosine[i] ?? 0));
}

describe('PCM Resampler and Format Utilities', () => {
  it.each([44100, 48000])('a tone of 10 kHz does not come back as a tone inside the speech (%i Hz)', (inRate) => {
    expect(levelDb(settled(resampleTone(inRate, 10_000)))).toBeLessThan(-40);
  });

  // 16000 Hz: the rate of the whole computer while a Bluetooth headset is used for speaking.
  it.each([16000, 44100, 48000])('speech keeps its level and stays clean (%i Hz)', (inRate) => {
    for (const hz of [300, 1000, 3000, 5000, 6000]) {
      const samples = settled(resampleTone(inRate, hz));
      expect(Math.abs(levelDb(samples)), `level at ${hz} Hz`).toBeLessThan(0.5);
      expect(levelDb(residue(samples, hz)), `noise at ${hz} Hz`).toBeLessThan(-60);
    }
  });

  it('one second gives 25 ms chunks, whatever the size of the microphone blocks', () => {
    const chunks = resampleTone(48000, 440);
    expect(chunks.length).toBeGreaterThanOrEqual(39);
    expect(chunks.length).toBeLessThanOrEqual(40);
    expect(new Set(chunks.map((chunk) => chunk.length))).toEqual(new Set([MIC_CHUNK_SAMPLES]));
    for (const inRate of [44100, 48000]) {
      const inBlocks = resampleTone(inRate, 440);
      expect(resampleTone(inRate, 440, 1000)).toEqual(inBlocks);
      expect(resampleTone(inRate, 440, inRate)).toEqual(inBlocks);
    }
  });

  it('converts Float32 [-1, 1] to Int16 with correct boundary clipping', () => {
    const input = new Float32Array([-1.0, 0.0, 1.0, 1.5, -2.0]);
    const output = float32ToInt16(input);

    expect(output[0]).toBe(-32768);
    expect(output[1]).toBe(0);
    expect(output[2]).toBe(32767);
    expect(output[3]).toBe(32767); // clipped
    expect(output[4]).toBe(-32768); // clipped
  });

  it('performs lossless round-trip between Int16, Base64, and PCM bytes', () => {
    const originalInt16 = new Int16Array([0, 1000, -1000, 32767, -32768]);
    const base64 = int16ToBase64(originalInt16);
    expect(typeof base64).toBe('string');
    expect(base64.length).toBeGreaterThan(0);

    const decodedBytes = base64ToPcmBytes(base64);
    expect(decodedBytes.length).toBe(originalInt16.length * 2);

    const floats = pcmBytesToFloat32(decodedBytes);
    expect(floats.length).toBe(originalInt16.length);

    expect(floats[0]).toBeCloseTo(0.0);
    expect(floats[3]).toBeCloseTo(1.0, 2);
    expect(floats[4]).toBeCloseTo(-1.0, 2);
  });
});
