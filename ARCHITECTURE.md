# Architecture

Avatar is a real-time 3D conversational avatar that runs in the browser: a MetaPerson head rendered with Three.js, driven by an ElevenLabs conversational agent over a raw WebSocket. The lips follow the speech. Gaze, blinks and small head movements keep the face alive. An interruption (barge-in) stops the audio and eases the face back to neutral.

This document explains how the code is put together, the rules that keep it that way, and the seams it was built to grow through. It is written for a reader opening the repository cold, and it names the place in the code that proves a claim.

> **How to read a reference.** It has the form `path`, `path#name` or `path#Class.member`, for example `src/audio/audio-engine.ts#AudioEngine.playChunk`. There are no line numbers, because every edit moves them. `tests/architecture-doc.test.ts` fails when a reference names a file or a name that does not exist, and when the layer table (section 2) or the event catalog (section 4) differs from the code. No test reads the sentences around them: whoever changes the code corrects them too.

## 1. The shape of the system

```
                  +--------------------------------------------+
                  |            ElevenAgents (server)           |
                  |  speech-to-text, LLM, text-to-speech,      |
                  |  turn-taking and voice-activity detection  |
                  +---------^----------------------+-----------+
     mic PCM 16 kHz, base64 |                      | WSS events: audio (PCM + character
                       (WSS)|                      | alignment), interruption, transcripts
                  +---------+----------------------v-----------+
                  |                Browser client              |
                  |                                            |
                  |  audio/      transport, mic, playback      |
                  |  lipsync/    visemes, phonemes, A2F frames |
                  |  realism/    gaze, emotion, micro-movement |
                  |  scene/      lighting, environment, skin   |
                  |  features/   controllers (orchestration)   |
                  |  ui/         user layer + studio panels    |
                  |  app/        container (wiring) + contracts|
                  +--------------------------------------------+
```

The server does the AI; the client does the timing. Everything that matters for lip-sync is a scheduling problem, so the client keeps one time axis: audio is scheduled gaplessly on the `AudioContext` timeline (`src/audio/audio-engine.ts#AudioEngine.playChunk`), and `FaceController` reads that timeline through an audible clock that compensates the output latency (`src/audio/audible-clock.ts#getAudibleTime`). That shared axis is what keeps the mouth on the voice without drift.

The microphone path is the reverse direction: an audio worklet (`src/audio/mic-worklet.ts`) filters the microphone and cuts it into chunks of 25 ms at 16 kHz, `src/audio/mic-capture.ts#MicCapture` hands them to the session, and `src/audio/elevenlabs-backend.ts#ElevenLabsBackend.sendMic` turns them into base64 and sends them as `user_audio_chunk` messages (`src/audio/raw-wss-client.ts#RawWssClient.sendUserAudio`). A mute reaches the worklet (`src/audio/mic-capture.ts#MicCapture.setMuted`): while muted it records nothing, and `MicCapture` drops chunks that were cut before the latest change. At every greeting of the agent `VoiceSession` sets the mute once more, so the chunk that was begun without a connection is dropped too. The raw socket is a deliberate choice over the vendor SDK: the SDK plays audio itself, so there would be no shared time axis (reasoning in `docs/2-elevenlabs-wss-integration.md`).

## 2. Layers and the rules between them

Every TypeScript module under `src/` belongs to one layer. The dependency direction is enforced by checks, not by convention. The contract lives as data in `tests/layering-rules.ts`, and two checks read the same table: `tests/layering.test.ts` looks at every import statement in `src/`, and a rule in `eslint.config.ts` shows the same mistake in the editor. A module may import a layer only if that layer appears in its "May import" cell; imports inside one layer are free.

<!-- layer-table:start -->
| Layer | Contents | May import |
|---|---|---|
| `types` | `src/types/`: shared contracts for avatar, audio, wire messages and the voice provider (`src/types/voice.ts`) | nothing |
| `core` | `src/core/`: renderer, camera, scene, adaptive resolution, three.js disposal | nothing |
| `scene` | `src/scene/`: lighting, environment, materials, skin shader | nothing |
| `prod` | `src/prod/`: embed bridge (postMessage), telemetry | nothing |
| `realism` | `src/realism/`: gaze saccades, head micro-movements, emotion layer, shared animation constants (`anim-config`, `alloc-probe`) | `types` |
| `avatar` | `src/avatar/`: description of the shipped avatar (`src/avatar/avatars.ts`: address, size, moving parts), GLB loader, ARKit driver, shape normalizer, procedural test avatar | `types` |
| `audio` | `src/audio/`: mic capture, audio engine, the voice provider ElevenLabs with its WSS client, the recorder of a call | `types` |
| `lipsync` | `src/lipsync/` (including `g2p/`): face controller with its three sources of values (`viseme-track`, `frames-track`, `pose-preview`), viseme scheduler, phoneme layer, A2F client and parser | `types`, `avatar`, `audio`, `realism` |
| `app-contracts` | `src/app/` contract modules: `app-types`, `events`, `ui-mode`, `copy`, `safe-url`, `store/*` | `types`, `audio`, `lipsync` |
| `features` | `src/features/`: one controller per concern | `types`, `core`, `scene`, `prod`, `realism`, `avatar`, `audio`, `lipsync`, `app-contracts` |
| `ui` | `src/ui/`: user layer, studio shell and panels, shared widgets | `types`, `scene`, `lipsync`, `app-contracts` |
| `app-root` | `src/app/container.ts`: the composition root, and its parts `scope`, `presentation-mode`, `avatar-messages`, `frame-loop` | `types`, `core`, `scene`, `prod`, `realism`, `avatar`, `audio`, `lipsync`, `app-contracts`, `features`, `ui` |
| `entry` | `src/main.ts` | `app-root`, `ui` |
<!-- layer-table:end -->

