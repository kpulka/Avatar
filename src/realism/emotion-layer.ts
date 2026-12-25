import { ANIM_DEFAULTS } from './anim-config';
import { allocProbe } from './alloc-probe';

const { emotion: emotionConfig } = ANIM_DEFAULTS;

/** The one list of emotions: the type, the profiles below and the agent tool `set_emotion` follow it. */
export const EMOTIONS = ['neutral', 'happy', 'surprised', 'focused'] as const;

export type EmotionType = (typeof EMOTIONS)[number];

const EMOTION_PROFILES: Record<EmotionType, Map<string, number>> = {
  neutral: new Map(),
  happy: new Map([
    ['mouthSmileLeft', 0.22],
    ['mouthSmileRight', 0.22],
    ['cheekSquintLeft', 0.12],
    ['cheekSquintRight', 0.12],
  ]),
  surprised: new Map([
    ['browInnerUp', 0.25],
    ['eyeWideLeft', 0.15],
    ['eyeWideRight', 0.15],
  ]),
  focused: new Map([
    ['browDownLeft', 0.12],
    ['browDownRight', 0.12],
  ]),
};

/** Lexical sentiment keyword lists (module consts: no per-call array allocation): whole words and pairs of neighbours. */
const HAPPY_KEYWORDS: readonly string[] = [
  'great',
  'happy',
  'happily',
  'wonderful',
  'glad',
  'awesome',
  'pleasure',
  'super',
  'dobrze',
  'świetnie',
  'nice',
  'love',
  'loved',
  'lovely',
  'excellent',
  'welcome',
  'delighted',
  'congratulations',
  'congrats',
  'haha',
  'hahaha',
];
const SURPRISED_KEYWORDS: readonly string[] = [
  'wow',
  'amazing',
  'tell me',
  'interesting',
  'incredible',
  'surprise',
  'surprised',
  'surprising',
  'whoa',
  'extraordinary',
];
const FOCUSED_KEYWORDS: readonly string[] = [
  'think',
  'thinking',
  'consider',
  'considering',
  'important',
  'problem',
  'problems',
  'solve',
  'solving',
  'let me',
  'analyzing',
  'focus',
  'focused',
  'critical',
];
/** One of these anywhere in the text, and the avatar does not smile: no smile is better than one at the wrong moment. */
const SAD_KEYWORDS: readonly string[] = [
  'sad',
  'sadly',
  'sorry',
  'unfortunately',
  'unhappy',
  'afraid',
  'loss',
  'died',
  'death',
  'grief',
  'tragic',
  'terrible',
  'awful',
];

