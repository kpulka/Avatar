/**
 * Shared jsdom fixtures for UI tests (Phase 15): a fake PanelContext with spy-able services.
 */
import { vi } from 'vitest';
import { TypedEventBus } from '../../src/app/events';
import { AppEvents, AppServices, type AvatarLoadedEvent } from '../../src/app/app-types';
import type { SessionState } from '../../src/types/voice';
import type { LockableKey } from '../../src/app/store/settings-schema';
import type { AgentIdSource } from '../../src/audio/agent-config';
import { SettingsStore } from '../../src/app/store/settings-store';
import { PanelContext, PanelUi } from '../../src/ui/studio/panel-registry';
import { DEFAULT_CALIBRATION_PROFILE } from '../../src/lipsync/calibration';
import { createMemoryStorage } from './memory-storage';

export interface UiFixture {
  ctx: PanelContext;
  events: TypedEventBus<AppEvents>;
  store: SettingsStore;
  host: HTMLElement;
  /** Content passed to the last `ui.modal.open` call. */
  modalCalls: Array<{ title: string; content: HTMLElement }>;
  spies: {
    toast: ReturnType<typeof vi.fn>;
    loaderShow: ReturnType<typeof vi.fn>;
    loaderHide: ReturnType<typeof vi.fn>;
    modalClose: ReturnType<typeof vi.fn>;
    compareRun: ReturnType<typeof vi.fn>;
    compareCancel: ReturnType<typeof vi.fn>;
    conversationStart: ReturnType<typeof vi.fn>;
    conversationStop: ReturnType<typeof vi.fn>;
    conversationSkip: ReturnType<typeof vi.fn>;
    conversationToggleMute: ReturnType<typeof vi.fn>;
    playDemo: ReturnType<typeof vi.fn>;
    stopDemo: ReturnType<typeof vi.fn>;
    loadDemo: ReturnType<typeof vi.fn>;
    uiModeSet: ReturnType<typeof vi.fn>;
  };
}

/** A state of the conversation; what is not named is as in a running call. */
export const session = (state: Partial<SessionState> = {}): SessionState => ({ phase: 'live', turn: 'user', muted: false, ...state });

/** What the scene reports when the avatar stands there; the user layer reads nothing of it. */
export const avatarLoaded = (): AvatarLoadedEvent => ({
  root: {} as AvatarLoadedEvent['root'],
  faceDriver: {} as AvatarLoadedEvent['faceDriver'],
  speechMeshes: 4,
  shapesCount: 51,
  name: 'Test avatar',
});

export interface FixtureOptions {
  canCompare?: boolean;
  compareState?: string;
  source?: 'viseme' | 'frames';
  uiMode?: 'user' | 'studio';
  locks?: LockableKey[];
  /** The page stands in a frame, without ?studio=1. */
  framed?: boolean;
  /** An agent id is known. Default: yes. */
  hasAgent?: boolean;
  /** The agent that counts, when it is not the one of the settings. */
  agent?: { id: string; source: AgentIdSource };
  savedAgent?: string;
}