Three structural facts make the table work:

- **`app/` is two roles, classified per module.** `features/` and `ui/` import only the contract modules of `app/`; `container.ts` imports `features/` and `ui/` back. A directory-level rule would call that a cycle. So the gate classifies every file under `app/` in `tests/layering-rules.ts#MODULE_RULES`: `container.ts` is importable by `main.ts` only (`importableBy`), its parts by the composition root only, and a new file under `app/` fails the gate until it is classified.
- **`ui/` never imports `features/`.** Panels receive an `AppServices` object by injection (`src/ui/studio/panel-registry.ts#PanelContext`), so presentation stays testable with plain fakes. The gate asserts zero edges, and one edge crosses sideways on purpose: `src/ui/studio/panels/scene-panel.ts` imports `src/scene/skin-shader.ts`, so the subsurface-scattering toggle reaches that module's state directly rather than through a service.
- **Shared animation constants live in `realism/`.** `ANIM_DEFAULTS` and `clamp01` (`src/realism/anim-config.ts`) and the allocation probe (`src/realism/alloc-probe.ts`) are used by `realism/`, `lipsync/` and the frame loop. In `lipsync/` they would make `realism/` import a higher layer.

**No exception.** An edge that breaks the table on purpose would need an entry with a reason in `tests/layering-rules.ts#EXCEPTIONS`. The list is empty, and the gate fails on an entry that matches no edge. So `src/lipsync/a2f-backend.ts`, the HTTP client of the Audio2Face server, stands next to the parser that it uses (`src/lipsync/a2f-parser.ts`), and `face-controller.ts` may import `audio-engine.ts`, but not the other way round.

What `tests/layering.test.ts` asserts, beyond the allow-table: only `src/features/speech-output.ts` starts and stops sound (section 5), no module-level import cycles, every module classified, the rule table itself only points downward, `src/main.ts` stays at or under 100 lines, and no module in the domain layers touches a browser global such as `document`, `window` or `localStorage` at module top level (`tests/layering-rules.ts#SIDE_EFFECT_GLOBALS`; functions and class bodies are fine). Negative self-tests feed the checkers synthetic forbidden edges, so a parser that silently matches nothing would fail.

## 3. The composition root and object lifecycle

`src/app/container.ts#createApp` is the single wiring point. It builds, in this order:

1. renderer (`src/main.ts` builds it one task earlier, so that the start is not one long block; when that fails, it shows the fallback card for missing WebGL), camera, scene, lights, environment and the avatar loader;
2. the audio engine and the embed bridge;
3. the settings store and the UI mode;
4. the event bus and the shared UI (toast, loader indicator, modal);
5. the controllers: scene, animation, the speech output, the samples of the Studio, conversation (with the voice provider, the microphone and the tools of the agent), telemetry, last-turn buffer, compare, scene presets;
6. the studio panels, the user-layer panels and the studio shell;
7. the window listeners, the presentation mode (`src/app/presentation-mode.ts#createPresentationMode`) and the frame loop (`src/app/frame-loop.ts#createFrameLoop`).

What the visitor and an embedding page hear about the avatar is in `src/app/avatar-messages.ts#createAvatarMessages`.

It returns an `src/app/container.ts#AppHandle` with the services, the store and the functions `start()` and `dispose()`.

- `start()` applies the persisted input device and scene preset (a stored theme brings its scene along), shows the loader, loads the default avatar (`public/models/avatar.glb` ships in the repository, so the app renders something real with zero setup), looks for the clip of the demo, and starts the frame loop. An embedding parent page is told after the first `avatar:loaded`. When the file cannot be loaded, the page says so, hides the dock and offers another try. The shaders of a loaded avatar are compiled before it is put on the stage, so that the first frame does not stand still; until then the page says "Almost ready…". A load that was started earlier never replaces a later one that is already shown (`src/features/scene-controller.ts#SceneController`).
- The frame loop runs its updates in a fixed order: face animation, then the captions, then the scene (which renders), then scene-preset tweening. Face morphs go first so that the render inside the scene update draws this frame's pose. Every 500 ms it feeds the frame rate to telemetry and to `src/core/adaptive-resolution.ts#AdaptiveResolution`, which adapts the pixel ratio.
- `dispose()` is idempotent. It ends the `src/app/scope.ts#Scope` of the application: the opposite order of `createApp`, so what was built later can still use what was there before. An error of one part is reported and does not keep the others. The order that results:

