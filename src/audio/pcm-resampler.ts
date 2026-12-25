/**
 * Utilities for audio resampling, PCM format conversion and base64 encoding (docs/2, docs/4)
 */

/** What the voice server gets: 16 kHz, one channel, 25 ms per message. */
export const MIC_RATE = 16000;
export const MIC_CHUNK_SAMPLES = 400;

/** Half the length of the low-pass filter in output samples, and its cut-off as a share of the output rate (7.2 kHz). */
const FILTER_HALF = 10;
const FILTER_CUT = 0.45;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * Turns microphone blocks of any size into chunks for the voice server. A low-pass filter (windowed sinc) removes what
 * 16 kHz cannot carry; without it those tones come back as wrong tones inside the speech. The state between two blocks
 * is kept, so they join without a click. It runs on the audio thread and creates nothing except the finished chunks.
 */
export class MicResampler {
  /** Output sample n lies at the input position (phase + n * down) / up. */
  private readonly up: number;
  private readonly down: number;
  private phase = 0;
  /** Length of the filter in input samples. */
  private readonly taps: number;
  /** One set of `taps` weights per fraction of an input sample, one set after the other. */
  private readonly weights: Float32Array;
  /** Input that is still needed. Only the first `filled` samples count. */
  private buffer: Float32Array;
  private filled: number;
  private readonly chunk = new Float32Array(MIC_CHUNK_SAMPLES);

  constructor(
    inRate: number,
    private readonly onChunk: (chunk: Int16Array<ArrayBuffer>) => void
  ) {
    const common = gcd(inRate, MIC_RATE);
    this.up = MIC_RATE / common;
    this.down = inRate / common;
    const ratio = Math.max(1, inRate / MIC_RATE);
    const half = Math.ceil(FILTER_HALF * ratio);
    const cut = FILTER_CUT / ratio; // cycles per input sample
    this.taps = 2 * half;
    this.weights = new Float32Array(this.up * this.taps);
    for (let fraction = 0; fraction < this.up; fraction++) {
      const set = this.weights.subarray(fraction * this.taps, (fraction + 1) * this.taps);
      let sum = 0;
      for (let k = 0; k < this.taps; k++) {
        const x = k - (half - 1) - fraction / this.up; // distance to the output sample in input samples
        const sinc = x === 0 ? 2 * cut : Math.sin(2 * Math.PI * cut * x) / (Math.PI * x);
        const weight = sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half)); // Hann window
        set[k] = weight;
        sum += weight;
      }
      set.set(set.map((weight) => weight / sum)); // a constant signal keeps its level
    }
    this.buffer = new Float32Array(this.taps + Math.ceil((MIC_CHUNK_SAMPLES * this.down) / this.up) + 1024);
    this.filled = this.taps - 1; // silence before the first sample
  }

  /** Forgets the sound that is not in a finished chunk yet. */
  public reset(): void {
    this.phase = 0;
    this.filled = this.taps - 1;
    this.buffer.fill(0, 0, this.filled);
  }

  public push(block: Float32Array): void {
    if (this.filled + block.length > this.buffer.length) {
      const larger = new Float32Array(this.filled + block.length);
      larger.set(this.buffer.subarray(0, this.filled));
      this.buffer = larger;
    }
    this.buffer.set(block, this.filled);
    this.filled += block.length;
    while (this.inputIndex(MIC_CHUNK_SAMPLES - 1) + this.taps <= this.filled) this.finishChunk();
  }

  /** First input sample that output sample n needs. */
  private inputIndex(n: number): number {
    return Math.floor((this.phase + n * this.down) / this.up);
  }

  private finishChunk(): void {
    for (let n = 0; n < MIC_CHUNK_SAMPLES; n++) {
      const from = this.inputIndex(n);
      const set = ((this.phase + n * this.down) % this.up) * this.taps;
      let value = 0;
      // Both indices are inside their arrays: k < taps, and push() waits for the input that the whole chunk needs.
      for (let k = 0; k < this.taps; k++) value += (this.weights[set + k] ?? 0) * (this.buffer[from + k] ?? 0);
      this.chunk[n] = value;
    }
    const used = this.inputIndex(MIC_CHUNK_SAMPLES);
    this.phase = (this.phase + MIC_CHUNK_SAMPLES * this.down) % this.up;
    this.buffer.copyWithin(0, used, this.filled);
    this.filled -= used;
    this.onChunk(float32ToInt16(this.chunk));
  }
}

/**
 * Converts Float32 samples [-1.0, 1.0] to 16-bit PCM Int16 [-32768, 32767]
 */
export function float32ToInt16(input: Float32Array): Int16Array<ArrayBuffer> {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    // Clamp to the range [-1.0, 1.0] and scale to Int16
    const s = Math.max(-1.0, Math.min(1.0, input[i] ?? 0)); // i < input.length
    output[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return output;
}

/**
 * Encodes an Int16Array (16-bit PCM little endian) to a base64 string
 */
export function int16ToBase64(input: Int16Array): string {
  const uint8 = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  let binary = '';
  const len = uint8.byteLength;
  const chunkSize = 0x8000; // 32KB chunks avoiding a stack overflow in String.fromCharCode

  for (let i = 0; i < len; i += chunkSize) {
    const slice = uint8.subarray(i, Math.min(i + chunkSize, len));
    binary += String.fromCharCode.apply(null, slice as unknown as number[]);
  }

  return btoa(binary);
}

/**
 * Decodes a base64 string representing 16-bit PCM (little endian) to a Uint8Array
 */
export function base64ToPcmBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Converts raw 16-bit PCM bytes (Uint8Array) to a Float32Array for the Web Audio API
 */
export function pcmBytesToFloat32(bytes: Uint8Array): Float32Array<ArrayBuffer> {
  const sampleCount = Math.floor(bytes.length / 2);
  const out = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }

  return out;
}
