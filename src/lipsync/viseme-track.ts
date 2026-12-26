import type { CharAlignment } from '../types/avatar';
import { ANIM_DEFAULTS } from '../realism/anim-config';
import type { CalibrationProfile } from './calibration';
import { ensureG2pLoaded, isG2pReady, g2pAvailable } from './g2p/g2p-en';
import { charsLookPolish } from './g2p/language';
import { mergeCharAlignmentToPhonemes } from './g2p/phoneme-merge';
import { mapPhonemeToShapes } from './g2p/phoneme-visemes';
import { LipSyncEngine, DEFAULT_LIP_SYNC_ENGINE } from './lipsync-engine';
import { mapCharToShapes, charTokenFor, charPathSpan, CharContext, POLISH_CHAR_CONTEXT } from './viseme-mappings';
import { defaultVisemeShapes, VisemeOverrideMap } from './viseme-overrides';
import { VisemeScheduler, isSpeechShape } from './viseme-scheduler';

const { fallback, viseme } = ANIM_DEFAULTS;

export type CharMapper = (chars: string[], index: number, context?: CharContext) => Map<string, number>;

/** The chunk came without letters; its energies move only the jaw. */
export function isEnergyFallback(alignment: CharAlignment): alignment is CharAlignment & { energies: number[] } {
  return alignment.source === 'energy-fallback' && alignment.energies !== undefined;
}

/**
 * Viseme track: letters with times become mouth poses on the audible audio clock, smoothed by the scheduler
 * (coarticulation). It gives values only; `FaceController` checks the epoch, writes the values and decides
 * when the turn is over.
 */
export class VisemeTrack {
  private readonly scheduler = new VisemeScheduler();
  // Speech-owned shapes (jaw/mouth/tongue/cheek/nose) — the only shapes the viseme scheduler may drive
  private readonly speechShapeList: string[];

  // Character-to-shape mapping function
  private charMapper: CharMapper = mapCharToShapes;

  // Lip-sync engine: 'phoneme-en' / 'phoneme-pl' = G2P layer per language, 'char' = character table (fallback)
  private lipSyncEngine: LipSyncEngine = DEFAULT_LIP_SYNC_ENGINE;

  // Per-VISEME blendshape pose overrides (Viseme Editor) —
  // they take precedence over the default mapping tables.
  private readonly visemeOverrides: Map<string, Map<string, number>> = new Map();

  constructor(availableShapes: string[]) {
    this.speechShapeList = availableShapes.filter(isSpeechShape);

    // EN phoneme layer (docs/3 v1.1): lazy, dynamic load of the CMUdict lexicon.
    // For the first ~1-2 s of a session the char path runs; once loaded
    // it switches to phonemes on its own (isG2pReady).
    ensureG2pLoaded().catch((err) => console.warn('[VisemeTrack] G2P unavailable — staying on the char path:', err));
  }

  /** Puts the visemes of one chunk into the queue; the engine decides how letters become visemes. */
  public enqueue(alignment: CharAlignment, chunkStartTimeSec: number, epoch: number): void {
    if (isEnergyFallback(alignment)) {
      this.enqueueEnergies(alignment, chunkStartTimeSec, epoch);
      return; // do NOT run the per-character loop for the fallback
    }

    // Phoneme layer (LIPS-05, 17-04): character alignment -> phonemes (EN: CMUdict G2P, PL: rules) -> visemes.
    // Silent letters produce no movement; word timings come from the ElevenLabs alignment. The Polish engine
    // needs no lexicon, so it does not wait for the English dictionary.
    const polishEngine = this.lipSyncEngine === 'phoneme-pl';
    if (
      (this.lipSyncEngine === 'phoneme-en' || polishEngine) &&
      (polishEngine || (g2pAvailable() && isG2pReady())) &&
      (alignment.source === undefined || alignment.source === 'elevenlabs')
    ) {
      const spans = mergeCharAlignmentToPhonemes(alignment, { defaultLanguage: polishEngine ? 'pl' : 'en' });
      if (spans.length > 0) {
        const profile = this.scheduler.getCalibrationProfile();
        const syncOffsetSec = profile.syncOffsetMs / 1000;
        for (const span of spans) {
          // An override from the Viseme Editor takes precedence over the default phoneme table.
          const override = this.visemeOverrides.get(span.phoneme);
          const shapes = override ? new Map(override) : mapPhonemeToShapes(span.phoneme);
          if (!shapes || shapes.size === 0) continue; // no pose -> no viseme
          this.scheduler.enqueue({
            epoch,
            char: span.phoneme,
            shapes,
            startTimeSec: chunkStartTimeSec + span.startMs / 1000 + syncOffsetSec,
            durationSec: Math.max(viseme.minDurationSec, span.durationMs / 1000),
          });
        }
        return; // the phoneme queue replaces the per-character loop
      }
      // No spans (e.g. non-letter text only) -> fall through to the per-character loop
    }

    // Character path language context (17-04): the Polish engine, or a chunk with Polish evidence,
    // switches the "ch" digraph to the Polish velar fricative. One scan per chunk, no allocation.
    const charContext = this.lipSyncEngine === 'phoneme-pl' || charsLookPolish(alignment.chars) ? POLISH_CHAR_CONTEXT : undefined;

    // Schedule visemes on the audio timeline
    for (let i = 0; i < alignment.chars.length; i++) {
      const char = alignment.chars[i] ?? ''; // i < alignment.chars.length
      const startMs = alignment.char_start_times_ms[i] ?? 0;
      // A consonant digraph (th, sh, ch ...) is ONE viseme: it spans both letters and the second
      // letter is skipped, so it never fires a phantom pulse of its own.
      const span = charPathSpan(alignment.chars, i);
      const durationMs = (alignment.char_durations_ms[i] ?? 50) + (span === 2 ? (alignment.char_durations_ms[i + 1] ?? 0) : 0);

      // An override from the Viseme Editor (character path) takes precedence over the character table.
      let shapes: Map<string, number>;
      const token = charTokenFor(alignment.chars, i);
      const tokenOverride = token ? this.visemeOverrides.get(token) : undefined;
      if (tokenOverride) {
        shapes = new Map(tokenOverride);
      } else {
        shapes = this.charMapper(alignment.chars, i, charContext);
      }

      const profile = this.scheduler.getCalibrationProfile();
      const syncOffsetSec = profile.syncOffsetMs / 1000;

      this.scheduler.enqueue({
        epoch,
        char,
        shapes,
        startTimeSec: chunkStartTimeSec + startMs / 1000 + syncOffsetSec,
        durationSec: Math.max(viseme.minDurationSec, durationMs / 1000),
      });
      i += span - 1; // skip the second letter of a digraph
    }
  }