| Step | What is released |
|---|---|
| Frame loop | the pending animation frame |
| Presentation mode and window listeners | its button, its class on `body`, `keydown`, `resize`, `pointermove` |
| Panels | `shell.destroy()` unmounts every panel, also those of the user layer, and removes the studio element; then the user layer |
| Subscriptions of the stage | the container's handlers for the scene, the theme and the microphone |
| Controllers around the call | scene presets, compare, last-turn buffer, telemetry |
| Session | `src/features/conversation-controller.ts#ConversationController.dispose` ends the call (WSS closed, microphone stopped; nothing of it gets through any more), then lets go of the microphone and of the embed bridge |
| Sound | the captions, then `src/features/speech-output.ts#SpeechOutput.cancel` stops whatever sounds |
| Face and stage | the animation controller, then the scene controller (a load that ends from now on is thrown away) |
| Shared UI | the messages about the avatar with their classes on `body`, modal, loader indicator, toast, vignette |
| Settings | the handler for theme and volume, the UI-mode keyboard shortcut |
| Embed bridge | `src/prod/embed-bridge.ts#EmbedBridge.dispose` removes the `message` listener from `window` |
| Audio | `src/audio/audio-engine.ts#AudioEngine.dispose` closes the audio context that the engine has created |
| Rendering | the environment map, the orbit controls (`src/core/camera.ts#AppCamera.controls`, with their listeners on the canvas and the document), then the renderer. While shaders still compile, the renderer goes after them, but after 5 s at the latest (`src/core/renderer.ts#AppRenderer.dispose`) |

A test keeps the order where it matters: the call before the sound, the sound before the audio engine, the controllers before the renderer.

**The lifecycle rule.** Whoever creates something in the composition root registers its end with the `Scope` in the same line (`use`, `listen` or `add`); controllers keep their own `Unsub[]` and release it in their `dispose()`, and panels release theirs in their handle's `destroy()`. The rule is a test, not a habit: `tests/container.test.ts` records `bus.handlerCount()` after `start()` (it must be above zero, so the check cannot pass on an empty bus), calls `dispose()`, and asserts the bus is empty and that the session, renderer and audio context were each released exactly once, including on a second `dispose()`. Another test counts the listeners on the window, the document and the canvas: after `dispose()` there are as many as before the start. `src/app/events.ts#TypedEventBus.handlerCount` exists for that test and is marked test and debug only.

**Settings.** One table, `src/app/store/settings-schema.ts#SETTINGS`, holds the group, the default and the check of each setting. The types come from it, so a wrong name or type does not compile. The stored entry holds only values that differ from the defaults, and values of locked keys (`src/app/store/settings-schema.ts#changedSettings`). Only `src/app/store/migrate.ts#migrateLegacy` reads the keys of v1.0, and only while there is no present entry; nothing writes them. An import reloads the page (`src/app/store/settings-store.ts#SettingsStore.importProfile`).

A lock freezes a value: `src/app/store/settings-store.ts#SettingsStore.setUser` and `src/app/store/settings-store.ts#SettingsStore.setStudio` then return false, and the caller changes nothing either. The scene has one more rule. Without a choice by hand the theme brings its scene (`src/app/store/settings-schema.ts#seenScene`); `src/app/store/settings-store.ts#SettingsStore.chooseScene` stores the scene together with "chosen by hand", or goes back to the theme. The stage follows the store, and there is no other way to change it. A lock of the background makes the scene that is seen at that moment the chosen one. A locked `uiMode` keeps visitors in the user layer; only the address `?studio=1` opens the Studio then (`src/app/ui-mode.ts#createUiMode`). The same holds in a frame of another page, where also no control offers the Studio.

**In a frame.** `src/app/app-types.ts#AppServices.isFramed` says that the page stands in a frame. Then only the address names the agent (`src/audio/agent-config.ts#resolveAgentId`, which also says where an id comes from), the visitor has no field for an own one, the field in the Studio is read-only, and no call is recorded. Outside a frame the address comes before the settings; then both fields say so and are read-only (`src/app/app-types.ts#ConversationService.getAgent`). The guide for customers is `docs/8-embedding.md`; its page is `public/embed-example.html`.

## 4. Communication: events up, commands down

Two directions, two mechanisms, one boundary, stated at the top of `src/app/app-types.ts`:

- **State flows up** on a typed event bus (`src/app/events.ts#TypedEventBus`). It has deliberate invariants, each covered by `tests/events.test.ts`: `on()` returns an idempotent `Unsub`, `emit()` iterates a copy of the handler set so unsubscribing during an emission is safe, and one handler throwing never stops the others.
- **Commands flow down** by service references. `src/app/app-types.ts#AppServices` exposes typed contracts: `conversation`, `animation`, `samples`, `telemetry`, `scene`, `animationSources`, `compare`, `lastTurn`, `scenePresets`, `uiMode`, `recorder`. Panels call services; they never reach into controllers.

The event surface is small and closed: the keys of `src/app/app-types.ts#AppEvents`. Names follow `domain:action` (`voice:state`, `compare:result`), with one exception, `toast`. TypeScript guarantees every `emit` and `on` uses a declared name with the right payload; the table below fills in who produces and consumes each event, and `tests/architecture-doc.test.ts` compares it with every `emit(` and `on(` call in `src/`.

