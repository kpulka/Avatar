// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defined } from './helpers/defined';

// Instances the container creates, captured so the lifecycle regression can inspect them (14-03).
const created = vi.hoisted(() => ({
  buses: [] as Array<{ handlerCount(): number }>,
  renderers: [] as Array<{
    dispose: ReturnType<typeof vi.fn>;
    setPixelRatio: ReturnType<typeof vi.fn>;
    instance: { toneMappingExposure: number };
  }>,
  audioEngines: [] as Array<{ ctx: { currentTime: number; close: ReturnType<typeof vi.fn> } }>,
  /** One signal per call. Aborting it closes the connection. */
  callSignals: [] as AbortSignal[],
  mics: [] as Array<{ stop: ReturnType<typeof vi.fn> }>,
  embedBridges: [] as Array<{ notifyReady: ReturnType<typeof vi.fn>; notifyError: ReturnType<typeof vi.fn> }>,
}));

vi.mock('../src/app/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/app/events')>();
  class TrackedBus<E extends Record<string, unknown>> extends actual.TypedEventBus<E> {
    constructor() {
      super();
      created.buses.push(this);
    }
  }
  return { ...actual, TypedEventBus: TrackedBus };
});
vi.mock('../src/core/renderer', () => ({
  AppRenderer: class {
    instance = { render: vi.fn(), toneMappingExposure: 1 };
    compile = vi.fn(async () => undefined);
    maxPixelRatio = 2;
    render = vi.fn();
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    dispose = vi.fn();
    constructor() {
      created.renderers.push(this);
    }
  },
}));
vi.mock('../src/core/scene', () => ({
  AppScene: class {
    instance = { add: vi.fn() };
    avatarContainer = { add: vi.fn() };
    setAvatar = vi.fn();
    clearAvatar = vi.fn();
    setPedestal = vi.fn();
    setBackgroundColor = vi.fn();
    setGradientBackground = vi.fn();
  },
}));
vi.mock('../src/scene/lighting', async () => {
  const THREE = await import('three');
  return {
    StudioLighting: class {
      keyLight = { intensity: 2.2, color: new THREE.Color(0xfff2e0) };
      fillLight = { intensity: 0.7, color: new THREE.Color(0xdbe9ff) };
      rimLight = { intensity: 2.6, color: new THREE.Color(0xffe8d6) };
      ambientLight = { intensity: 0.15 };
      addToScene = vi.fn();
      focusOn = vi.fn();
    },
  };
});
vi.mock('../src/scene/environment', () => ({
  EnvironmentManager: class {
    setupSoftboxEnvironment = vi.fn();
    dispose = vi.fn();
  },
}));
vi.mock('../src/scene/materials', () => ({ enhanceAvatarMaterials: vi.fn() }));
vi.mock('../src/avatar/meta-person-loader', async () => {
  const THREE = await import('three');
  return {
    MetaPersonLoader: class {
      load = vi.fn(async () => {
        if ((globalThis as { __failAvatarLoad?: boolean }).__failAvatarLoad) throw new Error('avatar.glb missing');
        return {
          root: new THREE.Group(),
          faceDriver: { listAvailableShapes: () => [] },
          speechMeshes: [],
          morphTargetDictionary: {},
        };
      });
    },
  };
});
vi.mock('../src/avatar/test-avatar-generator', async () => {
  const THREE = await import('three');
  return {
    createTestAvatar: vi.fn(() => ({
      root: new THREE.Group(),
      faceDriver: { listAvailableShapes: () => [] },
      speechMeshes: [],
      morphTargetDictionary: {},
    })),
  };
});
vi.mock('../src/audio/audio-engine', () => ({
  AudioEngine: class {
    ctx = { currentTime: 0, resume: vi.fn(), close: vi.fn(async () => undefined) };
    masterGain = { gain: { setValueAtTime: vi.fn() } };
    constructor() {
      created.audioEngines.push(this);
    }
    playChunk = vi.fn(() => 0);
    hardStop = vi.fn();
    getEpoch = vi.fn(() => 0);
    getTailTime = vi.fn(() => 0);
    hasPendingAudio = vi.fn(() => false);
    getActiveNodesCount = vi.fn(() => 0);
    unlock = vi.fn(async () => undefined);
    isRunning = true;
    onStateChange = vi.fn(() => () => undefined);
    // Like the real engine: it owns the context it created and closes it on dispose.
    dispose = vi.fn(() => {
      void this.ctx.close();
    });
  },
}));
vi.mock('../src/audio/elevenlabs-backend', () => ({
  ElevenLabsBackend: class {
    connect = vi.fn((_events: unknown, signal: AbortSignal) => void created.callSignals.push(signal));
    sendMic = vi.fn();
    sendToolResult = vi.fn();
  },
}));
vi.mock('../src/audio/mic-capture', () => ({
  MicCapture: class {
    constructor() {
      created.mics.push(this);
    }
    onLost = vi.fn();
    start = vi.fn(async () => undefined);
    stop = vi.fn();
    setMuted = vi.fn();
    setDeviceId = vi.fn();
    listDevices = vi.fn(async () => []);
  },
  micErrorCode: () => 'mic-missing',
}));
vi.mock('../src/prod/embed-bridge', () => ({
  EmbedBridge: class {
    constructor() {
      created.embedBridges.push(this);
    }
    setCallbacks = vi.fn();
    notifyStateChange = vi.fn();
    notifyPhase = vi.fn();
    notifyConversation = vi.fn();
    notifyTranscript = vi.fn();
    notifyReady = vi.fn();
    notifyError = vi.fn();
    dispose = vi.fn();
  },
}));
vi.mock('../src/prod/telemetry', () => ({
  TelemetryManager: class {
    markUtteranceRequested = vi.fn();
    markFirstAudioChunk = vi.fn();
    forgetUtterance = vi.fn();
    recordAlignmentChunk = vi.fn();
    recordBargeIn = vi.fn();
    recordA2fRequest = vi.fn();
    updateFps = vi.fn();
    getReport = vi.fn(() => ({
      sessionDurationSec: 0,
      fps: 60,
      frameTimeMs: 16,
      ttfbMs: null,
      bargeInCount: 0,
      jitterEvents: 0,
    }));
    getFormattedSessionDuration = vi.fn(() => '00:00');
    getAlignmentStats = vi.fn(() => ({ elevenlabs: 0, fallback: 0 }));
  },
}));
vi.mock('../src/realism/head-micro-movements', () => ({
  HeadMicroMovements: class {
    reset = vi.fn();
    update = vi.fn();
  },
}));
vi.mock('../src/realism/gaze-saccades', () => ({
  GazeSaccades: class {
    setPointer = vi.fn();
    compute = vi.fn(() => null);
    applyToEyeObjects = vi.fn();
  },
}));

