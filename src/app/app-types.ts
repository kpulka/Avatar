/**
 * Application communication contracts (Phase 11, 11-02).
 *
 * Split:
 * - `AppEvents` — STATE events on the `TypedEventBus` (controllers → UI),
 * - `AppServices` — COMMANDS (UI → controllers) via service references.
 */
import type * as THREE from 'three';
import { AnimationMode, CharAlignment, FaceDriver, FramesClip } from '../types/avatar';
import { CalibrationPresetName, CalibrationProfile } from '../lipsync/calibration';
import type { AgentIdSource } from '../audio/agent-config';
import type { RecorderState } from '../audio/session-recorder';
import { VisemeOverrideMap } from '../lipsync/viseme-overrides';
import type { LipSyncEngine } from '../lipsync/lipsync-engine';
import type { SessionState, VoiceErrorCode } from '../types/voice';
import type { AnimationSourceRegistry } from '../lipsync/animation-sources';

/** Short form of the session for pages that embed the avatar. */
export type VoiceState = 'listening' | 'speaking' | 'thinking' | 'idle';

/**
 * One answer of whoever speaks. There is one object per answer, so the same object means the same answer. Its speaker
 * creates it with the first sound and fills it in while the answer goes on.
 */
export interface Answer {
  /** The text of the service. Empty until it arrives; that can be after the sound, or never. */
  text: string;
  /** Nothing more is added to it. Its sound may still be queued. */
  isOver: boolean;
}

/** Who speaks: the agent in a call, the recorded demo, a comparison, a sample of the Studio. */
export type SpeechOwner = 'live' | 'demo' | 'compare' | 'studio';

export interface AudioChunkEvent {
  /** Raw 16-bit LE mono PCM (a view on the buffer; consumers copy if they keep it). */
  bytes: Uint8Array;
  alignment: CharAlignment;
  epoch: number;
  /** Scheduled start of playback on the AudioContext timeline (s). */
  startTime: number;
  /** Actual sampleRate of the agent output (per session; NOT hardcoded). */
  sampleRate: number;
  owner: SpeechOwner;
  /** The answer it belongs to. Without one the chunk is a whole answer whose text nobody knows. */
  answer?: Answer;
}

/** Why queued sound was cut: the visitor spoke over it, the visitor skipped it, it was stopped, somebody else speaks now. */
export type CutReason = 'user_interrupted' | 'client_interrupted' | 'stopped' | 'replaced';

export interface A2fStatsEvent {
  source: 'local' | 'cloud' | 'synthetic' | 'voice';
  predictMs?: number;
  frames?: number;
  fps?: number;
  rtf?: number;
}

export interface AvatarLoadedEvent {
  root: THREE.Object3D;
  faceDriver: FaceDriver;
  speechMeshes: number;
  shapesCount: number;
  name: string;
}

export interface CompareResultEvent {
  order: ['live', 'a2f'] | ['a2f', 'live'];
  blind: boolean;
  live: { predictMs?: number; frames?: number };
  a2f: { predictMs?: number; frames?: number; fps?: number; rtf?: number };
  partial?: boolean;
}

export interface AppEvents {
  'voice:session': Readonly<SessionState>;
  'voice:state': VoiceState;
  /** Comes after `voice:session` with `off`, in the same task. */
  'voice:error': VoiceErrorCode;
  /** Loudness of the microphone, 0 to 1, about 10 per second while the visitor can speak. One 0 when that ends. */
  'mic:level': number;
  /** The recorded demo. The first `off` says that a clip exists; without a clip the event never comes. */
  'demo:state': 'off' | 'loading' | 'playing';
  /** The demo was heard to its end, not stopped. Comes after its `off`. */
  'demo:finished': void;
  'transcript:user': string;
  'transcript:agent': string;
  'audio:chunk': AudioChunkEvent;
  /**
   * The answer as far as it has arrived, and the end of the last word that has begun. `isOpen`: more text can follow.
   * An empty text: the answer is heard, but nobody knows its words (yet). `null`: nothing is shown any more.
   */
  'caption:line': { text: string; spokenChars: number; isOpen?: boolean } | null;
  /** Queued sound was cut before it had been heard. Only `SpeechOutput` emits it, once per cut. */
  'speech:interruption': CutReason;
  /** The answer that the agent was preparing ends without sound: the server has stopped it, or it was only text. */
  'answer:unheard': void;
  'a2f:stats': A2fStatsEvent;
  'toast': { message: string; type: 'error' | 'success' };
  'avatar:loaded': AvatarLoadedEvent;
  'avatar:progress': { fraction: number | null };
  'avatar:error': { message: string };
  'animation:source': AnimationMode;
  'scene:preset': string;
  'compare:state': string;
  'compare:result': CompareResultEvent;
  /** `user_interrupted`: the visitor has spoken. `replaced`: somebody else speaks now. Otherwise it was stopped. */
  'compare:cancelled': CutReason;
}