<!-- event-catalog:start -->
| Event | Payload | Producers | Consumers |
|---|---|---|---|
| `voice:session` | `SessionState` (`types/voice.ts`) | `conversation-controller.ts` | `answer-emotions.ts`, `last-turn-buffer.ts`, `telemetry-controller.ts`, `connection-banner.ts`, `conversation-dock.ts`, `state-chip.ts`, `status-pill.ts`, `welcome.ts`, `caption-timeline.ts`, `captions.ts` |
| `voice:state` | `VoiceState` (`app-types.ts`) | `conversation-controller.ts` | `last-turn-buffer.ts` |
| `voice:error` | `VoiceErrorCode` (`types/voice.ts`) | `conversation-controller.ts` | `connection-banner.ts`, `state-chip.ts`, `captions.ts` |
| `mic:level` | `number`, 0 to 1 | `conversation-controller.ts` | `state-chip.ts` |
| `demo:state` | `'off'`, `'loading'` or `'playing'` | `demo-player.ts` | `last-turn-buffer.ts`, `connection-banner.ts`, `conversation-dock.ts`, `state-chip.ts`, `welcome.ts` |
| `demo:finished` | `void` | `demo-player.ts` | `welcome.ts` |
| `transcript:user` | `string` | `conversation-controller.ts` | `answer-emotions.ts`, `compare-controller.ts`, `last-turn-buffer.ts`, `telemetry-controller.ts`, `caption-timeline.ts`, `captions.ts` |
| `transcript:agent` | `string` | `conversation-controller.ts`, `demo-player.ts`, `studio-samples.ts` | `last-turn-buffer.ts` |
| `audio:chunk` | `AudioChunkEvent` (`app-types.ts`) | `speech-output.ts` | `answer-emotions.ts`, `last-turn-buffer.ts`, `telemetry-controller.ts`, `status-pill.ts`, `caption-timeline.ts` |
| `caption:line` | `{ text, spokenChars, isOpen? }` or `null` | `caption-timeline.ts` | `captions.ts` |
| `speech:interruption` | `CutReason` (`app-types.ts`) | `speech-output.ts` | `answer-emotions.ts`, `telemetry-controller.ts`, `caption-timeline.ts`, `captions.ts` |
| `answer:unheard` | `void` | `conversation-controller.ts` | `answer-emotions.ts` |
| `a2f:stats` | `A2fStatsEvent` (`app-types.ts`) | `studio-samples.ts` | `telemetry-controller.ts`, `a2f-panel.ts` |
| `toast` | `{ message, type }` | `animation-controller.ts`, `compare-controller.ts`, `demo-player.ts`, `studio-samples.ts` | `container.ts` |
| `avatar:loaded` | `AvatarLoadedEvent` (`app-types.ts`) | `scene-controller.ts` | `avatar-messages.ts`, `container.ts`, `animation-controller.ts`, `scene-panel.ts`, `conversation-dock.ts`, `welcome.ts` |
| `avatar:progress` | `{ fraction }` | `scene-controller.ts` | `avatar-messages.ts` |
| `avatar:error` | `{ message }` | `scene-controller.ts` | `avatar-messages.ts` |
| `animation:source` | `AnimationMode` (`types/avatar.ts`) | `animation-controller.ts` | `animation-panel.ts`, `compare-panel.ts` |
| `scene:preset` | `string` (preset id) | `scene-preset-controller.ts` | `container.ts`, `scene-preset-controller.ts` |
| `compare:state` | `string` | `compare-controller.ts` | `compare-panel.ts` |
| `compare:result` | `CompareResultEvent` (`app-types.ts`) | `compare-controller.ts` | `compare-panel.ts` |
| `compare:cancelled` | `CutReason` (`app-types.ts`) | `compare-controller.ts` | `compare-panel.ts` |
<!-- event-catalog:end -->

Three events describe the conversation. `voice:session` is the whole truth for the page: the phase of the call, whose turn it is and whether the microphone is off. A third optional field, `timeUp`, comes only with the end of a call that the service has ended because of its time limit. Two others say that the call does not go on by itself: `paused` (the browser has stopped the sound) and `slow` (no sign of an answer for 12 s). They are no phases, so who reads only the phase needs to know nothing of them. The event comes only when one of these five changes. `voice:state` is its short form with four values for embedding pages; it also says `speaking` for a sample phrase without a call. When a call fails, `voice:session` with `off` comes first and `voice:error` with a code follows in the same task; `src/app/copy.ts#voiceErrorText` gives the sentence for each code. The visitor reads the state in one place, the chip above the dock (`src/ui/user/state-chip.ts#chipView`), and an error in one place, the banner; toasts are for everything that is not a conversation. `mic:level` moves the bar in the chip while the visitor can speak (`src/audio/mic-level.ts#MicMeter`).

`demo:state` describes the recorded demo (`src/features/demo-player.ts#DemoPlayer`). `ConversationController` owns the player, because a conversation ends the demo. The first `off` comes when the clip has been found (`src/audio/demo-clip.ts#loadDemoScript`); without a clip the event never comes, and the page offers no demo. `demo:finished` follows the last `off` only when the clip was heard to its end; a demo that was stopped has not finished.

Three events describe the sound. `speech:interruption` means that queued sound was cut before it had been heard; it comes once per cut and never when everything was heard. `audio:chunk` comes for sound with letters, but not for a replay by Compare. It says who speaks (`owner`) and which answer it belongs to (`answer`), so nobody has to guess: Compare keeps only the last answer, also when it came while the one before it was still heard; only sound of the agent (`live`) ends the measurement of the time to an answer; and the expression of the face changes when an answer begins to be heard (`src/features/answer-emotions.ts#AnswerEmotions`). A choice of the agent (`set_emotion`) belongs to the answer it came with: it dies with that answer when nobody heard it, and holds after it was heard until the next question. `answer:unheard` says that the answer in preparation ends without sound, because the server has stopped it or because it was only text; `speech:interruption` cannot say that, for no sound was cut. It comes with every interruption by the server.

