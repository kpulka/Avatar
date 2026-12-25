import { describe, it, expect } from 'vitest';
import { rescaleAlignmentToAudio } from '../src/audio/alignment-rescale';
import { defined } from './helpers/defined';

describe('rescaleAlignmentToAudio (chunk-local alignment drift)', () => {
  const base = {
    chars: [' ', 'm', 'o', 'r', 'n', 'i', 'n', 'g'],
    char_start_times_ms: [0, 60, 120, 180, 240, 300, 360, 420],
    char_durations_ms: [60, 60, 60, 60, 60, 60, 60, 60],
    source: 'elevenlabs' as const,
  };

  it('rescales text (480ms) to the full length of the audio chunk (569ms) — drift removed', () => {
    const out = rescaleAlignmentToAudio(base, 569);
    const factor = 569 / 480;
    expect(out.char_start_times_ms[1]).toBeCloseTo(60 * factor, 3);
    const lastEnd = defined(out.char_start_times_ms[7]) + defined(out.char_durations_ms[7]);
    expect(lastEnd).toBeCloseTo(569, 3);
    // proportions inside are preserved
    expect(out.char_durations_ms[0]).toBeCloseTo(60 * factor, 3);
  });

  it('scale == 1.0 when the text matches the audio exactly', () => {
    const out = rescaleAlignmentToAudio(base, 480);
    expect(out.char_start_times_ms).toEqual(base.char_start_times_ms);
    expect(out.char_durations_ms).toEqual(base.char_durations_ms);
  });

  it('clamps a pathological factor to the range [0.5, 2.5]', () => {
    // 240ms of text over 95ms of audio → raw 0.40 → clamp 0.50
    const short = {
      chars: ['[', 'n'],
      char_start_times_ms: [0, 120],
      char_durations_ms: [120, 120],
      source: 'elevenlabs' as const,
    };
    const out = rescaleAlignmentToAudio(short, 95);
    const lastEnd = defined(out.char_start_times_ms[1]) + defined(out.char_durations_ms[1]);
    expect(lastEnd).toBeCloseTo(240 * 0.5, 3);
  });

  it('returns an empty/invalid alignment unchanged', () => {
    const empty = { chars: [], char_start_times_ms: [], char_durations_ms: [], source: 'elevenlabs' as const };
    expect(rescaleAlignmentToAudio(empty, 500)).toBe(empty);
    expect(rescaleAlignmentToAudio(base, 0)).toBe(base);
  });

  it('keeps the source', () => {
    expect(rescaleAlignmentToAudio(base, 569).source).toBe('elevenlabs');
  });

  it('clamps the upper factor at 2.5 (the ratio range documented from the live agent)', () => {
    const out = rescaleAlignmentToAudio(base, 480 * 4); // raw 4.0 -> 2.5
    expect(out.char_start_times_ms[1]).toBeCloseTo(60 * 2.5, 6);
    // 2.4x is inside the range and is applied as-is
    const inside = rescaleAlignmentToAudio(base, 480 * 2.4);
    expect(inside.char_start_times_ms[1]).toBeCloseTo(60 * 2.4, 6);
  });

  describe('degenerate input (17-03 edge guards)', () => {
    it('NaN or Infinity durations return the input unchanged', () => {
      const bad = { ...base, char_durations_ms: base.char_durations_ms.map((d, i) => (i === 3 ? Number.NaN : d)) };
      expect(rescaleAlignmentToAudio(bad, 569)).toBe(bad);
      const inf = { ...base, char_start_times_ms: base.char_start_times_ms.map((s, i) => (i === 2 ? Infinity : s)) };
      expect(rescaleAlignmentToAudio(inf, 569)).toBe(inf);
    });

    it('a non-finite audio duration returns the input unchanged', () => {
      expect(rescaleAlignmentToAudio(base, Number.NaN)).toBe(base);
      expect(rescaleAlignmentToAudio(base, Infinity)).toBe(base);
    });

    it('negative start times never come out negative', () => {
      const neg = { ...base, char_start_times_ms: base.char_start_times_ms.map((s, i) => (i === 0 ? -40 : s)) };
      const out = rescaleAlignmentToAudio(neg, 569);
      for (const s of out.char_start_times_ms) expect(s).toBeGreaterThanOrEqual(0);
    });

    it('a single-character chunk is rescaled onto the audio', () => {
      const one = { chars: ['a'], char_start_times_ms: [0], char_durations_ms: [100], source: 'elevenlabs' as const };
      const out = rescaleAlignmentToAudio(one, 150);
      expect(out.char_durations_ms[0]).toBeCloseTo(150, 6);
    });
  });

  describe('delivered times are kept when they cover the chunk (SIG-05)', () => {
    /** Ten letters without a pause, from `startMs` to `endMs`. */
    const text = (startMs: number, endMs: number) => {
      const step = (endMs - startMs) / 10;
      return {
        chars: [...'abcdefghij'],
        char_start_times_ms: Array.from({ length: 10 }, (_, i) => startMs + i * step),
        char_durations_ms: Array.from({ length: 10 }, () => step),
        source: 'elevenlabs' as const,
      };
    };

    it.each([900, 920, 1000, 1080, 1100])('%d ms of text over 1000 ms of audio: the same object', (endMs) => {
      const alignment = text(0, endMs);
      expect(rescaleAlignmentToAudio(alignment, 1000)).toBe(alignment);
    });

    it.each([850, 1110])('%d ms of text over 1000 ms of audio: scaled to the whole chunk', (endMs) => {
      const out = rescaleAlignmentToAudio(text(0, endMs), 1000);
      expect(defined(out.char_start_times_ms[9]) + defined(out.char_durations_ms[9])).toBeCloseTo(1000, 6);
      expect(out.char_start_times_ms[5]).toBeCloseTo(500, 6);
    });

    it('silence at the start belongs to the delivered times', () => {
      const alignment = text(300, 1000);
      expect(rescaleAlignmentToAudio(alignment, 1000)).toBe(alignment);
      // When a chunk has to be scaled, it is scaled around 0 and not around its first letter.
      expect(rescaleAlignmentToAudio(text(300, 800), 1000).char_start_times_ms[0]).toBeCloseTo(375, 6);
    });
  });
});
