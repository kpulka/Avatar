import { describe, expect, it } from 'vitest';
import { ulawToPcm16 } from '../src/audio/ulaw';

const decode = (...bytes: number[]): number[] => {
  const pcm = ulawToPcm16(Uint8Array.from(bytes));
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  return bytes.map((_, i) => view.getInt16(i * 2, true));
};

describe('ulawToPcm16 (G.711)', () => {
  it('both codes for silence give 0', () => {
    expect(decode(0xff, 0x7f)).toEqual([0, 0]);
  });

  it('the loudest codes give the full range of the format', () => {
    expect(decode(0x00, 0x80)).toEqual([-32124, 32124]);
  });

  it('the segments between them follow the table of the standard', () => {
    // First code of each segment, positive half: every segment doubles the step.
    expect(decode(0xf0, 0xe0, 0xd0, 0xc0, 0xb0, 0xa0, 0x90)).toEqual([120, 372, 876, 1884, 3900, 7932, 15996]);
  });

  it('the output is twice as long as the input, also for a view inside a larger buffer', () => {
    expect(ulawToPcm16(new Uint8Array(0))).toHaveLength(0);
    const inside = new Uint8Array([0x00, 0x80, 0xff, 0x00]).subarray(1, 3);
    const pcm = ulawToPcm16(inside);
    expect(pcm).toHaveLength(4);
    expect([...pcm]).toEqual([0x7c, 0x7d, 0, 0]); // 32124 as little endian, then silence
  });
});