`caption:line` is the text under the avatar. `src/features/caption-timeline.ts#CaptionTimeline` takes the letters and their times from `audio:chunk`, because the text of the service can come 1.2 s after the sound; only an answer without letters uses that text. Every chunk names its answer (`src/app/app-types.ts#Answer`, one object per answer): `src/features/voice-session.ts#VoiceSession` decides where an answer begins and ends and which text belongs to it, and the demo and each sample are one answer. So an answer that is queued behind another one is shown when its own sound begins, and a late text never comes with the wrong answer: when an answer is cut before its text has come, a doubt costs the caption of at most the next answer (`docs/2-elevenlabs-wss-integration.md`). `isOpen` says that more text can follow: until then a full stop at the end is not read out as the end of a sentence ("3." can become "3.50"). An empty text means that an answer is heard whose words nobody knows (yet); the question goes then. It runs on the clock of what is heard (`src/audio/audible-clock.ts#createAudibleClock`) and emits one event per word. When the sound of a finished answer ends, all its words count as heard, because without letters the speed is only a guess; they stay for 3 s more. Only `speech:interruption` cuts a caption, to the words that were heard.

**The first screen and screen readers.** `src/ui/user/welcome.ts#createWelcome` says what the page is, that the visitor meets an AI and what happens with the voice. A build can add a link "Privacy" behind that notice (`VITE_PRIVACY_URL`) and a link to a next step, shown after `demo:finished` (`VITE_NEXT_URL` with `VITE_NEXT_LABEL`); both addresses must begin with `https://`. Where the card stands is a matter of `src/style.css`: left of the face, or in a narrow window between chin and dock, and when that is too low, title and link above the head and the notice below the chin. A screen reader hears the loader twice, what began and "Ready", from a status region that is never hidden (`src/ui/shared/loader.ts#createLoader`); the setting `readAnswers` switches off the log of the captions (`src/ui/user/captions.ts#createCaptions`).

Every producer and consumer lives under `src/app`, `src/features` or `src/ui` (the `ui` consumers are in `ui/user/` and `ui/studio/panels/`). Not on this bus: the messages of the embed bridge to a parent window. They go out by `postMessage` (`src/prod/embed-bridge.ts#EmbedBridge.emit`) and are a separate protocol:

| Message | Payload | When |
|---|---|---|
| `avatar:ready` | `{ version, config }` | the first avatar stands on the stage. Before that `avatar:connect` and `avatar:say` do nothing |
| `avatar:phase` | `{ phase }`, a `SessionPhase` | the phase of the call changes |
| `avatar:conversation` | `ConversationReport` (`types/voice.ts`): `started` or `ended` with the id, the end also with reason and length | one conversation is one greeting of the service (`src/features/voice-session.ts#VoiceSession` keeps the book). A lost connection ends it. It comes before the phase that follows from it |
| `avatar:state_change` | `{ state }`, a `VoiceState` | with `voice:state` |
| `avatar:transcript` | `{ speaker, text }` | text of the visitor and of the agent. A correction after an interruption comes as one more text of the agent; the page itself does not get it (`transcript:agent`) |
| `avatar:error` | `{ code, message, error }` | a call has failed (`src/types/voice.ts#VoiceErrorCode`) or the avatar could not be loaded (`avatar-missing`). `error` is for older hosts: the code of a call, the sentence for the avatar |

Who may read and send them is decided once, at the start: the list of the build (`VITE_EMBED_ORIGINS`), narrowed by `?parent_origin`, or that parameter alone when the build has no list (`SECURITY.md`).

## 5. The face pipeline

A short version; the full treatment is in [docs/4-audio-and-barge-in.md](docs/4-audio-and-barge-in.md) and [docs/3-lip-sync-and-coarticulation.md](docs/3-lip-sync-and-coarticulation.md).

How one agent utterance reaches the face: `RawWssClient` delivers an audio event; `src/audio/elevenlabs-backend.ts#ElevenLabsBackend` decodes it and normalizes the alignment; `src/features/voice-session.ts#VoiceSession` decides whether it may still be heard and plays it on its claim of `src/features/speech-output.ts#SpeechOutput`, which schedules the sound (`AudioEngine.playChunk`), gives the letters with the same start time and epoch to `src/lipsync/face-controller.ts#FaceController.onAudioChunk`, and then emits `audio:chunk` for everybody who only watches. On the way stage directions such as "[laughs]" become blanks (`src/audio/alignment-normalize.ts#blankAudioTags`), and written numbers become words, so that the mouth can form them (`src/lipsync/g2p/number-words.ts#readNumber`).

