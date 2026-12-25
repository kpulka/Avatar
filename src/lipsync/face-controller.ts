import { FaceDriver, CharAlignment, FramesClip, AnimationMode, EyeLookWeights, GazeProvider } from '../types/avatar';
import { AudioEngine } from '../audio/audio-engine';
import { FramesTrack } from './frames-track';
import { VisemeTrack, isEnergyFallback, CharMapper } from './viseme-track';
import { isSpeechShape } from './viseme-scheduler';
import type { LipSyncEngine } from './lipsync-engine';
import { loadVisemeOverrides, defaultVisemeShapes, VisemeOverrideMap } from './viseme-overrides';
import { ProceduralBlink } from './procedural-blink';
import { EmotionLayer, EmotionType } from '../realism/emotion-layer';
import { CalibrationProfile } from './calibration';
import { createAudibleClock } from '../audio/audible-clock';
import { ANIM_DEFAULTS, clamp01 } from '../realism/anim-config';
import { allocProbe } from '../realism/alloc-probe';

export type FaceState = 'IDLE' | 'SPEAKING' | 'RELAXING';

const { relax, emotion, manual, common, gaze: gazeConfig } = ANIM_DEFAULTS;

/** The eyeLook* morphs owned by the gaze provider (fixed key order, no per-frame Object.entries). */
const EYE_LOOK_SHAPES: ReadonlyArray<keyof EyeLookWeights> = [
  'eyeLookInLeft',
  'eyeLookOutLeft',
  'eyeLookUpLeft',
  'eyeLookDownLeft',
  'eyeLookInRight',
  'eyeLookOutRight',
  'eyeLookUpRight',
  'eyeLookDownRight',
];

/** Anatomical guard on manual overrides: mouthClose may not exceed jawOpen + margin. */
const guardClose = (close: number, jaw: number): number => Math.min(close, jaw + manual.jawGuardMargin);

export interface FaceControllerOptions {
  /** Time (AudioContext seconds) currently audible; defaults to the latency-compensated audio clock. */
  audibleClock?: () => number;
  /** Wall clock in milliseconds for RELAXING / turn boundaries; defaults to performance.now. */
  nowMs?: () => number;
  /** Test/debug only: enables the allocation probe (see alloc-probe.ts). */
  debugAllocations?: boolean;
}

/**
 * FaceController — state machine (IDLE -> SPEAKING -> RELAXING -> IDLE).
 * The only module in the whole system allowed to write weights to FaceDriver (docs/4).
 *
 * TIMEBASE CONTRACT — one clock per concern, no arithmetic across clocks:
 *   - AUDIO clock (`audibleClock`, AudioContext seconds compensated for output latency) owns
 *     everything that must agree with what is heard: viseme scheduling, frames playback
 *     (baseSec + timeSec), the end-of-turn test (`hasPendingAudio`).
 *   - WALL clock (`nowMs`, default performance.now) owns RELAXING, the turn-boundary
 *     re-anchoring and blinking: the 150 ms ease-out is a UI-time ramp and a blink is not
 *     lip-synced, so neither may stall when the audio context is suspended (before the first
 *     click it always is). Injectable so tests drive it by hand.
 *   - rAF timestamp / `dt` (seconds, capped at 0.1 s by the render loop) owns damping
 *     (`1 - exp(-lambda * dt)`, FPS independent), emotion cross-fade and gaze/saccade scheduling.
 *     The dt cap makes integrators run in deliberate slow motion under very long frames.
 */
export class FaceController {
  private readonly driver: FaceDriver;
  private readonly engine: AudioEngine;
  private readonly audibleClock: () => number;
  private readonly nowMs: () => number;
  private readonly letters: VisemeTrack;
  private readonly blinker: ProceduralBlink;
  private readonly emotionLayer: EmotionLayer;

  private state: FaceState = 'IDLE';
  private relaxStartedAt = 0;

  // --- Animation mode (08-CONTEXT v2): 'viseme' (default) | 'frames' (absolute A2F frames) ---
  private animationMode: AnimationMode = 'viseme';
  /** Mode change deferred to the turn boundary (per-turn router — no mid-turn face cuts). */
  private pendingMode: AnimationMode | null = null;

