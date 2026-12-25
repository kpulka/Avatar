/**
 * Composition root (Phase 11, 11-04): scene, audio, controllers, bus, shared UI,
 * panel registry and StudioShell. `main.ts` remains a thin bootstrap.
 */
import { AppRenderer } from '../core/renderer';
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
import { EmbedBridge } from '../prod/embed-bridge';
import { TelemetryManager } from '../prod/telemetry';
import { TypedEventBus } from './events';
import { t } from './copy';
import { AppEvents, AppServices } from './app-types';
import { SettingsStore } from './store/settings-store';
import { seenScene } from './store/settings-schema';
import { createUiMode } from './ui-mode';
import { createAvatarMessages } from './avatar-messages';
import { createFrameLoop } from './frame-loop';
import { createPresentationMode } from './presentation-mode';
import { Scope } from './scope';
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

  // dispose() releases in the opposite order of this function: what is built later goes first.
  const scope = new Scope();

  // ---- Core 3D + lighting/environment (docs/5)
  scope.use(renderer);
  const camera = new AppCamera(canvas);
  scope.use(camera.controls);
  const scene = new AppScene();
  const lighting = new StudioLighting();
  lighting.addToScene(scene.instance);
  const environment = scope.use(new EnvironmentManager(renderer.instance));
  environment.setupSoftboxEnvironment(scene.instance);
  const loader = new MetaPersonLoader();
  const headMicro = new HeadMicroMovements();
  const gaze = new GazeSaccades();

  // ---- Audio + speech
  const audioEngine = scope.use(new AudioEngine()); // closes the AudioContext, too
  const embedBridge = scope.use(new EmbedBridge());
  const isFramed = window.self !== window.top;

  // ---- State (F11): settings store + UI mode
  const store = new SettingsStore(localStorage);
  const uiMode = createUiMode(store, { search: window.location.search, body: document.body, isFramed });
  scope.add(uiMode.attachShortcut(window));

  // Theme and volume from the profile — also on store changes (Session panel, import).
  const applyAppearance = (): void => {
    document.body.classList.toggle('theme-light', store.getEffective('theme') === 'light');
    audioEngine.masterGain.gain.setValueAtTime(store.getEffective('volume'), audioEngine.ctx.currentTime);
  };
  applyAppearance();
  scope.add(store.subscribe(() => applyAppearance()));

  // ---- Bus + telemetry + shared UI
  const events = new TypedEventBus<AppEvents>();
  const telemetryManager = new TelemetryManager();

  const hostRoot = document.getElementById('ui-root') ?? document.getElementById('app') ?? document.body;
  const vignette = el('div', { className: 'vignette-overlay' });
  hostRoot.append(vignette);
  scope.add(() => vignette.remove());
  const toast = scope.use(createToast(hostRoot));
  const loaderUi = scope.use(createLoader(hostRoot, { onRetry: () => loadAvatar() }));
  const modal = scope.use(createModal(hostRoot));
  scope.add(events.on('toast', (payload) => toast.show(payload.message, payload.type)));
  const announceLoad = createAvatarMessages({ events, loader: loaderUi, embedBridge }, scope);
  const loadAvatar = (): void => {
    announceLoad();
    sceneController.loadDefaultAvatar();
  };

  const ui: PanelUi = { toast, loader: loaderUi, modal };

  // ---- Controllers
  const sceneController = scope.use(
    new SceneController({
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
    })
  );
  const animationController = scope.use(new AnimationController({ audioEngine, events, store }));
  const speechOutput = new SpeechOutput({
    engine: audioEngine,
    face: () => animationController.getFaceController(),
    events,
    onSounding: () => conversationController.onSounding(),
  });
  scope.add(() => speechOutput.cancel()); // the live answer, a sample phrase or a comparison
  const captionTimeline = scope.use(new CaptionTimeline(events, createAudibleClock(audioEngine.ctx)));
  const samples = new StudioSamples({
    output: speechOutput,
    events,
    hasFace: () => animationController.getFaceController() !== null,
    getA2fUrl: () => store.getEffective('a2fUrl'),
    decode: (file) => audioEngine.ctx.decodeAudioData(file),
  });
  const getAgent = () => resolveAgentId(store.getEffective('agentId'), window.location.search, isFramed);
  // The build replaces the variable, so the public build does not even contain the recorder.
  const recorder = import.meta.env.VITE_PUBLIC_DEMO === '1' || isFramed ? null : new SessionRecorder();
  const conversationController = scope.use(
    new ConversationController({
      backend: new ElevenLabsBackend(
        () => getAgent().id,
        (agentId) => recorder?.begin(agentId)
      ),
      mic: new MicCapture(audioEngine.ctx),
      output: speechOutput,
      tools: [setEmotionTool((emotion) => animationController.setEmotion(emotion))],
      embedBridge,
      events,
      say: (text) => void samples.say(text),
      hasAvatar: () => sceneController.getAvatarInfo() !== null,
      getAgent,
    })
  );
  const telemetryController = scope.use(new TelemetryController(telemetryManager, events));

  // Gaze: the scene computes the weights, FaceController applies them (single morph writer);
  // an A2F clip that carries its own eyes switches off the procedural eyes (morphs AND bones).
  animationController.setGazeProvider(() => sceneController.getGazeWeights());
  sceneController.setProceduralEyesGate(() => animationController.getFaceController()?.areProceduralEyesActive() ?? true);

  // ---- A/B comparison (F11): last-turn buffer + source registry
  const lastTurnBuffer = scope.use(new LastTurnBuffer({ events }));
  const animationSources = createDefaultAnimationSources();
  const compareController = scope.use(
    new CompareController({
      buffer: lastTurnBuffer,
      output: speechOutput,
      getFaceController: () => animationController.getFaceController(),
      getA2fUrl: () => store.getEffective('a2fUrl'),
      events,
    })
  );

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
  const scenePresetController = scope.use(
    new ScenePresetController({
      host: scenePresetHost,
      store,
      events,
    })
  );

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
      list: () => scenePresetController.list().map((preset) => ({ id: preset.id, label: preset.label })),
      getCurrentId: () => scenePresetController.getCurrentId(),
    },
    uiMode,
    isFramed,
    recorder,
  };

  // Microphone device from the profile (F11) — applied at capture start and on change.
  const applyInputDevice = (): void => {
    conversationController.setInputDevice(store.getEffective('micDeviceId'));
  };
  applyInputDevice();
  scope.add(store.subscribe(() => applyInputDevice()));
  scope.add(store.subscribe((state) => scenePresetController.onThemeChange(state.user.theme)));
  scope.add(events.on('scene:preset', (id) => document.body.setAttribute('data-scene', id)));
  // After the avatar loads, re-apply the preset framing (SceneController sets its own bust).
  scope.add(events.on('avatar:loaded', () => scenePresetController.apply(scenePresetController.getCurrentId())));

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
  scope.add(() => userHost.remove());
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

  const shell = scope.use(createStudioShell({ registry, contextFactory, host: hostRoot })); // unmounts the user layer, too

  // The studio opens automatically in studio mode (refreshed at start) and follows later mode switches
  // (Ctrl+Shift+D, Settings toggle).
  if (uiMode.getMode() === 'studio') {
    shell.open();
  }
  scope.add(
    uiMode.onChange((mode) => {
      if (mode === 'studio') shell.open();
      else shell.close();
    })
  );

  // ---- Global listeners (composition root only)
  scope.listen(window, 'pointermove', (event) => {
    const normX = (event.clientX / window.innerWidth) * 2 - 1;
    const normY = -((event.clientY / window.innerHeight) * 2 - 1);
    sceneController.pointerMove(normX, normY);
  });
  scope.listen(window, 'resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.onResize(window.innerWidth, window.innerHeight);
  });
  createPresentationMode(hostRoot, scope);

  const startFrames = createFrameLoop(
    {
      renderer,
      animation: animationController,
      captions: captionTimeline,
      scene: sceneController,
      scenePresets: scenePresetController,
      telemetry: telemetryManager,
    },
    scope
  );

  return {
    services,
    store,
    ui,
    shell,
    start(): void {
      applyInputDevice();
      scenePresetController.apply(seenScene(store.getState().user));
      loadAvatar();
      void conversationController.prepareDemo();
      startFrames();
      console.debug('Avatar application initialized successfully.');
    },
    dispose: () => scope.end(),
  };
}

/** For `main.ts`, which may not import from `core`. */
export { AppRenderer };
/** Re-export for components (11-06). */
export type { AppEvents, AppServices } from './app-types';