- **One owner of the conversation.** Only `VoiceSession` writes the state of a call (`src/types/voice.ts#SessionState`). One `AbortController` belongs to each call: aborting it releases the microphone and the connection, and nothing of an old call reaches a new one. The agent has 8 s to greet, a reconnect has 35 s; the question for the microphone has no limit. An answer is over when it was heard and its end was seen, or 300 ms passed without a chunk. `VoiceSession` knows no provider, no DOM and no bus, so `tests/voice-session.test.ts` runs whole conversations. `ConversationController` only translates: into bus events, into messages for an embedding page, and it opens the microphone.
- **A recorded call.** `src/audio/session-recorder.ts#SessionRecorder` writes down what the socket client reports to a `src/audio/raw-wss-client.ts#WireTap`. The client gives it the messages that come in, and of those that go out only type and size, so the sound of the microphone cannot reach it. What is kept of a message is a list of known fields (`src/audio/session-recorder.ts#MESSAGE`); everything else becomes type and length before it is stored. Ids and keys are taken out of the texts at once, and out of the letters when the recording stops, because a key can lie over the border of two chunks. While a call is recorded, the chip and the head of the Studio say so, whatever tab is open and also in the presentation mode (`src/ui/studio/recording-sign.ts#createRecordingSign`). The container makes no recorder in the public build and inside a frame (`src/app/app-types.ts#AppServices.recorder` is null there). `tests/session-replay.test.ts` plays a recording through the real client, session, output and captions. The format is in `docs/2-elevenlabs-wss-integration.md`.
- **One owner of the sound.** Only `SpeechOutput` starts and stops sound. Whoever wants to speak calls `src/features/speech-output.ts#SpeechOutput.claim` with its name (`src/app/app-types.ts#SpeechOwner`: a live answer, the demo, a comparison, a sample of the Studio). A new claim ends the old one; there is no queue and no priority. Another avatar on the stage ends the present speech too, because the new face knows nothing of the queued sound. The old owner is told (`cancelled`), and its `Playback` plays nothing any more. `claim()` also unlocks the audio context, so it is called in the click, before the first `await`. The claim of the live answers stays open over several answers. When the browser refuses sound, a sample or a comparison cancels its own claim and says so, because the audio clock would never reach its end. The interruption test of the Studio also holds a claim in its pauses, so whoever speaks in one ends it. A comparison and a sample abort their upload to the A2F server when their claim ends.
- **Sound that the browser stops.** The browser can suspend the audio context at any time, and then no answer ends and the microphone records nothing. `src/features/sound-watch.ts#watchSound` tries to go on at once and at every click and key. A call is watched as a whole, also after Skip when nobody owns the sound: after half a second the state says `paused`, after 20 s in the foreground the call ends with the error `sound-lost`. Everything else is watched while it sounds, and its claim ends after the same time without an error (`docs/4-audio-and-barge-in.md`).
- **The end is the heard end.** `drained` comes when the last sample has reached the ear (`src/audio/audible-clock.ts#createAudibleClock`), which with wireless headphones is up to 300 ms after the audio clock. Compare waits for it before the second track, and samples without a call report "idle" with it (`src/features/conversation-controller.ts#ConversationController.onSounding`).
- **Single writer of face morphs.** `FaceController` is the only module that applies facial weights: every `applyWeight` call outside of the driver comes from it (`src/types/avatar.ts#FaceDriver.applyWeight`). The letters (`src/lipsync/viseme-track.ts#VisemeTrack`), the A2F frames (`src/lipsync/frames-track.ts#FramesTrack`), the poses held by hand in the Studio (`src/lipsync/pose-preview.ts#PosePreview`), the emotion layer and the blink and gaze providers hand it values; none of them knows the driver. The rule is per region, not global: eyeball bones belong to `GazeSaccades` and head and chest bones to `HeadMicroMovements`, as the region table at the top of `src/lipsync/animation-sources.ts` lays out.
- **Clocks, one per concern.** Speech, frames and the end of an answer (`src/audio/audio-engine.ts#AudioEngine.hasPendingAudio` with the heard time) use the audible audio clock; the 150 ms ease back to neutral (`relax.durationMs` in `src/realism/anim-config.ts#ANIM_DEFAULTS`) and blinking use the wall clock, because neither may stand still while the audio context is suspended, as it is before the first click; damping uses the frame `dt`, so it is frame-rate independent. The comment above the class `FaceController` spells the contract out.
- **One epoch, owned by the audio engine.** `src/audio/audio-engine.ts#AudioEngine.hardStop` increments the epoch and stops every scheduled node. Every chunk and frame carries the epoch it was produced under and is dropped on mismatch: in `AudioEngine.playChunk`, in `FaceController.onAudioChunk` and in `FaceController.feedFrames`. `FaceController` keeps no epoch of its own; it asks the engine. The epoch drops what was produced before `hardStop()`, no more: audio of the interrupted answer that arrives from the server later is new to the client. `VoiceSession` drops it, by the rules in `docs/2-elevenlabs-wss-integration.md`. When the agent hangs up (close code 1000), the call is over; the reconnect attempts come back only after 10 s live, because every reconnect is a new paid conversation (`src/audio/raw-wss-client.ts#RawWssClient`).
- **Barge-in path.** An interruption from the server and the Skip button (`src/features/conversation-controller.ts#ConversationController.skip`) both end in `src/features/speech-output.ts#SpeechOutput.cancel`: `hardStop()`, then `src/lipsync/face-controller.ts#FaceController.onInterruption`, which clears the viseme queue and starts RELAXING, then, if sound was cut, the bus event `speech:interruption` with its reason (`src/app/app-types.ts#CutReason`). The server cuts only the live answer, the button cuts whatever sounds; during an answer `src/features/voice-session.ts#VoiceSession.skip` also drops the rest of it. Handling is idempotent: an interruption in IDLE stays IDLE, in RELAXING it re-anchors the timer.
- **Two tracks, one state machine.** `viseme` mode (`VisemeTrack`: scheduler plus coarticulation) and `frames` mode (`FramesTrack`: absolute values from Audio2Face output, parsed by `src/lipsync/a2f-parser.ts`) share the IDLE, SPEAKING, RELAXING state machine (`src/lipsync/face-controller.ts#FaceState`), the epoch check and the rig safety clamps. The data chooses the track: `SpeechOutput` switches the face to `viseme` for a chunk with letters and to `frames` for a clip, and nobody has to restore a mode afterwards. Live answers come with letters, so they are always visemes; a batch neural pass would break time-to-first-byte.