  private readonly frames = new FramesTrack();

  // Current smoothed speech-key weights for the relax phase
  private readonly currentWeights: Map<string, number> = new Map();
  private readonly manualOverrides: Map<string, number> = new Map();

  // Eyelid blinking function
  private blinkProvider: (() => { left: number; right: number }) | null = null;
  // Procedural eye-look morph weights (data only — this class stays the single morph writer)
  private gazeProvider: GazeProvider | null = null;
  constructor(driver: FaceDriver, engine: AudioEngine, options: FaceControllerOptions = {}) {
    this.driver = driver;
    this.engine = engine;
    // Mouth timing follows the time actually HEARD (output latency compensated), not the render position.
    this.audibleClock = options.audibleClock ?? createAudibleClock(engine.ctx);
    this.nowMs = options.nowMs ?? (() => performance.now());
    if (options.debugAllocations) {
      allocProbe.enabled = true;
      allocProbe.reset();
    }
    this.letters = new VisemeTrack(driver.listAvailableShapes());
    this.blinker = new ProceduralBlink();
    this.emotionLayer = new EmotionLayer();
    this.blinkProvider = () => this.blinker.update(this.nowMs() / 1000);

    // Viseme overrides from the Editor (if saved in localStorage)
    this.applyVisemeOverridesRecord(loadVisemeOverrides());
  }

  /** Replaces the whole viseme override map (called when saving from the Editor). */
  public applyVisemeOverridesRecord(record: VisemeOverrideMap): void {
    this.letters.setOverrides(record);
  }

  /** Current animation mode: 'viseme' (LIVE) | 'frames' (absolute A2F frames). */
  public getAnimationMode(): AnimationMode {
    return this.animationMode;
  }

  /**
   * Switches the animation mode.
   * - Without `deferToTurnEnd`: immediately (dev-switch) — clears the scheduler/frame buffer and
   *   eases out through RELAXING from the current pose (never a hard snap to neutral).
   * - With `deferToTurnEnd: true`: if speech is in progress (SPEAKING), the change is stored in
   *   `pendingMode` and applied at the turn boundary (end of speech or interruption) — without
   *   cutting the face mid-sentence (per-turn router).
   */
  public setAnimationMode(mode: AnimationMode, opts?: { deferToTurnEnd?: boolean }): void {
    if (mode === this.animationMode) {
      this.pendingMode = null;
      return;
    }
    if (opts?.deferToTurnEnd && this.state === 'SPEAKING') {
      this.pendingMode = mode;
      return;
    }
    this.switchModeAtBoundary(mode);
  }

  /**
   * The single mode-switch semantics (immediate and deferred requests both land here):
   * both tracks are dropped, and unless the face is already IDLE it eases out through RELAXING
   * from `currentWeights` — a switch can therefore never pop the face to neutral.
   */
  private switchModeAtBoundary(mode: AnimationMode): void {
    this.animationMode = mode;
    this.pendingMode = null;
    this.letters.clear();
    this.frames.reset();
    if (this.state === 'IDLE') {
      // Nothing to preserve; only a leftover dev pose (previewViseme / sliders) needs wiping.
      if (this.manualOverrides.size > 0) this.resetFaceToNeutral();
      console.debug(`[FaceController] Animation mode → ${mode} (IDLE)`);
      return;
    }
    this.clearManualOverrideMap();
    this.state = 'RELAXING';
    this.relaxStartedAt = this.nowMs();
    console.debug(`[FaceController] Animation mode → ${mode} (turn boundary, RELAXING)`);
  }

  /**
   * Applies the deferred mode change (pendingMode) at the turn boundary.
   * Returns true if the mode was actually switched.
   */
  private commitPendingMode(): boolean {
    if (this.pendingMode === null || this.pendingMode === this.animationMode) {
      this.pendingMode = null;
      return false;
    }
    this.switchModeAtBoundary(this.pendingMode);
    return true;
  }

