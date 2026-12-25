/**
 * AnimationController (Phase 11, 11-02) — extracted from `main.ts`.
 *
 * Responsible for: the FaceController lifecycle (the sole owner of the morphs), the choice of the
 * animation source, calibration, viseme overrides, phoneme tests and face rendering. Sound and its mouth
 * data reach the face through `SpeechOutput`.
 */
import { AudioEngine } from '../audio/audio-engine';
import { FaceController } from '../lipsync/face-controller';
import { CalibrationPresetName, CalibrationProfile, CALIBRATION_PRESETS, DEFAULT_CALIBRATION_PROFILE } from '../lipsync/calibration';
import { VisemeOverrideMap } from '../lipsync/viseme-overrides';
import type { LipSyncEngine } from '../lipsync/lipsync-engine';
import { TypedEventBus, Unsub } from '../app/events';
import { AnimationService, AppEvents } from '../app/app-types';
import { t } from '../app/copy';
import { AnimationMode, FaceDriver, GazeProvider } from '../types/avatar';
import type { EmotionType } from '../realism/emotion-layer';
import { SettingsStore } from '../app/store/settings-store';

export interface AnimationControllerDeps {
  audioEngine: AudioEngine;
  events: TypedEventBus<AppEvents>;
  store: SettingsStore;
}

function normalizeMode(value: unknown): AnimationMode {
  return value === 'frames' ? 'frames' : 'viseme';
}

export class AnimationController implements AnimationService {
  private readonly audioEngine: AudioEngine;
  private readonly events: TypedEventBus<AppEvents>;
  private readonly store: SettingsStore;

  private faceController: FaceController | null = null;
  private gazeProvider: GazeProvider | null = null;
  private animMode: AnimationMode;
  /** The agent has chosen the expression, so the words of its answer do not change it. */
  private emotionFromAgent = false;
  private calibration: CalibrationProfile;
  private readonly subscriptions: Unsub[] = [];

  constructor(deps: AnimationControllerDeps) {
    this.audioEngine = deps.audioEngine;
    this.events = deps.events;
    this.store = deps.store;
    this.animMode = normalizeMode(this.store.getEffective<string>('animationSource'));
    this.calibration = { ...this.store.getEffective<CalibrationProfile>('calibration') };

    this.subscriptions.push(
      this.events.on('avatar:loaded', (payload) => this.attachFaceController(payload.faceDriver)),
      this.events.on('transcript:agent', (text) => {
        if (!this.emotionFromAgent) this.faceController?.analyzeAndApplyEmotion(text);
      }),
      this.events.on('transcript:user', () => {
        this.emotionFromAgent = false;
      }),
      this.events.on('voice:session', ({ phase }) => {
        if (phase === 'off') this.emotionFromAgent = false;
      })
    );
  }

  private attachFaceController(driver: FaceDriver): void {
    const fc = new FaceController(driver, this.audioEngine);
    fc.setCalibrationProfile(this.calibration);
    fc.setLipSyncEngine(this.store.getEffective<LipSyncEngine>('lipSyncEngine'));
    fc.setAnimationMode(this.animMode);
    fc.setGazeProvider(this.gazeProvider);
    this.faceController = fc;
  }

  /** Procedural gaze source (eyeLook* weights); survives avatar reloads. */
  public setGazeProvider(provider: GazeProvider | null): void {
    this.gazeProvider = provider;
    this.faceController?.setGazeProvider(provider);
  }

  public update(dt: number): void {
    this.faceController?.render(dt);
  }

  public getFaceController(): FaceController | null {
    return this.faceController;
  }

  public getSource(): AnimationMode {
    return this.animMode;
  }

  public setSource(mode: AnimationMode): void {
    this.animMode = mode;
    this.store.setUser('animationSource', mode);
    this.events.emit('animation:source', mode);
    if (this.faceController) {
      this.faceController.setAnimationMode(mode, {
        deferToTurnEnd: this.faceController.getState() === 'SPEAKING',
      });
    }
    this.events.emit('toast', {
      message: t('toast.animationSource', {
        source: mode === 'frames' ? t('animation.sourceFrames') : t('animation.sourceViseme'),
      }),
      type: 'success',
    });
  }

  public testPhoneme(phoneme: string): void {
    this.faceController?.testPhoneme(phoneme as 'A' | 'E' | 'O' | 'U' | 'M' | 'SZ' | 'F' | 'neutral');
  }

  public setManualOverride(shape: string, value: number): void {
    this.faceController?.setManualOverride(shape, value);
  }

  public resetMorphs(): void {
    this.faceController?.resetFaceToNeutral();
  }

  public setCalibration(delta: Partial<CalibrationProfile>): void {
    this.calibration = { ...this.calibration, ...delta };
    this.store.setStudio('calibration', this.calibration);
    this.faceController?.setCalibrationProfile(this.calibration);
  }

  public applyPreset(preset: CalibrationPresetName): void {
    this.calibration = { ...CALIBRATION_PRESETS[preset] };
    this.store.setStudio('calibration', this.calibration);
    this.faceController?.setCalibrationProfile(this.calibration);
  }

  public updateCalibrationSliders(): CalibrationProfile {
    return { ...this.calibration };
  }

  public saveCalibration(): void {
    this.store.setStudio('calibration', this.calibration);
  }

  public resetCalibration(): CalibrationProfile {
    this.calibration = { ...DEFAULT_CALIBRATION_PROFILE };
    this.store.setStudio('calibration', this.calibration);
    this.faceController?.setCalibrationProfile(this.calibration);
    return { ...this.calibration };
  }

  public setLipSyncEngine(engine: LipSyncEngine): void {
    this.store.setStudio('lipSyncEngine', engine);
    this.faceController?.setLipSyncEngine(engine);
  }

  public previewViseme(key: string | null): void {
    this.faceController?.previewViseme(key);
  }

  public applyVisemeOverrides(record: VisemeOverrideMap): void {
    this.store.setStudio('visemeOverrides', record);
    this.faceController?.applyVisemeOverridesRecord(record);
  }

  /** The expression that the agent asks for. It stays until the visitor has spoken again or the call is over. */
  public setEmotion(emotion: EmotionType): void {
    this.emotionFromAgent = true;
    this.faceController?.setEmotion(emotion);
  }

  public analyzeAndApplyEmotion(text: string): void {
    this.faceController?.analyzeAndApplyEmotion(text);
  }

  public dispose(): void {
    for (const unsub of this.subscriptions.splice(0)) {
      unsub();
    }
    this.faceController = null;
  }
}