const CLAUSE_END = /[.,;:!?()\n\u2013\u2014]/;
const WORD = /[\p{L}']+/gu;
const NEGATION = /^(?:not|no|never|without|cannot|hardly)$|n't$/;
/** A negation takes back so many words after it, inside its own clause. */
const NEGATION_REACH = 3;

/** The words of a clause and their pairs with the next word, as far as no negation takes them back. */
function affirmedWords(words: readonly string[]): string[] {
  return words.flatMap((word, i) => {
    const before = words.slice(Math.max(0, i - NEGATION_REACH), i);
    return before.some((w) => NEGATION.test(w)) ? [] : [word, `${word} ${words[i + 1] ?? ''}`];
  });
}

const REFERENCE_FPS = 60;
const STEPS = Math.round(emotionConfig.crossFadeSec * REFERENCE_FPS);
/** Share of the way that is left after k frames at 60 frames per second: every frame goes a part of the rest. */
const REMAINING: number[] = [1];
for (let k = 1; k <= STEPS; k++) REMAINING.push((REMAINING[k - 1] ?? 0) * (1 - Math.sin(((k / STEPS) * Math.PI) / 2)));

/** The same for any time since the start of the cross-fade, so that it does not depend on the frame rate. */
function remainingShare(elapsedSec: number): number {
  const frames = elapsedSec * REFERENCE_FPS;
  const k = Math.floor(frames);
  const share = REMAINING[k] ?? 0; // nothing is left after the last entry
  return share + ((REMAINING[k + 1] ?? 0) - share) * (frames - k);
}

/**
 * Emotion layer (EmotionLayer) analysing the utterance sentiment (REAL-03, docs/3, docs/5)
 */
export class EmotionLayer {
  private currentEmotion: EmotionType = 'neutral';
  private targetEmotion: EmotionType = 'neutral';

  // Current cross-fade weights, and those at its start
  private readonly activeWeights: Map<string, number> = new Map();
  private readonly startWeights: Map<string, number> = new Map();
  private readonly crossFadeDurationSec = emotionConfig.crossFadeSec; // cross-fade between states
  private crossFadeElapsed = emotionConfig.crossFadeSec;

  /**
   * Analyses the utterance text for lexical sentiment
   */
  public analyzeText(text: string): EmotionType {
    const lower = text.toLowerCase().replaceAll('\u2019', "'");
    const clauses = lower.split(CLAUSE_END).map((clause) => clause.match(WORD) ?? []);
    const affirmed = clauses.flatMap(affirmedWords);
    const has = (keywords: readonly string[]): boolean => keywords.some((w) => affirmed.includes(w));

    if (has(HAPPY_KEYWORDS) && !clauses.flat().some((w) => SAD_KEYWORDS.includes(w))) {
      return 'happy';
    }
    if (has(SURPRISED_KEYWORDS) || /\breally\?/.test(lower)) {
      return 'surprised';
    }
    if (has(FOCUSED_KEYWORDS)) {
      return 'focused';
    }

    return 'neutral';
  }

  public setEmotion(type: EmotionType): void {
    if (this.targetEmotion !== type) {
      this.targetEmotion = type;
      this.crossFadeElapsed = 0;
      this.startWeights.clear();
      for (const [shape, weight] of this.activeWeights) this.startWeights.set(shape, weight);
    }
  }

  /**
   * Updates the emotion weights taking the cross-fade into account.
   * BORROWED: returns the layer's internal Map (zero allocation) — read it immediately, never
   * mutate or retain it; use takeWeights() for an owned copy.
   */
  public update(dt: number): ReadonlyMap<string, number> {
    this.crossFadeElapsed = Math.min(this.crossFadeDurationSec, this.crossFadeElapsed + dt);
    const remaining = remainingShare(this.crossFadeElapsed);

    const targetProfile = EMOTION_PROFILES[this.targetEmotion];
    // Pass 1: shapes that were active at the start.
    for (const [shape, startVal] of this.startWeights) {
      this.fadeShape(shape, startVal, targetProfile.get(shape) ?? 0.0, remaining);
    }
    // Pass 2: the other shapes of the profile (no Set union needed, nothing allocated).
    for (const [shape, targetVal] of targetProfile) {
      if (!this.startWeights.has(shape)) this.fadeShape(shape, 0.0, targetVal, remaining);
    }

    if (this.crossFadeElapsed >= this.crossFadeDurationSec) {
      this.currentEmotion = this.targetEmotion;
    }

    return this.activeWeights;
  }

  private fadeShape(shape: string, startVal: number, targetVal: number, remaining: number): void {
    const nextVal = targetVal + (startVal - targetVal) * remaining;
    if (nextVal < emotionConfig.decayEpsilon && targetVal === 0) {
      this.activeWeights.delete(shape);
    } else {
      this.activeWeights.set(shape, nextVal);
    }
  }

  /** Owned copy of the current weights — for non-hot paths that must keep or mutate the result. */
  public takeWeights(): Map<string, number> {
    if (allocProbe.enabled) allocProbe.record();
    return new Map(this.activeWeights);
  }

  public getCurrentEmotion(): EmotionType {
    return this.currentEmotion;
  }

  public getWeight(shape: string): number {
    return this.activeWeights.get(shape) ?? 0.0;
  }
}