  /**
   * Injects an absolute frame stream (frames mode, contract v2). `clip.frames[].timeSec` is RELATIVE to
   * `baseSec`, the start of the sound on the audio axis (from AudioEngine.playChunk).
   */
  public feedFrames(clip: FramesClip, baseSec: number, epoch: number): void {
    if (epoch !== this.engine.getEpoch()) {
      console.warn('[FaceController] feedFrames from a stale epoch — ignoring');
      return;
    }

    // One source at a time: drop any visemes left over from the previous track.
    this.letters.clear();
    if (this.state === 'RELAXING' || this.state === 'IDLE') {
      this.state = 'SPEAKING';
      this.clearManualOverrideMap();
    }

    this.frames.load(clip, baseSec);
    console.debug(
      `[FaceController] feedFrames: ${this.frames.length} frames, base=${baseSec.toFixed(3)}s, ` +
        `shapes=${clip.shapes?.length ?? 0}, eyes=${this.frames.carriesEyes}`
    );
  }

  /** Number of pending frames (frames track). */
  public getFrameQueueLength(): number {
    return this.frames.length;
  }

  /**
   * Static mouth-pose preview for any viseme (Viseme Editor).
   * Applies poses on the model while the agent is not speaking; speech (onAudioChunk) clears the preview.
   */
  public previewViseme(key: string | null): void {
    if (this.state === 'SPEAKING') return;
    this.resetFaceToNeutral();
    if (!key) return;
    const shapes = this.letters.resolveVisemeShapes(key);
    if (!shapes) return;
    for (const [shape, value] of shapes.entries()) {
      this.setManualOverride(shape, value);
    }
  }

  public setCharMapper(mapper: CharMapper): void {
    this.letters.setCharMapper(mapper);
  }

  /** Selects the lip-sync engine: 'phoneme-en' / 'phoneme-pl' (G2P per language) or 'char' (character table). */
  public setLipSyncEngine(engine: LipSyncEngine): void {
    this.letters.setLipSyncEngine(engine);
  }

  public setBlinkProvider(provider: () => { left: number; right: number }): void {
    this.blinkProvider = provider;
  }

  /**
   * Registers the procedural gaze source (eyeLook* weights, data only — mirrors the blink
   * provider). FaceController applies them itself, so it stays the only morph writer.
   */
  public setGazeProvider(provider: GazeProvider | null): void {
    this.gazeProvider = provider;
  }

  /**
   * True while procedural eye writers (blink, gaze morphs AND the eyeball bones driven by the
   * scene) may act — false when the active frames clip carries its own eyes (A2F).
   */
  public areProceduralEyesActive(): boolean {
    return this.eyeWritersAllowed();
  }

  private eyeWritersAllowed(): boolean {
    return !(this.animationMode === 'frames' && this.frames.carriesEyes);
  }

  public setEmotion(type: EmotionType): void {
    this.emotionLayer.setEmotion(type);
  }

  public analyzeAndApplyEmotion(text: string): void {
    const emotion = this.emotionLayer.analyzeText(text);
    this.emotionLayer.setEmotion(emotion);
  }

  /**
   * Called when an audio chunk with alignment is received (docs/2, docs/4)
   */
  public onAudioChunk(alignment: CharAlignment, chunkStartTimeSec: number, epoch: number): void {
    // If the chunk comes from a stale epoch (before the interruption), ignore it
    if (epoch !== this.engine.getEpoch()) {
      return;
    }

    // A chunk without letters forgets the test poses also in the middle of the speech.
    if (this.state !== 'SPEAKING' || isEnergyFallback(alignment)) {
      this.state = 'SPEAKING';
      this.clearManualOverrideMap();
    }

    this.letters.enqueue(alignment, chunkStartTimeSec, epoch);
  }

  public setCalibrationProfile(profile: Partial<CalibrationProfile>): void {
    this.letters.setCalibrationProfile(profile);
  }

  public getCalibrationProfile(): CalibrationProfile {
    return this.letters.getCalibrationProfile();
  }