export function createUiFixture(options: FixtureOptions = {}): UiFixture {
  document.body.replaceChildren();
  const host = document.createElement('div');
  document.body.append(host);

  const events = new TypedEventBus<AppEvents>();
  const store = new SettingsStore(createMemoryStorage());
  if (options.savedAgent) store.setStudio('agentId', options.savedAgent);
  for (const key of options.locks ?? []) store.setLock(key, true);

  const spies = {
    toast: vi.fn(),
    loaderShow: vi.fn(),
    loaderHide: vi.fn(),
    modalClose: vi.fn(),
    compareRun: vi.fn(async () => true),
    compareCancel: vi.fn(),
    conversationStart: vi.fn(async () => undefined),
    conversationStop: vi.fn(async () => undefined),
    conversationSkip: vi.fn(),
    conversationToggleMute: vi.fn(),
    playDemo: vi.fn(async () => undefined),
    stopDemo: vi.fn(),
    loadDemo: vi.fn(),
    uiModeSet: vi.fn(),
  };
  const modalCalls: UiFixture['modalCalls'] = [];

  let mode: 'user' | 'studio' = options.uiMode ?? 'user';
  const modeListeners = new Set<(mode: 'user' | 'studio') => void>();
  const services = {
    conversation: {
      start: spies.conversationStart,
      stop: spies.conversationStop,
      toggleMute: spies.conversationToggleMute,
      hasAgent: () => options.hasAgent ?? true,
      getAgent: () => options.agent ?? { id: store.getEffective('agentId'), source: 'settings' },
      playDemo: spies.playDemo,
      stopDemo: spies.stopDemo,
      skip: spies.conversationSkip,
      setInputDevice: vi.fn(),
      listInputDevices: vi.fn(async () => [{ id: 'mic-1', label: 'Mic 1' }]),
    },
    animation: {
      getSource: () => options.source ?? 'viseme',
      setSource: vi.fn(),
      updateCalibrationSliders: () => DEFAULT_CALIBRATION_PROFILE,
      resetCalibration: () => DEFAULT_CALIBRATION_PROFILE,
      setCalibration: vi.fn(),
      applyPreset: vi.fn(),
      saveCalibration: vi.fn(),
      setLipSyncEngine: vi.fn(),
      testPhoneme: vi.fn(),
      applyVisemeOverrides: vi.fn(),
      previewViseme: vi.fn(),
      setManualOverride: vi.fn(),
      resetMorphs: vi.fn(),
    },
    samples: {
      phrase: vi.fn(),
      a2f: vi.fn(async () => undefined),
      stress: vi.fn(async () => undefined),
    },
    animationSources: {
      list: () => [
        { id: 'viseme', label: 'LIVE visemes', short: 'LIVE', apply: vi.fn() },
        { id: 'frames', label: 'A2F frames', short: 'A2F', apply: vi.fn() },
      ],
      get: (id: string) =>
        id === 'frames'
          ? { id: 'frames', label: 'A2F frames', short: 'A2F', apply: vi.fn() }
          : { id: 'viseme', label: 'LIVE visemes', short: 'LIVE', apply: vi.fn() },
    },
    compare: {
      run: spies.compareRun,
      cancel: spies.compareCancel,
      canCompare: () => options.canCompare ?? true,
      getState: () => options.compareState ?? 'idle',
    },
    lastTurn: { hasTurn: () => true },
    scenePresets: {
      list: () => [
        { id: 'studio-dark', label: 'Studio Dark' },
        { id: 'studio-soft', label: 'Studio Soft' },
        { id: 'cinema', label: 'Cinema' },
        { id: 'light', label: 'Light' },
      ],
      getCurrentId: () => store.getEffective('scenePreset'),
    },
    scene: {
      loadDemo: spies.loadDemo,
      loadFile: vi.fn(async () => undefined),
      pointerMove: vi.fn(),
      getAvatarInfo: () => null,
    },
    telemetry: {
      sample: () => ({
        ttfbMs: null,
        bargeInCount: 0,
        session: '00:00',
        align: { elevenlabs: 0, fallback: 0 },
        fps: 60,
        frameTimeMs: 16,
      }),
    },
    isFramed: options.framed ?? false,
    uiMode: {
      canOpenStudio: () => !options.framed,
      getMode: () => mode,
      set: (next: 'user' | 'studio') => {
        mode = next;
        spies.uiModeSet(next);
        for (const listener of modeListeners) listener(next);
      },
      toggle: () => {
        mode = mode === 'user' ? 'studio' : 'user';
      },
      onChange: (listener: (mode: 'user' | 'studio') => void) => {
        modeListeners.add(listener);
        return () => void modeListeners.delete(listener);
      },
    },
  } as unknown as AppServices;

  const ui: PanelUi = {
    toast: { show: spies.toast, hide: vi.fn(), destroy: vi.fn() },
    loader: { show: spies.loaderShow, error: vi.fn(), hide: spies.loaderHide, destroy: vi.fn() },
    modal: {
      open: (title: string, content: HTMLElement) => {
        modalCalls.push({ title, content });
      },
      close: spies.modalClose,
      isOpen: () => false,
      destroy: vi.fn(),
    },
  };

  const ctx: PanelContext = { store, events, services, ui, container: host };
  return { ctx, events, store, host, modalCalls, spies };
}
