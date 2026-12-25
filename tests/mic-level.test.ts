import { describe, expect, it } from 'vitest';
import { MicMeter, micLevel } from '../src/audio/mic-level';

const block = (value: number, length = 320): Int16Array => new Int16Array(length).fill(value);

describe('micLevel', () => {
  it.each([
    [0, 0],
    [328, 0.375], // -40 dBFS
    [5828, 1], // -15 dBFS
    [32767, 1],
  ])('constant samples of %i give %f', (value, level) => {
    expect(Math.abs(micLevel(block(value)) - level)).toBeLessThan(0.005);
  });

  it('an empty block is silent', () => {
    expect(micLevel(new Int16Array(0))).toBe(0);
  });
});

describe('MicMeter', () => {
  it('gives one value per 100 ms: the loudest block of that time', () => {
    const meter = new MicMeter();
    const values = [100, 328, 5828, 0, 100].map((value) => meter.push(block(value), 16000));
    expect(values.slice(0, 4)).toEqual([null, null, null, null]);
    expect(values[4]).toBeCloseTo(1, 2);
    // The next 100 ms do not know the loud block any more.
    expect([1, 2, 3, 4, 5].map(() => meter.push(block(0), 16000))).toEqual([null, null, null, null, 0]);
  });

  it('reset() forgets what was heard', () => {
    const meter = new MicMeter();
    for (let i = 0; i < 4; i++) meter.push(block(5828), 16000);
    meter.reset();
    expect([1, 2, 3, 4, 5].map(() => meter.push(block(0), 16000))).toEqual([null, null, null, null, 0]);
  });
});