  /**
   * Static mouth-pose preview for the chosen phoneme (for tests in the calibrator)
   */
  public testPhoneme(phonemeKey: 'A' | 'E' | 'O' | 'U' | 'M' | 'SZ' | 'F' | 'neutral'): void {
    // A calibrator button must never cut a live turn (same guard as previewViseme).
    if (this.state === 'SPEAKING') return;
    this.resetFaceToNeutral();

    if (phonemeKey === 'neutral') {
      this.state = 'RELAXING';
      this.relaxStartedAt = this.nowMs();
      return;
    }

    // The calibrator vocabulary (A/E/O/U/M/SZ/F) reads the SAME tables as live speech (single source
    // of truth, 17-02): M and F come from the phoneme table, A/E/O/U/SZ from the character table.
    // Table values are effective targets; the profile scale is applied exactly as the scheduler does it.
    const shapes = defaultVisemeShapes(phonemeKey);
    if (!shapes) return;
    for (const [shape, value] of shapes.entries()) {
      this.setManualOverride(shape, value * this.letters.scaleForShape(shape));
    }
  }

  /**
   * Called immediately on interruption (barge-in from the server or the UI)
   */
  public onInterruption(): void {
    this.letters.clear();
    this.frames.dropFrames();
    // A deferred mode change is applied right at the interruption (turn boundary).
    if (this.commitPendingMode()) {
      console.debug('[FaceController] Facial interruption -> mode switched');
      return;
    }
    // IDLE stays IDLE (nothing to relax from); RELAXING re-anchors its timer; SPEAKING relaxes.
    if (this.state === 'IDLE') return;
    this.state = 'RELAXING';
    this.relaxStartedAt = this.nowMs();
    console.debug('[FaceController] Facial interruption -> RELAXING state');
  }

  /**
   * Frames track — applies absolute frames (contract v2). Stores currentWeights so RELAXING starts from
   * the last pose. Emotions: only the shapes NOT owned by the clip (e.g. brows) receive the base emotion,
   * at emotion.mixFactorSpeaking — the same policy as the viseme track.
   */
  private updateFrames(nowSec: number, emotionWeights: ReadonlyMap<string, number>): void {
    if (this.frames.length > 0) {
      const weights = this.frames.update(nowSec);
      if (!weights) return; // before the first frame

      for (const [shape, w] of weights) {
        this.currentWeights.set(shape, w);
        this.driver.applyWeight(shape, w);
      }

      // Emotions outside the clip: same mix as the viseme track (one policy for both).
      for (const [shape, emWeight] of emotionWeights.entries()) {
        if (shape.startsWith('eyeBlink')) continue;
        if (this.frames.owns(shape)) continue; // absolute shape — no blending
        const w = clamp01(emWeight * emotion.mixFactorSpeaking);
        this.currentWeights.set(shape, w);
        this.driver.applyWeight(shape, w);
      }
    }

    // End of turn: audio has finished -> frames consumed -> RELAXING from the last pose.
    this.endTurnIfDrained(nowSec);
  }

  /** Frames track end-of-turn: once the last sound has been heard, commit a pending mode or relax. */
  private endTurnIfDrained(nowSec: number): void {
    if (this.engine.hasPendingAudio(nowSec)) return;
    if (this.commitPendingMode()) return;
    this.state = 'RELAXING';
    this.relaxStartedAt = this.nowMs();
  }