export interface TelemetrySample {
  ttfbMs: number | null;
  bargeInCount: number;
  session: string;
  align: { elevenlabs: number; fallback: number };
  fps: number;
  frameTimeMs: number;
}

export interface ConversationService {
  /** Does nothing without an avatar on the stage. A failure comes as `voice:error`, never as a rejection. */
  start(): Promise<void>;
  stop(): Promise<void>;
  toggleMute(): void;
  /** Stops what the avatar says now and leaves the call open. */
  skip(): void;
  /** An agent id is known: from the address, the settings or the build. Without one, `start()` only reports `rejected`. */
  hasAgent(): boolean;
  /** The agent that a call would use, and what names it. The id must not reach a log. */
  getAgent(): { id: string; source: AgentIdSource };
  /** Speaks the recorded clip. Call it directly in the click. Does nothing without a clip, without an avatar and during a conversation. */
  playDemo(): Promise<void>;
  stopDemo(): void;
  setInputDevice(deviceId: string | null): void;
  listInputDevices(): Promise<Array<{ id: string; label: string }>>;
}

/** Speech without a call, for tests in the Studio. */
export interface StudioSamplesService {
  phrase(lang: 'pl' | 'en'): void;
  a2f(): Promise<void>;
  stress(): Promise<void>;
}

/** Writes down one call for tests. The file stays in the memory of the page until it is saved. */
export interface RecorderService {
  getState(): Readonly<RecorderState>;
  onChange(listener: (state: Readonly<RecorderState>) => void): () => void;
  /** On: the next call is recorded. Off: also a recording that runs stops at once. */
  setArmed(on: boolean): void;
  setLeaveOutSound(on: boolean): void;
  getFile(): File | null;
}

export interface CompareService {
  run(options?: { blind?: boolean }): Promise<boolean>;
  /** Safe at any time: it ends only a running comparison. */
  cancel(reason?: CutReason): void;
  canCompare(): boolean;
  getState(): string;
}

export interface LastTurnService {
  hasTurn(): boolean;
}

/** To change the scene, call `SettingsStore.chooseScene`: the stage follows the settings, so a lock holds. */
export interface ScenePresetService {
  list(): Array<{ id: string; label: string }>;
  getCurrentId(): string;
}

export interface AnimationService {
  setSource(mode: AnimationMode): void;
  getSource(): AnimationMode;
  testPhoneme(phoneme: string): void;
  setManualOverride(shape: string, value: number): void;
  resetMorphs(): void;
  setCalibration(delta: Partial<CalibrationProfile>): void;
  applyPreset(preset: CalibrationPresetName): void;
  updateCalibrationSliders(): CalibrationProfile;
  saveCalibration(): void;
  resetCalibration(): CalibrationProfile;
  setLipSyncEngine(engine: LipSyncEngine): void;
  previewViseme(key: string | null): void;
  applyVisemeOverrides(record: VisemeOverrideMap): void;
  analyzeAndApplyEmotion(text: string): void;
}

export interface SceneService {
  loadDemo(): void;
  loadFile(file: File): Promise<void>;
  pointerMove(normX: number, normY: number): void;
  getAvatarInfo(): { name: string; shapesCount: number; speechMeshes: number } | null;
}

/** UI mode seam (15-06): the composition root passes its `UiModeController`; UI never imports `ui-mode.ts`. */
export interface UiModeService {
  getMode(): 'user' | 'studio';
  set(mode: 'user' | 'studio'): void;
  toggle(): void;
  /** False in a frame whose address does not ask for the Studio (`?studio=1`). */
  canOpenStudio(): boolean;
  /** Reports every change, also while the settings store stays silent because `uiMode` is locked. */
  onChange(listener: (mode: 'user' | 'studio') => void): () => void;
}

export interface AppServices {
  conversation: ConversationService;
  animation: AnimationService;
  samples: StudioSamplesService;
  telemetry: { sample(): TelemetrySample };
  scene: SceneService;
  animationSources: AnimationSourceRegistry;
  compare: CompareService;
  lastTurn: LastTurnService;
  scenePresets: ScenePresetService;
  uiMode: UiModeService;
  /** The page stands in a frame of another page. Then only the address can name the agent (`audio/agent-config.ts`). */
  isFramed: boolean;
  /** Null in the public build and inside a frame: nobody records the visitors of somebody else's page. */
  recorder: RecorderService | null;
}

export type { FramesClip };