## 6. Extension seams: how to add things

Each recipe lists the files to touch. If a change needs more than this, that is a bug in the architecture, and the notes say where today's code falls short of the ideal.

**A panel (studio or user layer).**
1. Create `src/ui/studio/panels/<name>-panel.ts` or `src/ui/user/<name>.ts` exporting a factory that returns a `src/ui/studio/panel-registry.ts#PanelDefinition` (`{ id, title, icon, visibleIn, region?, lazy?, mount(ctx) }`; `icon` is a name from `src/ui/shared/icons.ts`, or `''` in the user layer). `mount` receives the store, the bus, the injected `AppServices`, the shared UI ports and a container element of its own, and returns a handle with `destroy()`. A panel that throws while mounting shows an error box with a retry there, and its neighbours stay (`src/ui/studio/panel-registry.ts#PanelRegistry`).
2. Register it in `src/app/container.ts#createApp`, next to the other panels of its layer. User panels are mounted right after that; the shell mounts studio panels as tabs (`src/ui/studio/studio-shell.ts#createStudioShell`). Moving a panel between personas is a one-field change, `visibleIn`.
3. Put its strings in `src/app/copy.ts`; release every subscription in `destroy()`; if it needs a new command, add it to the matching service interface in `src/app/app-types.ts` and the controller behind it.

**A lip-sync engine** (another way from letters to mouth poses, for example a new spoken language).
1. Write the way from letters to poses in a file of its own in `src/lipsync/`: a function that takes a `src/types/avatar.ts#CharAlignment` and returns poses with start and duration. The phoneme path is the example (`src/lipsync/g2p/phoneme-merge.ts#mergeCharAlignmentToPhonemes` for the times, `src/lipsync/g2p/phoneme-visemes.ts#mapPhonemeToShapes` for the poses). Values are the final ones for the rig; the scheduler multiplies them once by the calibration.
2. Add the id to `src/lipsync/lipsync-engine.ts#LipSyncEngine` and to `parseLipSyncEngine` in the same file; a stored or imported id that is missing there falls back to the default.
3. Add a branch to `src/lipsync/viseme-track.ts#VisemeTrack.enqueue`, after the one for chunks without letters: it puts the poses into the scheduler, with the start of the chunk and the sync offset added. An engine without a branch uses the character table. `FaceController` needs no edit.
4. Offer it in `src/ui/studio/panels/animation-panel.ts`, with its label in `src/app/copy.ts`.

What falls short: a language for the phoneme path also extends `src/lipsync/g2p/language.ts#G2pLanguage`, and `phoneme-merge.ts` and `number-words.ts` next to it choose between English and Polish in the code, not in a table.

**An animation source** (the direction for body gestures or a second neural track).
1. Add an `AnimationSourceSpec` (`{ id, label, short, available, apply }`) in `src/lipsync/animation-sources.ts#createDefaultAnimationSources`. `short` is an open string, so a new badge needs no edit to a union. The switch in the Studio panel "Compare" shows whatever the registry lists (`src/ui/studio/panels/compare-panel.ts`).
2. Play sound and mouth data together through a claim of `SpeechOutput` (section 5). Frames for the face fit the existing `frames` track: hand over a `src/types/avatar.ts#FramesClip`.
3. A new kind of mouth data extends `src/types/avatar.ts#AnimationMode` and `src/features/speech-output.ts#Mouth`, and adds a track in a file of its own, like `src/lipsync/frames-track.ts#FramesTrack`: it gives values, and `FaceController` holds it, checks the epoch and writes the values in `render`; `SpeechOutput` picks the track by the data, never `FaceController`. A source feeds a region owner and never writes a region itself; a new region needs its own owner (the region table in `src/lipsync/animation-sources.ts`).

**A scene preset.**
1. Add an entry to `src/features/scene-presets.ts#SCENE_PRESETS`: background, key, fill and rim lights, ambient, exposure, pedestal, framing.
2. Add its label slot to `src/app/copy.ts` (`scenePreset.<id>`).
3. Add its id to `src/features/scene-preset-controller.ts#ScenePresetController.list`. Today that method names the ids by hand instead of reading `SCENE_PRESETS`, so this third edit is easy to forget; the tween, reduced-motion handling and theme sync come along once it is listed.

**A bus event.**
1. Add the entry and a payload type to `src/app/app-types.ts#AppEvents`.
2. Emit it from the owning controller; subscribe where needed and keep the returned `Unsub` (controllers: their `subscriptions` array and `dispose()`; panels: `destroy()`; the composition root: `scope.add`).
3. Add the catalog row in section 4 above: `tests/architecture-doc.test.ts` fails until the catalog and the code agree. The leak guard, `tests/container.test.ts`, fails if the subscription is never released.