  /**
   * Main facial update loop, called from the Three.js renderer animation loop (dt in seconds).
   *
   * Write order per frame (the layer-composition contract, later writers win):
   *   1. blink            eyeBlink*      (skipped when the frames clip carries its own eyes)
   *   2. gaze morphs      eyeLook*       (via the gaze provider; same carriesEyes gate as blink)
   *   3. scheduler        jaw/mouth/tongue/cheek/nose ONLY (speech subset — never eye/brow regions)
   *   4. emotion mix      emotion.mixFactorSpeaking on speech shapes + the non-speech emotion shapes
   *      (or, in frames mode: clip-absolute shapes first, then the same emotion mix on the rest)
   *   5. manual overrides HUD sliders / previews, only while not SPEAKING
   * Clocks: speech/frames use the audible audio clock, RELAXING and blinking the wall clock (see 16-03).
   */
  public render(dt: number): void {
    const nowSec = this.audibleClock();

    // 1. Procedural eyelid blinking — skipped when the active clip carries its own eyes
    //    (frames mode + carriesEyes, contract v2). In all other states blinking runs.
    const eyesAllowed = this.eyeWritersAllowed();
    if (this.blinkProvider && eyesAllowed) {
      const blink = this.blinkProvider();
      this.driver.applyWeight('eyeBlinkLeft', blink.left);
      this.driver.applyWeight('eyeBlinkRight', blink.right);
    }

    // 2. Procedural gaze morphs (single-writer seam): applied here, never by the scene directly.
    const gazeActive = this.gazeProvider !== null && eyesAllowed;
    if (gazeActive) {
      const gaze = this.gazeProvider!();
      if (gaze) {
        for (let i = 0; i < EYE_LOOK_SHAPES.length; i++) {
          const shape = EYE_LOOK_SHAPES[i];
          if (!shape) continue; // i < EYE_LOOK_SHAPES.length
          this.driver.applyWeight(shape, gaze[shape] * gazeConfig.morphWeight);
        }
      }
    }

    // Update the emotion-layer weights (REAL-03)
    const emotionWeights = this.emotionLayer.update(dt);

    // 3. Speech apparatus state machine
    switch (this.state) {
      case 'SPEAKING': {
        // Frames track (08-CONTEXT v2): absolute frames applied directly, without the scheduler.
        if (this.animationMode === 'frames') {
          this.updateFrames(nowSec, emotionWeights);
          break;
        }

        const updatedWeights = this.letters.update(nowSec, dt, this.engine.getEpoch());

        const activeMouthClose = updatedWeights.get('mouthClose') ?? 0;

        for (const [shape, weight] of updatedWeights.entries()) {
          // Overlay the emotion (e.g. a smile) unless the lips must seal tightly (mouthClose)
          let finalWeight: number;
          const emWeight = emotionWeights.get(shape) ?? 0;

          if (shape.startsWith('mouthSmile') && activeMouthClose > emotion.smileSuppressClose) {
            // Suppress the smile on bilabial consonants M/B/P
            finalWeight = weight;
          } else {
            // Subtle emotion influence during speech to keep the expression balanced
            finalWeight = Math.min(1.0, weight + emWeight * emotion.mixFactorSpeaking);
          }

          this.currentWeights.set(shape, finalWeight);
          this.driver.applyWeight(shape, finalWeight);
        }

        // Emotion shapes outside the speech subset (brows, eyeWide, ...): the scheduler does not
        // own them, so they get the same emotion mix as speech shapes. eyeLook* belongs to gaze.
        for (const [shape, emWeight] of emotionWeights.entries()) {
          if (isSpeechShape(shape) || shape.startsWith('eyeBlink')) continue;
          if (gazeActive && shape.startsWith('eyeLook')) continue;
          const w = clamp01(emWeight * emotion.mixFactorSpeaking);
          this.currentWeights.set(shape, w);
          this.driver.applyWeight(shape, w);
        }

        // If the viseme queue has run out and the last sound has been heard -> transition to relaxation
        if (this.letters.length === 0 && !this.engine.hasPendingAudio(nowSec)) {
          if (this.commitPendingMode()) break;
          this.state = 'RELAXING';
          this.relaxStartedAt = this.nowMs();
        }
        break;
      }

      case 'RELAXING': {
        const elapsedMs = this.nowMs() - this.relaxStartedAt;
        const progress = Math.min(1, elapsedMs / relax.durationMs);
        // Cosine ease of the return to neutral. Tuned at 60 fps, where it is applied once per frame; the
        // exponent keeps that speed at every frame rate. The end is checked on its own: Math.pow(0, 0) is 1.
        const ease = 1 - Math.sin((progress * Math.PI) / 2);
        const relaxFactor = progress >= 1 ? 0 : Math.pow(ease, dt * 60);

        let maxWeight = 0;
        const availableShapes = this.driver.listAvailableShapes();

        for (const shape of availableShapes) {
          if (shape.startsWith('eyeBlink')) continue;
          if (gazeActive && shape.startsWith('eyeLook')) continue; // gaze owns these this frame

          const current = this.currentWeights.get(shape) ?? 0;
          const emTarget = emotionWeights.get(shape) ?? 0;
          // Smooth return from the speech pose towards the base emotion
          const next = emTarget + (current - emTarget) * relaxFactor;

          // Zero-to-zero: nothing visible to write (saves driver writes x sub-meshes per frame).
          if (current < common.snapEpsilon && Math.abs(current - next) < common.snapEpsilon) continue;

          this.currentWeights.set(shape, next);
          this.driver.applyWeight(shape, next);

          if (next > maxWeight) maxWeight = next;
        }

        if (progress >= 1 || maxWeight < relax.finishEpsilon) {
          this.state = 'IDLE';
          this.letters.reset();
          // Clean up the frames track after relaxation finishes — its eyes must not
          // disable blinking in IDLE or hold on to a consumed buffer.
          this.frames.reset();
        }
        break;
      }

      case 'IDLE':
      default:
        // In IDLE we apply a subtle base emotional expression (brows, a gentle smile)
        for (const [shape, emWeight] of emotionWeights.entries()) {
          if (!shape.startsWith('eyeBlink')) {
            this.driver.applyWeight(shape, emWeight);
          }
        }
        break;
    }

    // 4. Apply manual overrides from the HUD test sliders (active only while the agent is not speaking)
    if (this.state !== 'SPEAKING') {
      const currentJaw = this.manualOverrides.get('jawOpen') ?? this.currentWeights.get('jawOpen') ?? 0;
      for (const [shape, val] of this.manualOverrides.entries()) {
        // Anatomical safeguard against the lower lip riding up onto the nose:
        this.driver.applyWeight(shape, shape === 'mouthClose' ? guardClose(val, currentJaw) : val);
      }
    }
  }

