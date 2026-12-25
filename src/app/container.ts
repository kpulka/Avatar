/**
 * Composition root (Phase 11, 11-04): scene, audio, controllers, bus, shared UI,
 * panel registry and StudioShell. `main.ts` remains a thin bootstrap.
 */
import { AppRenderer } from '../core/renderer';
import { AdaptiveResolution } from '../core/adaptive-resolution';
import { AppCamera } from '../core/camera';
import { AppScene } from '../core/scene';
import { StudioLighting } from '../scene/lighting';
import { EnvironmentManager } from '../scene/environment';
import { MetaPersonLoader } from '../avatar/meta-person-loader';
import { AudioEngine } from '../audio/audio-engine';
import { createAudibleClock } from '../audio/audible-clock';
import { ElevenLabsBackend } from '../audio/elevenlabs-backend';
import { SessionRecorder } from '../audio/session-recorder';
import { MicCapture } from '../audio/mic-capture';
import { resolveAgentId } from '../audio/agent-config';
import { HeadMicroMovements } from '../realism/head-micro-movements';
import { GazeSaccades } from '../realism/gaze-saccades';
import { ANIM_DEFAULTS } from '../realism/anim-config';
import { EmbedBridge } from '../prod/embed-bridge';
import { TelemetryManager } from '../prod/telemetry';
import { TypedEventBus } from './events';
import { t } from './copy';
import { AppEvents, AppServices } from './app-types';
import { SettingsStore } from './store/settings-store';
import { attachLegacyBridge } from './store/legacy-bridge';
import { createUiMode, isEditableTarget } from './ui-mode';
import { ConversationController } from '../features/conversation-controller';
import { AnimationController } from '../features/animation-controller';
import { CaptionTimeline } from '../features/caption-timeline';
import { setEmotionTool } from '../features/client-tools';
import { SpeechOutput } from '../features/speech-output';
import { StudioSamples } from '../features/studio-samples';
import { TelemetryController } from '../features/telemetry-controller';
import { SceneController } from '../features/scene-controller';
import { LastTurnBuffer } from '../features/last-turn-buffer';
import { CompareController } from '../features/compare-controller';
import { ScenePresetController, ScenePresetHost } from '../features/scene-preset-controller';
import { createDefaultAnimationSources } from '../lipsync/animation-sources';
import { createConnectionBanner } from '../ui/user/connection-banner';
import { createToast } from '../ui/shared/toast';
import { createLoader } from '../ui/shared/loader';
import { createModal } from '../ui/shared/modal';
import { el } from '../ui/shared/dom';
import { icon } from '../ui/shared/icons';
import { placeFocus } from '../ui/shared/focus';
import { PanelContext, PanelRegistry, PanelUi } from '../ui/studio/panel-registry';
import { createStudioShell, StudioShell } from '../ui/studio/studio-shell';
import { createAnimationPanel } from '../ui/studio/panels/animation-panel';
import { createVisemesPanel } from '../ui/studio/panels/visemes-panel';
import { createInspectorPanel } from '../ui/studio/panels/inspector-panel';
import { createA2fPanel } from '../ui/studio/panels/a2f-panel';
import { createSessionPanel } from '../ui/studio/panels/session-panel';
import { createScenePanel } from '../ui/studio/panels/scene-panel';
import { createComparePanel } from '../ui/studio/panels/compare-panel';
import { createConversationDock } from '../ui/user/conversation-dock';
import { createStatusPill } from '../ui/user/status-pill';
import { createStateChip } from '../ui/user/state-chip';
import { createWelcome } from '../ui/user/welcome';
import { createCaptions } from '../ui/user/captions';
import { createUserSettings } from '../ui/user/user-settings';

export interface AppHandle {
  readonly services: AppServices;
  readonly store: SettingsStore;
  readonly ui: PanelUi;
  readonly shell: StudioShell;
  start(): void;
  dispose(): void;
}

