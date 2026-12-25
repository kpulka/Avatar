/**
 * Puts the character alignment onto the chunk's audio timeline (docs/3).
 *
 * The server sends the times relative to the start of the chunk, pauses included: a pause belongs to
 * the space or the punctuation, silence at the start to the start time of the first letter. When the
 * text covers the chunk, these times are right and stay untouched.
 *
 * Observation from the live agent (2026-09-02): the text span can also miss the audio length of its
 * chunk by far (ratio 0.56-2.5x). Text slices are disjoint and sequential across the utterance, so that
 * error ACCUMULATES — the mouth drifts apart in long sentences and at word boundaries. Then the times
 * are scaled linearly onto the audio: 0 stays 0, and the last character ends with the chunk.
 */

import { CharAlignment } from '../types/avatar';

/** Text that covers 90 to 110 % of the audio: the delivered times are kept. */
const KEEP_FROM = 0.9;
const KEEP_TO = 1.1;
/** The scale factor is CLAMPED to this range (a ratio outside it is too pathological to trust). */
const MIN_FACTOR = 0.5;
/** Header observation: ratios up to 2.5x occur on the live agent. */
const MAX_FACTOR = 2.5;

const clampFactor = (raw: number): number => Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, raw));

export function rescaleAlignmentToAudio(alignment: CharAlignment, audioDurMs: number): CharAlignment {
  const { chars, char_start_times_ms: starts, char_durations_ms: durs } = alignment;
  if (!Array.isArray(starts) || starts.length === 0) return alignment;
  if (!Array.isArray(durs) || durs.length !== starts.length) return alignment;
  // JSON-derived times can be NaN/Infinity from a buggy backend — never propagate them.
  if (!starts.every(Number.isFinite) || !durs.every(Number.isFinite)) return alignment;
  if (!Number.isFinite(audioDurMs) || audioDurMs <= 0) return alignment;

  const lastIdx = starts.length - 1;
  const lastCharEndMs = (starts[lastIdx] ?? 0) + (durs[lastIdx] ?? 0);
  if (lastCharEndMs <= 0) return alignment;

  // Two comparisons instead of Math.abs(coverage - 1): in floating point 1.1 - 1 is a little more than 0.1.
  const coverage = lastCharEndMs / audioDurMs;
  if (coverage >= KEEP_FROM && coverage <= KEEP_TO) return alignment;

  const factor = clampFactor(audioDurMs / lastCharEndMs);
  return {
    chars,
    char_start_times_ms: starts.map((s) => Math.max(0, s * factor)),
    char_durations_ms: durs.map((d) => Math.max(0, d * factor)),
    source: alignment.source,
  };
}