  public setManualOverride(shape: string, value: number | null): void {
    if (value === null || value === undefined) {
      this.manualOverrides.delete(shape);
      this.driver.applyWeight(shape, 0);
    } else {
      this.manualOverrides.set(shape, value);
      let safeVal = value;
      if (shape === 'mouthClose') {
        const currentJaw = this.manualOverrides.get('jawOpen') ?? this.currentWeights.get('jawOpen') ?? 0;
        safeVal = guardClose(value, currentJaw);
      }
      this.driver.applyWeight(shape, safeVal);

      // When the user moves the jawOpen slider, immediately adapt the limit for the active mouthClose
      if (shape === 'jawOpen') {
        const existingClose = this.manualOverrides.get('mouthClose');
        if (existingClose !== undefined) {
          this.driver.applyWeight('mouthClose', guardClose(existingClose, value));
        }
      }
    }
  }

  /** Forgets the manual (HUD/preview) overrides without touching the driver. */
  public clearManualOverrideMap(): void {
    this.manualOverrides.clear();
  }

  /**
   * Dev reset: forgets manual overrides AND zero-writes every non-blink shape.
   * Never call this from a speech path — it pops the face for a frame; use clearManualOverrideMap().
   */
  public resetFaceToNeutral(): void {
    for (const shape of this.driver.listAvailableShapes()) {
      if (!shape.startsWith('eyeBlink')) {
        this.driver.applyWeight(shape, 0);
      }
    }
    this.manualOverrides.clear();
  }

  public getState(): FaceState {
    return this.state;
  }

  /** Pending visemes in the scheduler (viseme track). */
  public getVisemeQueueLength(): number {
    return this.letters.length;
  }

  public getCurrentWeight(shape: string): number {
    return this.currentWeights.get(shape) ?? 0;
  }

  public getEmotionLayer(): EmotionLayer {
    return this.emotionLayer;
  }

  /** Exports the current viseme overrides (for the Editor / saving). */
  public getVisemeOverridesRecord(): VisemeOverrideMap {
    return this.letters.getOverrides();
  }
}