import { createApp } from '../src/app/container';
import type { AppEvents } from '../src/app/app-types';
import type { AnimationController } from '../src/features/animation-controller';
import type { TypedEventBus } from '../src/app/events';
import { createMemoryStorage } from './helpers/memory-storage';

function setupDom(): HTMLCanvasElement {
  document.body.innerHTML = '<div id="app"><div id="ui-root"></div></div>';
  return document.createElement('canvas');
}

describe('createApp (container smoke, jsdom)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 1)
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('localStorage', createMemoryStorage());
    created.buses.length = 0;
    created.renderers.length = 0;
    created.audioEngines.length = 0;
    created.callSignals.length = 0;
    created.mics.length = 0;
    created.embedBridges.length = 0;
  });

  it('assembles the app and registers 7 panels in the shell', () => {
    const app = createApp(setupDom());

    expect(app.services.conversation).toBeDefined();
    expect(app.services.animation).toBeDefined();
    expect(app.services.telemetry).toBeDefined();
    expect(app.services.scene).toBeDefined();

    expect(document.querySelector('.studio-shell')).not.toBeNull();
    expect(document.querySelectorAll('.studio-tab')).toHaveLength(5);
    expect(document.querySelectorAll('.studio-left-toggle')).toHaveLength(2);
  });

  it('offers the recorder of a call, but not in the public build and not inside a frame', () => {
    const offers = (): boolean => {
      const app = createApp(setupDom());
      app.shell.openTab('session');
      const isThere = app.services.recorder !== null;
      expect(document.querySelector('.panel-session')?.textContent.includes('Save recording')).toBe(isThere);
      app.dispose();
      return isThere;
    };
    expect(offers()).toBe(true);
    vi.stubEnv('VITE_PUBLIC_DEMO', '1');
    expect(offers()).toBe(false);
    vi.unstubAllEnvs();
    const self = vi.spyOn(window, 'self', 'get').mockReturnValue({} as typeof window);
    expect(offers()).toBe(false);
    self.mockRestore();
  });

  it('in a frame an agent of the settings or of the build does not count, only the one in the address', () => {
    const self = vi.spyOn(window, 'self', 'get').mockReturnValue({} as typeof window);
    const app = createApp(setupDom());
    app.store.setStudio('agentId', 'agent_test');
    expect([app.services.isFramed, app.services.conversation.hasAgent()]).toEqual([true, false]);
    window.history.replaceState(null, '', '?agent_id=agent_of_the_customer');
    expect(app.services.conversation.hasAgent()).toBe(true);
    window.history.replaceState(null, '', '/');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', ctrlKey: true, shiftKey: true }));
    expect(app.shell.isOpen()).toBe(false);
    app.dispose();
    self.mockRestore();
  });

  it('the user layer has no comparison panel and asks no server at start', async () => {
    const request = vi.fn((_address: string) => Promise.reject(new TypeError('network')));
    vi.stubGlobal('fetch', request);
    const app = createApp(setupDom());
    app.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector('.user-layer .panel-compare, .user-layer .user-algo')).toBeNull();
    expect(request.mock.calls.filter(([address]) => address.endsWith('/status'))).toEqual([]);
    app.dispose();
    vi.unstubAllGlobals();
  });

  it('start() does not throw; avatar loading ends with data in the Scene panel', async () => {
    const app = createApp(setupDom());
    expect(() => app.start()).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Mount the Scene panel manually (lazy tab) and check the model info.
    app.shell.openTab('scene');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector('.panel-scene')?.textContent).toContain('MetaPerson Rigged Avatar');
  });

  describe('the frame loop', () => {
    /** Starts the application; `frame(ms)` draws the next frame that much later. */
    function startLoop() {
      const app = createApp(setupDom());
      app.start();
      let now = performance.now();
      const frame = (ms: number): void => {
        now += ms;
        defined(vi.mocked(requestAnimationFrame).mock.lastCall, 'the next frame')[0](now);
      };
      return { app, frame, renderer: defined(created.renderers[0]), audio: defined(created.audioEngines[0]) };
    }

    it('moves the caption on with the sound', () => {
      const { app, frame, audio } = startLoop();
      const bus = created.buses[0] as unknown as TypedEventBus<AppEvents>;
      const spoken: Array<number | undefined> = [];
      bus.on('caption:line', (line) => spoken.push(line?.spokenChars));
      const chars = [...'one two'];
      bus.emit('audio:chunk', {
        bytes: new Uint8Array(2 * 16000),
        sampleRate: 16000,
        startTime: 0,
        owner: 'live',
        epoch: 0,
        alignment: {
          source: 'elevenlabs',
          chars,
          char_start_times_ms: chars.map((_, i) => i * 100),
          char_durations_ms: chars.map(() => 100),
        },
      });
      expect(spoken).toEqual([3]);
      audio.ctx.currentTime = 0.65;
      frame(16);
      expect(spoken).toEqual([3, 7]);
      app.dispose();
    });

    it('carries a change of the scene to its end', () => {
      const { app, frame, renderer } = startLoop();
      app.store.chooseScene('cinema');
      expect(renderer.instance.toneMappingExposure).toBe(1);
      for (let i = 0; i < 20; i++) frame(50);
      expect(renderer.instance.toneMappingExposure).toBe(0.95);
      app.dispose();
    });

    it('lowers the resolution when the frames stay slow', () => {
      const { app, frame, renderer } = startLoop();
      for (let i = 0; i < 40; i++) frame(100);
      expect(renderer.setPixelRatio.mock.calls).toEqual([[1.75]]);
      app.dispose();
    });
  });

  it('store drives the theme (subscription in the container)', () => {
    const app = createApp(setupDom());
    app.store.setUser('theme', 'light');
    expect(document.body.classList.contains('theme-light')).toBe(true);
    app.store.setUser('theme', 'dark');
    expect(document.body.classList.contains('theme-light')).toBe(false);
  });

  it('a stored light theme starts with the light scene, but a scene chosen by hand stays', () => {
    const sceneAtStart = (user: Record<string, unknown>): string | null => {
      localStorage.setItem('avatar_settings_v1', JSON.stringify({ schemaVersion: 1, user }));
      const app = createApp(setupDom());
      app.start();
      app.dispose();
      return document.body.getAttribute('data-scene');
    };
    expect(sceneAtStart({ theme: 'light' })).toBe('light');
    expect(sceneAtStart({ theme: 'light', scenePreset: 'cinema', scenePresetManual: true })).toBe('cinema');
    expect(sceneAtStart({ theme: 'dark' })).toBe('studio-dark');
  });

  it('a locked background stays: the theme no longer changes it, also after a reload (B-08, R15)', () => {
    const scene = (): string | null => document.body.getAttribute('data-scene');
    const app = createApp(setupDom());
    app.start();
    app.store.setUser('theme', 'light');
    expect(scene()).toBe('light');
    app.store.setLock('scenePreset', true);
    app.store.setUser('theme', 'dark');
    expect(scene()).toBe('light');
    app.dispose();

    document.body.removeAttribute('data-scene');
    const later = createApp(setupDom());
    later.start();
    expect([scene(), later.store.getEffective('theme')]).toEqual(['light', 'dark']);
    later.store.setUser('theme', 'light');
    later.store.setUser('theme', 'dark');
    expect(scene()).toBe('light');
    later.dispose();
  });

  it('a chosen scene stays when the theme changes, until the theme is followed again', () => {
    const scene = (): string | null => document.body.getAttribute('data-scene');
    const app = createApp(setupDom());
    app.start();
    app.store.chooseScene('cinema');
    app.store.setUser('theme', 'light');
    expect(scene()).toBe('cinema');
    app.store.chooseScene(null);
    expect(scene()).toBe('light');
    app.store.setUser('theme', 'dark');
    expect(scene()).toBe('studio-dark');
    app.dispose();
  });

  it('the face gets the mouth shapes of the settings, not those of an old key', () => {
    localStorage.setItem('avatar_viseme_overrides_v1', '{"M":{"jawOpen":0.9}}');
    const user = { volume: 0.5 };
    localStorage.setItem(
      'avatar_settings_v1',
      JSON.stringify({ schemaVersion: 1, user, studio: { visemeOverrides: { AA: { jawOpen: 0.3 } } } })
    );
    const app = createApp(setupDom());
    app.services.scene.loadDemo();
    const animation = app.services.animation as AnimationController;
    expect(animation.getFaceController()?.getVisemeOverridesRecord()).toEqual({ AA: { jawOpen: 0.3 } });
    app.services.animation.applyVisemeOverrides({ AA: { jawOpen: 0.4 } });
    app.services.scene.loadDemo();
    expect(animation.getFaceController()?.getVisemeOverridesRecord()).toEqual({ AA: { jawOpen: 0.4 } });
    expect(localStorage.getItem('avatar_viseme_overrides_v1')).toBe('{"M":{"jawOpen":0.9}}');
    app.dispose();
  });

  it('a locked animation source, engine or calibration does not change the face either', () => {
    const app = createApp(setupDom());
    const { animation } = app.services;
    app.store.setLock('animationSource', true);
    app.store.setLock('calibration', true);
    animation.setSource('frames');
    animation.setCalibration({ jawScale: 0.5 });
    expect([animation.getSource(), animation.updateCalibrationSliders().jawScale]).toEqual(['viseme', 1]);
    app.dispose();
  });

  it('the conversation tells which agent counts and where it comes from', () => {
    const app = createApp(setupDom());
    const { conversation } = app.services;
    expect(conversation.getAgent().source).toBe('default');
    app.store.setStudio('agentId', 'agent_saved');
    expect(conversation.getAgent()).toEqual({ id: 'agent_saved', source: 'settings' });
    window.history.replaceState(null, '', '?agent_id=agent_of_the_address');
    expect(conversation.getAgent()).toEqual({ id: 'agent_of_the_address', source: 'url' });
    window.history.replaceState(null, '', '/');
    app.dispose();
  });

  it('Esc with an open dialog does not toggle presentation mode (15-04, A10); h works', () => {
    const app = createApp(setupDom());
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.body.classList.contains('presentation-mode')).toBe(false);

    dialog.remove();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.body.classList.contains('presentation-mode')).toBe(false); // Esc only leaves the mode
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));
    expect(document.body.classList.contains('presentation-mode')).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.body.classList.contains('presentation-mode')).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'H' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'H' }));
    expect(document.body.classList.contains('presentation-mode')).toBe(false);
    app.dispose();
  });

  it('dispose() leaves no presentation mode, no user layer and no class of the avatar on the page', () => {
    const canvas = setupDom();
    const app = createApp(canvas);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));
    document.body.classList.add('avatar-missing', 'avatar-ready');
    app.dispose();
    expect(document.querySelector('.btn-exit-presentation, .user-layer')).toBeNull();
    for (const name of ['presentation-mode', 'avatar-missing', 'avatar-ready']) {
      expect(document.body.classList.contains(name), name).toBe(false);
    }
  });

  describe('focus in presentation mode', () => {
    const press = (key: string): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    const find = (selector: string): HTMLElement => defined(document.querySelector<HTMLElement>(selector) ?? undefined, selector);

    beforeEach(() => {
      // jsdom has no layout. As in the style sheet: the mode hides the dock and the gear, not the banner.
      HTMLElement.prototype.checkVisibility = function (this: HTMLElement): boolean {
        return !(document.body.classList.contains('presentation-mode') && this.closest('.user-dock, .user-settings-btn'));
      };
    });
    afterEach(() => {
      delete (HTMLElement.prototype as Partial<HTMLElement>).checkVisibility;
    });

    it('goes to "Show controls" and comes back', () => {
      const app = createApp(setupDom());
      find('.user-settings-btn').focus();
      press('h');
      expect(document.activeElement).toBe(find('.btn-exit-presentation'));
      find('.btn-exit-presentation').click();
      expect(document.activeElement).toBe(find('.user-settings-btn'));
      app.dispose();
    });

    it('goes to the dock when its control is hidden by then', async () => {
      const app = createApp(setupDom());
      app.start();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const bus = created.buses[0] as unknown as { emit(type: string, payload: unknown): void };
      bus.emit('voice:session', { phase: 'live', turn: 'user', muted: false });
      find('.btn-mute').focus();
      press('h');
      bus.emit('voice:session', { phase: 'off', turn: 'user', muted: false });
      press('Escape');
      expect(document.activeElement).toBe(find('.user-dock'));
      app.dispose();
    });

    it('stays where it is on a control that the mode does not hide, and nowhere when there was none', () => {
      const app = createApp(setupDom());
      press('h');
      expect(document.activeElement).toBe(document.body);
      press('h');
      expect(document.activeElement).toBe(document.body);
      (created.buses[0] as unknown as { emit(type: string, payload: unknown): void }).emit('voice:error', 'unreachable');
      find('.conn-error button').focus();
      press('h');
      expect(document.activeElement).toBe(find('.conn-error button'));
      press('Escape');
      expect(document.activeElement).toBe(find('.conn-error button'));
      app.dispose();
    });
  });

  it('the page is honest while it loads, fails, and loads again: no button works before the avatar is there (22-03)', async () => {
    const flags = globalThis as { __failAvatarLoad?: boolean };
    flags.__failAvatarLoad = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const canvas = setupDom();
      const app = createApp(canvas);
      app.store.setStudio('agentId', 'agent_test');
      const bus = created.buses[0] as unknown as { emit(type: string, payload: unknown): void };
      const loader = document.querySelector('.loader-overlay') as HTMLElement;
      const isDisabled = (): boolean[] =>
        ['.btn-demo', '.btn-call'].map((name) => (document.querySelector(name) as HTMLButtonElement).disabled);
      const isReady = (): boolean => document.body.classList.contains('avatar-ready');
      expect([canvas.getAttribute('role'), canvas.getAttribute('aria-label')]).toEqual(['img', 'Animated 3D avatar']);

      app.start();
      bus.emit('demo:state', 'off'); // the clip is known before the avatar
      bus.emit('avatar:progress', { fraction: 0.5 });
      expect(loader.textContent).toContain('Loading the avatar… 50%');
      bus.emit('avatar:progress', { fraction: 1 });
      expect(loader.querySelector('.loader-text')?.textContent).toBe('Almost ready…');
      expect([isDisabled(), isReady()]).toEqual([[true, true], false]);

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(document.body.classList.contains('avatar-missing')).toBe(true);
      expect([isDisabled(), isReady()]).toEqual([[true, true], false]);

      delete flags.__failAvatarLoad;
      (loader.querySelector('.loader-retry') as HTMLButtonElement).click();
      expect([isDisabled(), isReady()]).toEqual([[true, true], false]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect([isDisabled(), isReady()]).toEqual([[false, false], true]);
      expect(document.body.classList.contains('avatar-missing')).toBe(false);
      const hero = document.querySelector('.user-hero') as HTMLElement;
      expect(hero.classList.contains('sr-only')).toBe(false);
      expect(hero.querySelector('h1')?.textContent).toBeTruthy();
      app.dispose();
      expect(isReady()).toBe(false);
    } finally {
      delete flags.__failAvatarLoad;
    }
  });

  it('missing avatar: the loader says so, the dock is gone and "Try again" loads the real avatar, no dead end (15-05, S1)', async () => {
    (globalThis as { __failAvatarLoad?: boolean }).__failAvatarLoad = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const app = createApp(setupDom());
      const bus = created.buses[0] as unknown as { emit(type: string, payload: unknown): void };
      const embed = defined(created.embedBridges[0], 'the embed bridge');
      app.start();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const loader = document.querySelector('.loader-overlay') as HTMLElement;
      expect(loader.classList.contains('hidden')).toBe(false);
      expect(loader.classList.contains('loader-error')).toBe(true);
      expect(document.body.classList.contains('avatar-missing')).toBe(true);
      expect(app.services.scene.getAvatarInfo()).toBeNull();
      // An embedding page reads the same sentence as the visitor.
      const message = loader.querySelector('.loader-text')?.textContent;
      expect(message).toBe('The 3D avatar could not be loaded.');
      expect(embed.notifyError.mock.calls).toEqual([['avatar-missing', message, message]]);
      expect(embed.notifyReady).not.toHaveBeenCalled();

      const retry = loader.querySelector('button.loader-retry') as HTMLButtonElement;
      expect(retry.classList.contains('hidden')).toBe(false);
      expect(retry.textContent).toBe('Try again');
      delete (globalThis as { __failAvatarLoad?: boolean }).__failAvatarLoad;
      retry.click();
      bus.emit('avatar:progress', { fraction: 0.4 });
      expect(loader.textContent).toContain('40%'); // the second try counts from the start again
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(app.services.scene.getAvatarInfo()?.name).toContain('MetaPerson Rigged Avatar');
      expect(loader.classList.contains('hidden')).toBe(true);
      expect(loader.classList.contains('loader-error')).toBe(false);
      expect(document.body.classList.contains('avatar-missing')).toBe(false);
      expect(embed.notifyReady).toHaveBeenCalledTimes(1);
      app.dispose();
    } finally {
      delete (globalThis as { __failAvatarLoad?: boolean }).__failAvatarLoad;
    }
  });

  it('a broken file does not take "Try again" away while the avatar is missing', async () => {
    const flags = globalThis as { __failAvatarLoad?: boolean };
    flags.__failAvatarLoad = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const app = createApp(setupDom());
      app.start();
      await new Promise((resolve) => setTimeout(resolve, 0));
      app.shell.openTab('scene');
      const input = defined(document.querySelector<HTMLInputElement>('.panel-scene input[type="file"]') ?? undefined);
      Object.defineProperty(input, 'files', { configurable: true, value: [new File([], 'broken.glb')] });
      input.dispatchEvent(new Event('change'));
      await new Promise((resolve) => setTimeout(resolve, 0));

      const loader = document.querySelector('.loader-overlay') as HTMLElement;
      expect(loader.classList.contains('hidden')).toBe(false);
      expect(loader.classList.contains('loader-error')).toBe(true);
      expect(loader.querySelector('button.loader-retry')?.classList.contains('hidden')).toBe(false);
      app.dispose();
    } finally {
      delete flags.__failAvatarLoad;
    }
  });

  it('an embedding page hears "ready" when the avatar is there, and only once', async () => {
    const app = createApp(setupDom());
    const embed = defined(created.embedBridges[0], 'the embed bridge');
    app.start();
    expect(embed.notifyReady).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(embed.notifyReady).toHaveBeenCalledTimes(1);
    app.services.scene.loadDemo();
    expect(embed.notifyReady).toHaveBeenCalledTimes(1);
    expect(embed.notifyError).not.toHaveBeenCalled();
    app.dispose();
  });

  it('Ctrl+Shift+D toggles the mode and opens/closes the studio shell (15-06)', () => {
    const app = createApp(setupDom());
    const shellEl = document.querySelector('.studio-shell') as HTMLElement;
    expect(shellEl.classList.contains('hidden')).toBe(true);
    const press = (): void => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', ctrlKey: true, shiftKey: true }));
    };
    press();
    expect(document.body.getAttribute('data-mode')).toBe('studio');
    expect(shellEl.classList.contains('hidden')).toBe(false);
    expect(app.shell.isOpen()).toBe(true);
    press();
    expect(document.body.getAttribute('data-mode')).toBe('user');
    expect(app.shell.isOpen()).toBe(false);
    app.dispose();
  });

  it('dispose() leaves zero bus handlers and releases session, renderer and audio context exactly once (14-03)', async () => {
    const app = createApp(setupDom());
    app.start();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const bus = defined(created.buses[0], 'the container bus');
    const renderer = defined(created.renderers[0], 'the renderer');
    const audio = defined(created.audioEngines[0], 'the audio engine');
    const mic = defined(created.mics[0], 'the microphone');
    await app.services.conversation.start();
    const call = defined(created.callSignals[0], 'the call');
    expect(call.aborted).toBe(false);

    // Precondition: the app really subscribed (the assertion below cannot pass on an empty bus).
    expect(bus.handlerCount()).toBeGreaterThan(0);

    app.dispose();
    expect(bus.handlerCount()).toBe(0);
    expect(call.aborted).toBe(true);
    expect(mic.stop).toHaveBeenCalledTimes(1);
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(audio.ctx.close).toHaveBeenCalledTimes(1);

    // Idempotent: a second dispose neither throws nor releases anything again.
    expect(() => app.dispose()).not.toThrow();
    expect(bus.handlerCount()).toBe(0);
    expect(mic.stop).toHaveBeenCalledTimes(1);
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(audio.ctx.close).toHaveBeenCalledTimes(1);
  });

  it('dispose() takes every listener off the window, the document and the canvas (F11)', async () => {
    const canvas = setupDom();
    document.body.append(canvas); // the orbit controls listen on the document of the canvas
    const targets = [window, document, canvas];
    const spies = targets.map((target) => ({
      added: vi.spyOn(target, 'addEventListener'),
      removed: vi.spyOn(target, 'removeEventListener'),
    }));
    /** Listeners that are there now. As in the browser, one is known by its type, its function and its phase. */
    const count = (): number[] =>
      spies.map(({ added, removed }) => {
        type Call = { args: unknown[]; order: number; isAdded: boolean };
        const read = (spy: { mock: { calls: unknown[][]; invocationCallOrder: number[] } }, isAdded: boolean): Call[] =>
          spy.mock.calls.map((args, i) => ({ args, order: defined(spy.mock.invocationCallOrder[i]), isAdded }));
        const present: unknown[][] = [];
        for (const { args, isAdded } of [...read(added, true), ...read(removed, false)].sort((a, b) => a.order - b.order)) {
          const [type, handler, options] = args;
          const isCapture =
            typeof options === 'object' && options !== null ? Boolean((options as AddEventListenerOptions).capture) : options === true;
          const at = present.findIndex((known) => known[0] === type && known[1] === handler && known[2] === isCapture);
          if (isAdded && at < 0) present.push([type, handler, isCapture]);
          if (!isAdded && at >= 0) present.splice(at, 1);
        }
        return present.length;
      });
    try {
      const app = createApp(canvas);
      app.start();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await app.services.conversation.start();
      const [onWindow, , onCanvas] = count();
      expect(onWindow).toBeGreaterThan(0);
      expect(onCanvas).toBe(0); // the camera is locked, so its controls listen to nothing
      expect(defined(created.buses[0]).handlerCount()).toBeGreaterThan(0);
      app.dispose();
      expect(count()).toEqual([0, 0, 0]);
      expect(defined(created.buses[0]).handlerCount()).toBe(0);
    } finally {
      for (const { added, removed } of spies) {
        added.mockRestore();
        removed.mockRestore();
      }
    }
  });

  it('dispose() ends the call, then the sound, then the engine; the controllers go before the renderer', async () => {
    const app = createApp(setupDom());
    app.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const ended: string[] = [];
    await app.services.conversation.start();
    defined(created.callSignals[0], 'the call').addEventListener('abort', () => ended.push('call'));
    const audio = defined(created.audioEngines[0]) as unknown as Record<string, ReturnType<typeof vi.fn>>;
    app.services.samples.phrase('en');
    vi.mocked(defined(audio.hardStop)).mockImplementation(() => ended.push('sound'));
    vi.mocked(defined(audio.dispose)).mockImplementation(() => ended.push('engine'));
    defined(created.renderers[0]).dispose.mockImplementation(() => ended.push('renderer'));
    for (const name of ['animation', 'scene', 'compare', 'telemetry'] as const) {
      vi.spyOn(app.services[name] as unknown as { dispose(): void }, 'dispose').mockImplementation(() => void ended.push(name));
    }
    app.dispose();
    const at = (name: string): number => {
      expect(ended.filter((entry) => entry === name)).toHaveLength(1);
      return ended.indexOf(name);
    };
    expect(at('call')).toBeLessThan(at('sound'));
    expect(at('sound')).toBeLessThan(at('engine'));
    for (const name of ['animation', 'scene', 'compare', 'telemetry']) expect(at(name)).toBeLessThan(at('renderer'));
  });

  it('without an avatar on the stage no call begins', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = createApp(setupDom()); // start() was not called, so nothing has been loaded
    await app.services.conversation.start();
    expect(created.callSignals).toHaveLength(0);
    app.dispose();
    warn.mockRestore();
  });

  it('a sample phrase plays without a call, and dispose() stops it before the engine is gone', () => {
    const app = createApp(setupDom());
    const audio = defined(created.audioEngines[0], 'the audio engine') as unknown as Record<string, ReturnType<typeof vi.fn>>;
    const order = (name: string): number => defined(audio[name]?.mock.invocationCallOrder[0], name);
    app.services.samples.phrase('en');
    expect(audio.playChunk).toHaveBeenCalledTimes(1);
    expect(order('unlock')).toBeLessThan(order('playChunk'));
    expect(audio.hardStop).not.toHaveBeenCalled();
    app.dispose();
    expect(audio.hardStop).toHaveBeenCalledTimes(1);
    expect(order('hardStop')).toBeLessThan(order('dispose'));
  });

  it('A-4: another avatar ends the speech of the one on the stage', () => {
    const app = createApp(setupDom());
    const { hardStop } = defined(created.audioEngines[0], 'the audio engine') as unknown as Record<string, ReturnType<typeof vi.fn>>;
    app.services.scene.loadDemo();
    app.services.scene.loadDemo();
    expect(hardStop).not.toHaveBeenCalled(); // nothing was heard
    app.services.samples.phrase('en');
    app.services.scene.loadDemo();
    expect(hardStop).toHaveBeenCalledTimes(1);
    app.dispose();
    expect(hardStop).toHaveBeenCalledTimes(1);
  });

  it('a subscription added without an Unsub would be caught: handlerCount sees it after dispose', () => {
    const app = createApp(setupDom());
    const bus = defined(created.buses[0], 'the container bus') as unknown as {
      on(type: string, handler: () => void): () => void;
      handlerCount(): number;
    };
    bus.on('toast', () => undefined); // the bug this regression guards against: no Unsub collected
    app.dispose();
    expect(bus.handlerCount()).toBe(1);
  });

  it('an avatar that arrives after dispose() is thrown away', async () => {
    const app = createApp(setupDom());
    app.start();
    app.dispose();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(app.services.scene.getAvatarInfo()).toBeNull();
  });

  it('dispose() removes the vignette overlay it created', () => {
    const app = createApp(setupDom());
    expect(document.querySelectorAll('.vignette-overlay')).toHaveLength(1);
    app.dispose();
    expect(document.querySelector('.vignette-overlay')).toBeNull();
  });

  it('dispose() removes the shell and does not throw', () => {
    const app = createApp(setupDom());
    app.start();
    expect(() => app.dispose()).not.toThrow();
    expect(document.querySelector('.studio-shell')).toBeNull();
  });
});