**A voice provider.**
1. Write one file in `src/audio/` that implements `src/types/voice.ts#VoiceBackend`: `connect(events, signal)`, `sendMic`, `sendToolResult`. It reports facts (`src/types/voice.ts#VoiceBackendEvents`) and closes the connection when the signal aborts. It plays nothing, does not know whose turn it is and has no text for the visitor. The microphone always sends 16 kHz mono; another rate is converted in this file. `src/audio/elevenlabs-backend.ts` is the example.
2. Construct it in `src/app/container.ts#createApp`, one line.

**An agent tool** (something the agent can do in the page).
1. Add a function that returns a `src/types/voice.ts#ClientTool` to `src/features/client-tools.ts`, like `src/features/client-tools.ts#setEmotionTool`. `run` checks its arguments and returns the answer for the agent, or throws with a reason for the agent.
2. Add it to the list `tools` in `src/app/container.ts#createApp`.
3. Describe it in `agent_configs/` like `set_emotion.tool.json`; `tests/agent-as-code.test.ts` compares the file with the code. The owner registers it at the agent (`agent_configs/README.md`); without that the agent never calls it.

## 7. Quality gates

These run on every `npm test` (vitest with jsdom), next to the unit tests:

- **Layering gate** (`tests/layering.test.ts`): section 2's import contract, cycles, and the top-level side-effect rule.
- **Doc sync** (`tests/architecture-doc.test.ts`): this document's layer table equals `LAYER_MAY_IMPORT`, its event catalog matches `AppEvents` and the files that emit and listen, and every reference names a file and a name that exist.
- **Lifecycle regression** (`tests/container.test.ts`): section 3's zero handlers after dispose.
- **Language gate** (`tests/language.test.ts`): user-facing English is enforced across `src`, `tests`, `docs` and the root documents including this one, with an explicit allowlist for functional Polish phonetic data (the avatar genuinely handles Polish digraphs and nasal vowels; those literals are engine data, not copy). It also checks documentation link integrity.

Outside `npm test`:

- `npm run typecheck` runs `tsc` over `src` and `tests` (`tsconfig.test.json`) with the strict flags plus `noUncheckedIndexedAccess`. `npm run build` type-checks `src` only.
- `npm run verify` runs the type check, the tests, the build, ESLint and the format check. It needs nothing but Node.js.
- `npm run smoke` opens the production build in the installed Google Chrome and talks to a scripted voice agent (`scripts/smoke/run.mjs`): does the avatar load, speak and stop? Checks that are known to fail are listed at the top of that file, each with the plan that fixes it.
- `npm run acceptance` opens the same build and asks, probe by probe, what a visitor should experience (`scripts/acceptance/run.mjs`; the probes are in `scripts/acceptance/probes/`). It shares the scripted agent with the smoke check (`scripts/smoke/mock-agent.mjs#mockAgent`).
- `npm run check:size` fails when the gzip size of the scripts, of the word list or of the styles of a build passes its limit (`scripts/check-size.mjs`).
- CI runs type check, tests, build, lint, format check and smoke check on every pull request and on every push to `master`. A second job builds the public page, checks its size and runs the probes that fit a page without an agent (`.github/workflows/ci.yml`).

## 8. Build and delivery

Vite and TypeScript (strict). Production output is split on purpose (`vite.config.ts#manualChunks`): the `three` vendor chunk caches independently of application code. The English pronouncing lexicon is a build-time-pruned JSON (`src/lipsync/g2p/dict-en-pruned.json`, produced by `npm run build:dict`) loaded by a dynamic `import()` when the first face is attached (`src/lipsync/g2p/g2p-en.ts#ensureG2pLoaded`), so it is a separate lazy chunk. Rounded sizes; `npm run build` prints the exact values:

| Chunk | Size |
|---|---|
| application (`index`) | 200 kB |
| `three` | 600 kB |
| pruned lexicon (lazy) | 260 kB |

A Content-Security-Policy `<meta>` is injected at build time only, so the dev server is unaffected (`vite.config.ts#transformIndexHtml`). It allows connections to the own origin and to ElevenLabs, nothing else; a local Audio2Face server works with `npm run dev` only. The dev server runs on port 5310 with `strictPort`. `chunkSizeWarningLimit` is set so that an accidental return of the full dictionary would show up as a warning.

## 9. What this is not yet: honest status

- **Neural lip-sync (NVIDIA Audio2Face).** The client half exists and is tested: an HTTP client (`src/lipsync/a2f-backend.ts`), a frames parser, the `frames` track, and the A/B comparison. No Audio2Face inference service is wired end to end, so the status in the README is "experimental"; the local proof of concept (`a2f/`) is Phase 9, and a Cloud Run deployment is Phase 10, which waits on it. Both are open in `.planning/ROADMAP.md`.
- **There is no public deployment.** The app runs from a clone or from the build that CI uploads.
- **Deliberately not abstracted:** one avatar rig (MetaPerson GLB with ARKit-52 blendshapes), one voice provider behind one interface (section 6), English speech with Polish phonetic support, desktop browsers first. The seams exist where those decisions would reverse; the code does not pay for flexibility it does not use.