/** `main.ts` builds the renderer beforehand, in a task of its own: that alone takes up to half a second. */
export function createApp(canvas: HTMLCanvasElement, renderer = new AppRenderer({ canvas })): AppHandle {
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', t('canvas.label'));

  // ---- Core 3D + lighting/environment (docs/5)
  const camera = new AppCamera(canvas);
  const scene = new AppScene();
  const lighting = new StudioLighting();
  lighting.addToScene(scene.instance);
  const environment = new EnvironmentManager(renderer.instance);
  environment.setupSoftboxEnvironment(scene.instance);
  const loader = new MetaPersonLoader();
  const headMicro = new HeadMicroMovements();
  const gaze = new GazeSaccades();

  // ---- Audio + speech
  const audioEngine = new AudioEngine();
  const embedBridge = new EmbedBridge();
  const isFramed = window.self !== window.top;

  // ---- State (F11): settings store + legacy mirror + UI mode
  const store = new SettingsStore(localStorage);
  const unsubLegacyBridge = attachLegacyBridge(store, localStorage);
  const uiMode = createUiMode(store, { search: window.location.search, body: document.body, isFramed });
  const unsubUiModeShortcut = uiMode.attachShortcut(window);

  // Theme and volume from the profile — also on store changes (Session panel, import).
  const applyAppearance = (): void => {
    document.body.classList.toggle('theme-light', store.getEffective<'dark' | 'light'>('theme') === 'light');
    audioEngine.masterGain.gain.setValueAtTime(store.getEffective<number>('volume'), audioEngine.ctx.currentTime);
  };
  applyAppearance();
  const unsubStore = store.subscribe(() => applyAppearance());

  // ---- Bus + telemetry + shared UI
  const events = new TypedEventBus<AppEvents>();
  const telemetryManager = new TelemetryManager();

  const hostRoot = document.getElementById('ui-root') ?? document.getElementById('app') ?? document.body;
  const vignette = el('div', { className: 'vignette-overlay' });
  hostRoot.append(vignette);
  const toast = createToast(hostRoot);
  const loaderUi = createLoader(hostRoot, { onRetry: () => loadAvatar() });
  const modal = createModal(hostRoot);
  const unsubToast = events.on('toast', (payload) => toast.show(payload.message, payload.type));
  // True as soon as a load has ended, well or badly: a percentage that still arrives must not cover the result.
  let avatarReady = false;
  let hostToldReady = false;
  const loadAvatar = (): void => {
    avatarReady = false;
    loaderUi.show(t('loader.avatar'));
    sceneController.loadDefaultAvatar();
  };
  const unsubAvatarLoaded = events.on('avatar:loaded', () => {
    avatarReady = true;
    loaderUi.hide();
    document.body.classList.remove('avatar-missing');
    document.body.classList.add('avatar-ready'); // until then the style sheet hides the empty stage
    if (hostToldReady) return;
    hostToldReady = true;
    embedBridge.notifyReady();
  });
  const unsubAvatarProgress = events.on('avatar:progress', ({ fraction }) => {
    if (avatarReady) return;
    if (fraction === null) loaderUi.show(t('loader.avatar'));
    // The file is here, but preparing it takes a few seconds more: "100%" would look like a page that hangs.
    else if (fraction >= 1) loaderUi.show(t('loader.avatarPreparing'));
    else loaderUi.show(t('loader.avatarProgress', { percent: Math.round(fraction * 100) }));
  });
  // S1: the loader stays as an error with "Try again". The class takes the dock away: nobody talks to an empty stage.
  const unsubAvatarError = events.on('avatar:error', () => {
    avatarReady = true;
    loaderUi.error(t('errors.avatarBody'));
    document.body.classList.add('avatar-missing');
    const sentence = t('errors.avatarBody');
    embedBridge.notifyError('avatar-missing', sentence, sentence);
  });

  const ui: PanelUi = { toast, loader: loaderUi, modal };

  // ---- Controllers
  const sceneController = new SceneController({
    renderer,
    camera,
    scene,
    lighting,
    environment,
    loader,
    headMicro,
    gaze,
    events,
    // The new face knows nothing of the queued sound: it would stand still while the old voice goes on.
    onReplace: () => {
      if (speechOutput.sounding) speechOutput.cancel();
    },
  });
  const animationController = new AnimationController({ audioEngine, events, store });
  const speechOutput = new SpeechOutput({
    engine: audioEngine,
    face: () => animationController.getFaceController(),
    events,
    onSounding: () => conversationController.onSounding(),
  });
  const captionTimeline = new CaptionTimeline(events, createAudibleClock(audioEngine.ctx));
  const samples = new StudioSamples({
    output: speechOutput,
    events,
    hasFace: () => animationController.getFaceController() !== null,
    getA2fUrl: () => store.getEffective<string>('a2fUrl'),
    decode: (file) => audioEngine.ctx.decodeAudioData(file),
  });
  const getAgentId = (): string => resolveAgentId(store.getEffective<string>('agentId'), window.location.search, isFramed).id;
  // The build replaces the variable, so the public build does not even contain the recorder.
  const recorder = import.meta.env.VITE_PUBLIC_DEMO === '1' || isFramed ? null : new SessionRecorder();
  const conversationController = new ConversationController({
    backend: new ElevenLabsBackend(getAgentId, (agentId) => recorder?.begin(agentId)),
    mic: new MicCapture(audioEngine.ctx),
    output: speechOutput,
    tools: [setEmotionTool((emotion) => animationController.setEmotion(emotion))],
    embedBridge,
    events,
    say: (text) => void samples.say(text),
    hasAvatar: () => sceneController.getAvatarInfo() !== null,
    hasAgent: () => getAgentId() !== '',
  });
  const telemetryController = new TelemetryController(telemetryManager, events);

  // Gaze: the scene computes the weights, FaceController applies them (single morph writer);
  // an A2F clip that carries its own eyes switches off the procedural eyes (morphs AND bones).
  animationController.setGazeProvider(() => sceneController.getGazeWeights());
  sceneController.setProceduralEyesGate(() => animationController.getFaceController()?.areProceduralEyesActive() ?? true);

  // ---- A/B comparison (F11): last-turn buffer + source registry
  const lastTurnBuffer = new LastTurnBuffer({ events });
  const animationSources = createDefaultAnimationSources();
  const compareController = new CompareController({
    buffer: lastTurnBuffer,
    output: speechOutput,
    getFaceController: () => animationController.getFaceController(),
    getA2fUrl: () => store.getEffective<string>('a2fUrl'),
    events,
  });

  // ---- Scene presets (F11): the host mutates lights/scene/renderer/camera
  const scenePresetHost: ScenePresetHost = {
    key: lighting.keyLight,
    fill: lighting.fillLight,
    rim: lighting.rimLight,
    ambient: lighting.ambientLight,
    setBackgroundColor: (hex) => scene.setBackgroundColor(hex),
    setGradientBackground: (from, to) => scene.setGradientBackground(from, to),
    setPedestal: (visible) => scene.setPedestal(visible),
    setFraming: (framing) => camera.setFraming(framing, sceneController.getFaceY()),
    getExposure: () => renderer.instance.toneMappingExposure,
    setExposure: (value) => {
      renderer.instance.toneMappingExposure = value;
    },
  };
  const scenePresetController = new ScenePresetController({
    host: scenePresetHost,
    store,
    events,
  });

  const services: AppServices = {
    conversation: conversationController,
    animation: animationController,
    samples,
    telemetry: telemetryController,
    scene: sceneController,
    animationSources,
    compare: compareController,
    lastTurn: { hasTurn: () => lastTurnBuffer.hasTurn() },
    scenePresets: {
      apply: (id) => scenePresetController.apply(id),
      list: () => scenePresetController.list().map((preset) => ({ id: preset.id, label: preset.label })),
      getCurrentId: () => scenePresetController.getCurrentId(),
    },
    uiMode,
    isFramed,
    recorder,
  };

  // Microphone device from the profile (F11) — applied at capture start and on change.
  const applyInputDevice = (): void => {
    conversationController.setInputDevice(store.getEffective<string | null>('micDeviceId'));
  };
  applyInputDevice();
  const unsubMic = store.subscribe(() => applyInputDevice());
  const unsubSceneTheme = store.subscribe((state) => scenePresetController.onThemeChange(state.user.theme));
  const unsubSceneAttr = events.on('scene:preset', (id) => {
    document.body.setAttribute('data-scene', id);
  });
  // After the avatar loads, re-apply the preset framing (SceneController sets its own bust).
  const unsubSceneReload = events.on('avatar:loaded', () => {
    scenePresetController.apply(scenePresetController.getCurrentId());
  });

  // ---- Studio panels (registry + shell)
  const registry = new PanelRegistry();
  registry.register(createAnimationPanel());
  registry.register(createVisemesPanel());
  registry.register(createInspectorPanel());
  registry.register(createA2fPanel());
  registry.register(createSessionPanel());
  registry.register(createScenePanel());
  registry.register(createComparePanel());

  const contextFactory = (panelContainer: HTMLElement): PanelContext => ({
    store,
    events,
    services,
    ui,
    container: panelContainer,
  });

  // ---- User-layer panels (always mounted) + studio shell
  const userHost = el('div', { className: 'user-layer' });
  hostRoot.append(userHost);
  registry.register(createStatusPill());
  registry.register(createWelcome());
  registry.register(createStateChip());
  registry.register(createConversationDock());
  registry.register(createCaptions());
  registry.register(createConnectionBanner());
  registry.register(createUserSettings());
  for (const panel of registry.list('user')) {
    registry.mount(panel.id, contextFactory(userHost));
  }

  const shell = createStudioShell({ registry, contextFactory, host: hostRoot });

  // The studio opens automatically in studio mode (refreshed at start) and follows later mode switches
  // (Ctrl+Shift+D, Settings toggle).
  if (uiMode.getMode() === 'studio') {
    shell.open();
  }
  const unsubUiModeShell = uiMode.onChange((mode) => {
    if (mode === 'studio') shell.open();
    else shell.close();
  });

  // ---- Global listeners (composition root only)
  const onPointerMove = (event: PointerEvent): void => {
    const normX = (event.clientX / window.innerWidth) * 2 - 1;
    const normY = -((event.clientY / window.innerHeight) * 2 - 1);
    sceneController.pointerMove(normX, normY);
  };
  window.addEventListener('pointermove', onPointerMove);

  const onResize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.onResize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // ---- Presentation mode (H enters and leaves, Esc only leaves) — a single global keyboard handler in src/app
  const exitPresentation = el(
    'button',
    {
      className: 'btn-exit-presentation hidden',
      type: 'button',
      ariaLabel: t('presentation.showAria'),
    },
    [icon('eye'), el('span', { className: 'btn-label', text: t('presentation.show') })]
  );
  hostRoot.append(exitPresentation);
  let presentation = false;
  /** The control that had the focus when the mode began. */
  let focusBefore: Element | null = null;
  const setPresentation = (value: boolean): void => {
    const focused = document.activeElement === document.body ? null : document.activeElement; // before anything is hidden
    presentation = value;
    document.body.classList.toggle('presentation-mode', value);
    exitPresentation.classList.toggle('hidden', !value);
    if (value) {
      focusBefore = focused;
      if (focused) placeFocus(focused);
    } else if (focusBefore || focused === exitPresentation) {
      placeFocus(focusBefore);
      focusBefore = null;
    }
  };
  exitPresentation.addEventListener('click', () => setPresentation(false));

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    // A11: Esc belongs to an open dialog (native close) — it must not also end the presentation mode.
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'h' || event.key === 'H') setPresentation(!presentation);
    else if (event.key === 'Escape' && presentation) setPresentation(false);
  };
  window.addEventListener('keydown', onKeydown);

  // ---- Render loop
  let lastTimestamp = performance.now();
  let rafId = 0;
  let disposed = false;
  let frameCount = 0;
  let fpsWindowStart = performance.now();
  const adaptiveRes = AdaptiveResolution.create(renderer.maxPixelRatio);
  const animate = (timestamp: number): void => {
    rafId = requestAnimationFrame(animate);
    const deltaMs = timestamp - lastTimestamp;
    lastTimestamp = timestamp;
    const dt = Math.min(ANIM_DEFAULTS.frame.dtCapSec, deltaMs / 1000);

    // Face morphs first, so renderer.render (inside sceneController.update) draws this frame's pose.
    animationController.update(dt);
    captionTimeline.update();
    sceneController.update(dt, timestamp);
    scenePresetController.update(dt);

    // FPS for telemetry — 500 ms window.
    frameCount += 1;
    const elapsed = timestamp - fpsWindowStart;
    if (elapsed >= 500) {
      const fps = Math.round((frameCount * 1000) / elapsed);
      telemetryManager.updateFps(fps, deltaMs);
      if (!document.hidden) {
        const nextRatio = adaptiveRes.update(fps, timestamp);
        if (nextRatio !== null) renderer.setPixelRatio(nextRatio);
      }
      frameCount = 0;
      fpsWindowStart = timestamp;
    }
  };

  return {
    services,
    store,
    ui,
    shell,
    start(): void {
      applyInputDevice();
      scenePresetController.apply(store.getEffective<string>('scenePreset'));
      // The stored theme brings its scene along, as switching the theme does; a scene chosen by hand stays.
      scenePresetController.onThemeChange(store.getEffective<'dark' | 'light'>('theme'));
      loadAvatar();
      void conversationController.prepareDemo();
      rafId = requestAnimationFrame(animate);
      console.debug('Avatar application initialized successfully.');
    },
    dispose(): void {
      if (disposed) return; // idempotent: a second call must not release anything twice
      disposed = true;
      // End the session first (WSS closed, mic stopped) while the bus still has its listeners.
      conversationController.dispose();
      speechOutput.cancel(); // the live answer, a sample phrase or a comparison
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeydown);
      unsubToast();
      unsubStore();
      unsubMic();
      unsubAvatarLoaded();
      document.body.classList.remove('avatar-ready', 'avatar-missing', 'presentation-mode');
      unsubAvatarProgress();
      unsubAvatarError();
      unsubUiModeShortcut();
      unsubUiModeShell();
      unsubLegacyBridge();
      unsubSceneTheme();
      unsubSceneAttr();
      unsubSceneReload();
      embedBridge.dispose();
      // Closes the AudioContext (created by AudioEngine in this function), exactly once.
      audioEngine.dispose();
      vignette.remove();
      exitPresentation.remove();
      userHost.remove();
      shell.destroy();
      compareController.dispose();
      lastTurnBuffer.dispose();
      scenePresetController.dispose();
      animationController.dispose();
      captionTimeline.dispose();
      telemetryController.dispose();
      toast.destroy();
      loaderUi.destroy();
      modal.destroy();
      sceneController.dispose();
      environment.dispose();
      renderer.dispose();
    },
  };
}

/** For `main.ts`, which may not import from `core`. */
export { AppRenderer };
/** Re-export for components (11-06). */
export type { AppEvents, AppServices } from './app-types';