  /**
   * Acoustic fallback (LIPS-07): the RMS-energy alignment drives ONLY the jaw
   * (jawOpen ∝ energy, no false vowels).
   */
  private enqueueEnergies(alignment: CharAlignment & { energies: number[] }, chunkStartTimeSec: number, epoch: number): void {
    const profile = this.scheduler.getCalibrationProfile();
    const syncOffsetSec = profile.syncOffsetMs / 1000;
    for (let i = 0; i < alignment.chars.length; i++) {
      const energy = alignment.energies[i] ?? 0;
      if (energy <= fallback.skipEnergyBelow) continue; // silence → no viseme (natural decay)
      const startMs = alignment.char_start_times_ms[i] ?? 0;
      const durationMs = alignment.char_durations_ms[i] ?? 70;
      this.scheduler.enqueue({
        epoch,
        char: '#energy',
        shapes: new Map([['jawOpen', Math.min(fallback.jawCap, energy * fallback.jawScale)]]),
        startTimeSec: chunkStartTimeSec + startMs / 1000 + syncOffsetSec,
        durationSec: Math.max(fallback.minDurationSec, durationMs / 1000),
      });
    }
  }

  /**
   * The smoothed weights of all speech shapes at this time. The scheduler only sees the speech subset, so its
   * foundation rule (no contribution -> decay to 0) can never zero eye/brow regions owned by gaze or emotion.
   * BORROWED: valid until the next update() call.
   */
  public update(nowSec: number, dt: number, epoch: number): ReadonlyMap<string, number> {
    return this.scheduler.update(nowSec, dt, epoch, this.speechShapeList);
  }

  /** Pending visemes. */
  public get length(): number {
    return this.scheduler.getQueueLength();
  }

  /** Empties the queue; the smoothed weights stay. */
  public clear(): void {
    this.scheduler.clear();
  }

  /** Empties the queue and forgets the smoothed weights. */
  public reset(): void {
    this.scheduler.resetAll();
  }

  public setLipSyncEngine(engine: LipSyncEngine): void {
    this.lipSyncEngine = engine;
    this.scheduler.clear();
  }

  public setCharMapper(mapper: CharMapper): void {
    this.charMapper = mapper;
  }

  public setCalibrationProfile(profile: Partial<CalibrationProfile>): void {
    this.scheduler.setCalibrationProfile(profile);
  }

  public getCalibrationProfile(): CalibrationProfile {
    return this.scheduler.getCalibrationProfile();
  }

  /** Taste multiplier of the calibration profile for one shape. */
  public scaleForShape(shape: string): number {
    return this.scheduler.scaleForShape(shape);
  }

  public setOverrides(record: VisemeOverrideMap): void {
    this.visemeOverrides.clear();
    for (const [key, shapes] of Object.entries(record)) {
      this.visemeOverrides.set(key, new Map(Object.entries(shapes)));
    }
  }

  public getOverrides(): VisemeOverrideMap {
    const record: VisemeOverrideMap = {};
    for (const [key, shapes] of this.visemeOverrides.entries()) {
      record[key] = Object.fromEntries(shapes.entries());
    }
    return record;
  }

  /**
   * Effective shapes for a viseme: the override (if any) or the default table.
   * For the character-path 'C' with no context the hard variant is used (preview).
   */
  public resolveVisemeShapes(key: string): Map<string, number> | null {
    const override = this.visemeOverrides.get(key);
    if (override) return new Map(override);
    return defaultVisemeShapes(key);
  }
}
