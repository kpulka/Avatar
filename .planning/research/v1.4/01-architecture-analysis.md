# v1.4 research 01: architecture analysis after v1.3

Read and measured at commit `1aa9c95` (branch `agent/a14`). No product file was changed.

**How to read this.** A reference has the form `file#name`; a path without a top folder is under `src/`. "Measured" means that I ran it, on this computer (Windows, RTX 3090, Chrome headless, other work running). "Read" means that I saw it only in the code. "Prototype" means a patched copy outside the repo. Cost: S = a few small edits, M = several files or one new module, L = a structural change.

## 1. Verdict

1. v1.3 did what it promised. Sound and conversation have one owner each, and all 43 browser probes pass. Nothing needs a rewrite.
2. The best next step is small: on a first visit the page **stands still for about 3 s** just before the avatar appears, because the browser compiles the shaders inside the first frame. A prototype of a few lines brings the longest block down to 0.9 s.
3. The most serious remaining fault in a call: when the browser suspends the sound, the call hangs. Nobody hears or is heard, the page says "Speaking", and the paid connection stays open.
4. The largest risk to further work is outside the code: the 43 browser probes that proved v1.3 are not in the repo. They lie in a scratch folder that will be deleted.
5. A recorder for one real call comes next. Several rules of the voice code still rest on documents, not on real messages.
6. After that, structure: the face controller (untouched by v1.3), the settings, and the composition root with a Studio that is loaded on demand.
7. The seams for a voice provider, an agent tool, an emotion and a panel are cheap today. A second avatar, a new spoken language and a plug-in for a customer page are not.
8. Frame cost and memory are healthy. No work is needed there.

## 2. What v1.3 has achieved, in numbers

| Measure | Before (`31a301e`) | After (`1aa9c95`) | Source |
|---|---|---|---|
| Browser probes that pass | 4 of 43 | 43 of 43, in 95 s | before: lead audit; after: measured |
| Places that write the call state | 12 | 1 (`features/voice-session.ts#VoiceSession`) | report v1.3; read |
| Places that start / stop sound | 6 / 10 | 1 / 1 (`features/speech-output.ts#SpeechOutput`), kept by a test | report v1.3; read |
| Conversations after one Start and an agent hang-up | a new one after each hang-up | 1 | probe |
| Tests / test files | 855 / 78 | 1490 / 99 | measured |
| Full test run | not comparable | 27 s with little load, 184 s on a busy computer | measured; gate log |
| `eslint-disable` lines in `src` and `tests` | 49 | 21 | counted |
| Exceptions in the layer gate | 1 | 0 | read |
| Lines in `src` / `tests` (files) | 15,172 (92) / 11,711 (87) | 17,113 (108) / 18,549 (109) | counted |
| Application chunk | 197.8 kB | 216.5 kB, 67.6 kB with gzip | measured |
| `container.ts`, `face-controller.ts`, `style.css` | 404, 861, 1523 lines | 454, 858, 1622 lines | counted |

The last line is what v1.3 left out: AP-13 (configuration part), AP-14, AP-15 and AP-16 of the first analysis.

### Further measurements

| What | Result |
|---|---|
| CPU time per frame (whole `requestAnimationFrame` callback) | idle: median 1.1 ms, 95 % under 1.8 ms. Speaking: median 1.2 to 1.3 ms, 95 % under 1.9 ms, longest 4.8 ms |
| JavaScript heap after a forced clean-up | 7.5 MB idle, 9.1 after the first answer, 9.6 after 60 answers, 9.7 after 20 more calls, 9.8 after opening and closing the Studio 30 times |
| DOM nodes, listeners | level off at 470 nodes and 85 to 93 listeners. No leak found |
| First load over a local server | five runs: one block of 2.9 to 3.9 s in the first frame, and before that a block of 0.7 to 3.8 s while the app is built |
| Second load in the same browser | no block over 0.3 s, because the browser keeps the compiled shaders |
| Bundle by area (minified / gzip) | `lipsync` 42.1 / 14.0 kB, `ui/studio` 35.0 / 9.1, `features` 32.8 / 10.5, `app` 32.6 / 11.2 (`copy.ts` alone 16.5), `audio` 18.0 / 6.6, `ui/user` 12.4 / 4.1 |
| Transfer of all scripts and styles | about 218 kB with gzip, against 4.3 MB for the avatar file on a host that compresses |

**Test value.** I broke 16 lines on purpose in a copy and ran the related unit tests. One change could not be applied and one had no effect. Of the other 14 the tests found 8: all in the call, the sound, the scheduler, the settings and the embed bridge. They missed 6: the eye guard while the face relaxes, the height and the camera distance of the avatar, and three calls in the frame loop of `container.ts` (caption, scene change, resolution). This is a small sample that I chose by hand, not a score. The browser probes and the picture comparison would probably find some of these; I did not run them on the broken copies.

## 3. Findings

### What a visitor or the owner notices

| ID | Evidence | Effect | Change | Cost, risk |
|---|---|---|---|---|
| B-01 | `features/scene-controller.ts#SceneController.onLoaded` puts the avatar into the scene, and the next frame compiles all programs and waits for them. Measured: the time sits in one three.js function, `onFirstUse` | On a first visit the page is frozen for about 3 s. A click in that time is answered late | `renderer.compileAsync(avatar.root, camera, scene)` before the avatar is shown. Prototype: compiling takes 0.45 to 0.49 s without a block, the longest block is 0.90 to 0.93 s (three runs). I did not find out what the rest is. After the wait the load number must be checked again (`#SceneController.show`) | S, low. Picture comparison needed |
| B-02 | `audio/audio-engine.ts#AudioEngine.unlock` runs only when somebody claims the output, and the claim of a call stays open. Nobody listens to `statechange`. Measured: after `suspend()` the page says "Speaking" for as long as I waited (8 s), 0 microphone chunks are sent, the next answer is silent, a click changes nothing. After `resume()` everything goes on | A phone call, a lost sound device or a sleeping computer can cause this. End and Start would repair it, but nothing tells the visitor | Listen to `statechange`. During a call try `resume()` at once and at the next click or key. After 10 s without success end the call with an error code | M, low |
| B-03 | `audio/raw-wss-client.ts#RawWssClient` notices a lost connection only by `onclose`. It measures neither pings nor silence (read) | When a network dies without a close message, "Your turn" stays until the browser gives up | No message for N seconds means: reconnect. N depends on the real pace of the pings, so B-04 comes first | S, medium: a wrong N cuts good calls |
| B-04 | `types/audio.ts` and `features/voice-session.ts` follow documents and a scripted server. Open: does `is_final` come, which ids belong to one answer, how do numbers and words split over chunks arrive | Every rule for these cases is a guess, and a fault from a real call cannot be repeated | A recorder at the socket (section 5) and a player that sends the file through the real `RawWssClient` | M, privacy |
| B-05 | `ui/webgl-fallback.ts#isWebGLAvailable` creates a WebGL context only to ask whether one can be created. Measured: 0.19 to 0.32 s | A part of the first block | Try to build the renderer and show the fallback when that throws | S, low |

### What slows down the next change

| ID | Evidence | Effect | Change | Cost, risk |
|---|---|---|---|---|
| B-06 | `lipsync/face-controller.ts#FaceController` still does letters, frames, previews, overrides and the state machine. The track registry (`#FaceController.registerTrackSource`, `startTrack`, `feedTrack`, `stopTrack`) has no caller outside the class and its tests, but section 6 of `ARCHITECTURE.md` tells people to use it | A new lip-sync engine starts in the largest class, and the written recipe leads to a dead end | Delete the registry, then move letters, frames and preview into three modules. Only `FaceController` keeps the driver | M, medium. The missing eye test comes first |
| B-07 | `app/store/settings-store.ts#SettingsStore.getEffective` takes any string; 54 uses outside the store. `app/store/legacy-bridge.ts` still writes seven old keys at each change, because `lipsync/viseme-overrides.ts#loadVisemeOverrides` reads one of them | A typing error compiles. One slider step is 8 writes | One table with type, default and check per setting. `FaceController` gets the overrides handed in, then the bridge goes | M, medium: real user data |
| B-08 | `SettingsStore.setUser` refuses a locked key without telling the caller. `ui/studio/panels/scene-panel.ts` and `features/scene-preset-controller.ts#ScenePresetController.onThemeChange` then change the scene all the same (read) | A lock stops the saving, not the change | `set()` returns false and the caller stops | S, inside B-07 |
| B-09 | `app/container.ts#createApp`: 57 imports, about 370 lines, some 35 steps of teardown by hand. 11 of the 38 code commits of v1.3 changed it, 12 changed `copy.ts` | Every feature meets every other one here. A forgotten step is a leak, and packages cannot run in parallel | `Scope`: whoever creates something registers its end. Presentation mode, avatar messages and the frame loop become three small modules | M, medium |
| B-10 | The seven Studio panels are in the bundle of every visitor. In a production build Compare and the A2F panel cannot work, because the CSP allows no A2F server (`vite.config.ts`). About 460 of 1622 lines in `style.css` belong to the Studio | 9 kB with gzip is no reason by itself. The missing border is: visitor code can depend on the Studio, and a customer gets it too | Load the Studio by `import()`, with a style file of its own | M, medium |
| B-11 | `features/animation-controller.ts` sets the emotion when the **text** arrives, not when the answer is heard. `features/client-tools.ts` repeats the list of emotions by hand. `features/last-turn-buffer.ts` stores a text that nobody reads | With two queued answers the face shows the mood of the second during the first | Set the emotion when an answer begins to be heard (`app/app-types.ts#Answer` exists already). One list for type, profile and tool | S, low. A visible change of timing |
| B-12 | Dead code: 11 methods without any caller, among them `AudioEngine.setVolume`, `VisemeOverride` methods, `TelemetryManager.recordJitterEvent`; storage functions in `lipsync/calibration.ts` that only tests call; `audio/agent-config.ts` with `clientEvents`, `systemRole` and `inputAudioFormat`, which nobody reads. The setting `animationSource` has no effect on live speech, because `SpeechOutput` chooses by the data | Reading cost, and settings that promise something | Delete with the package that opens the file | S, low |

### Plug-in, security, release

| ID | Evidence | Effect | Change | Cost, risk |
|---|---|---|---|---|
| B-13 | `prod/embed-bridge.ts#EmbedBridge` works, but no guide for a host page exists. A customer has to find the `parent_origin` parameter and the messages in `SECURITY.md` and `ARCHITECTURE.md`. The frame shows the whole page with settings and Studio. Errors come as a code or as a sentence, states only in four values, there is no version number, and the host cannot offer tools to the agent | "Put it on your page" is a small project for the customer | Small loader file, `?ui=embed` without settings and Studio, one form for errors (`{ code, message }`), version in `avatar:ready`, `voice:session` for the host, a guide with an example page | M, low. Old message names stay |
| B-14 | `EmbedBridge` accepts the parent that the address names (`parent_origin`). The CSP is a `<meta>` tag, and browsers ignore `frame-ancestors` there | Any page can frame the app, start calls at the owner's cost when an agent id is built in, and read the transcript | Allowed parents fixed at build time; when that list exists, the address may only narrow it. `frame-ancestors` as a header where the host allows it. The allowlist in the ElevenLabs dashboard stays the real protection | S, low |
| B-15 | `.github/workflows/ci.yml` does not build or open the public build, has no size limit, and has not run since v1.3. There is no release tag and no deploy step | The build that visitors would get is the one that CI does not check | Public build plus smoke, size limits (JS with gzip, CSS), later a manual deploy job | S, low |
| B-16 | The 43 probes, the picture comparison and the interface comparison live only in the scratch folder. The repo has a smaller `scripts/smoke/run.mjs` | With the folder the proof of v1.3 is gone | Move the probes to `scripts/acceptance/`, with one shared scripted agent. The picture comparison stays a local tool, because it needs a graphics card | M, low |

## 4. What an extension costs today

| Extension | Files | Where it hurts |
|---|---|---|
| Second avatar | about 8 | `avatar/avatars.ts` has a description, but `SceneController` names `DEFAULT_AVATAR` directly. Framing is a fixed share of the height, part names are one fixed list, `scene/materials.ts` guesses by mesh names, and the mouth values are tuned for this one face. No setting and no link between avatar, voice and agent |
| Second voice provider | 3 to 5 | Good: one new file, one line in `container.ts`, the CSP host. Its address or id needs a setting |
| New spoken language | 8 to 9 | `language === 'pl' ? … : …` in `g2p/phoneme-merge.ts` and `g2p/number-words.ts`, a union in `g2p/language.ts` and `lipsync-engine.ts`, a special case in `FaceController`, panel, copy. The language is chosen by hand, not taken from the call |
| Language of the interface | `copy.ts` and at least one file more | 45 files call `t()`; `features/scene-presets.ts` reads its texts when the module loads |
| New emotion | 2, and the dashboard | Only that the list exists twice (B-11) |
| New panel | 3 | Good: panel, `container.ts`, `copy.ts` |
| New lip-sync engine that uses letters | 5 | All of it meets in `FaceController.onAudioChunk` (B-06) |
| New kind of mouth data | 4 or more | `types/avatar.ts`, `speech-output.ts`, `FaceController`, the new source |
| Agent tool | 2, and the dashboard | Good |
| Plug-in on a customer page | no code, but no guide either | B-13, B-14 |

`voice-session.ts` (391 lines) is long but has one job, and its tests found both faults that I planted in it. **Do not split it.** `style.css` is ordered and uses tokens; split only the Studio part, together with B-10.

## 5. The known candidates

| Candidate | Verdict | Reason |
|---|---|---|
| Agent configuration as code (ROB-04) | Keep, small, owner first | The client has a tool that works only if the dashboard holds the same name and arguments. A file `agent_configs/avatar.json` and a test against `client-tools.ts` close this gap. Pushing stays a manual step of the owner |
| Recorder and player | **Keep, high** | B-04. It records incoming messages only, never the microphone. Off by default, Studio only, not in the public build, saved as a local file. Sound of the agent can be left out. A file enters the repo only after the owner has read it |
| three.js r188 | Reject for v1.4 | The v1.3 report lists five lighting changes that alter the look and 11 kB more. No finding here needs it. Security news or a needed feature would change that |
| Resume a suspended audio context | **Keep, high** | B-02, measured |
| Dead `L:\tmp\…` paths in committed plans | Keep, S | 30 lines in 25 files under `.planning`. The plans are history, so one note in `.planning/README.md` is enough; replace only paths in instructions that are still open |
| `docs/5` recommends KTX2 | Keep, S | `docs/5-shaders-and-realism.md` contradicts `docs/1`, which says that the app ships no decoder |
| Stored light theme against the scene choice | Keep, S, inside B-07 | A theme brings its scene only until the visitor has once chosen a scene. `scenePresetManual` then stays true, and only an import or cleared storage undoes it. The rule is sensible, but it needs an entry "Follow the theme" |
| One form for embed errors | Keep, inside B-13 | A code for calls, a sentence for the avatar |
| Text ids for captions without letters | Defer | `types/audio.ts` declares ids that the client drops. This matters only for answers without letters, and nobody has seen one from the real agent. The recorder decides |
| Sequence behaviour of `transcript:agent` | Keep, S | B-11. Captions no longer use it. What is left is the emotion, and it belongs to the heard answer |

## 6. Ranking

| Rank | Finding | Gain | Cost | Why here |
|---|---|---|---|---|
| 1 | B-01, B-05 first frame | high, every new visitor | S | Best gain per line |
| 2 | B-16 probes into the repo | high, every later change | M | It gets lost otherwise |
| 3 | B-02 suspended sound | high when it happens; costs money | M | The last known way in which a call hangs |
| 4 | B-04 recorder and player | high, settles open questions | M | B-03 and the text ids wait for it |
| 5 | B-13, B-14 plug-in | high **if** a customer page is a goal | M | The only item here that opens a new use |
| 6 | B-06, B-11, B-12 face layer | medium | M | Needed before a new engine or language |
| 7 | B-07, B-08 settings | medium | M | Also needed for a choice of avatars |
| 8 | B-15 CI and release | medium | S | Needed before a public address |
| 9 | B-09, B-10 composition root, lazy Studio | medium | M to L | Makes parallel work possible |
| 10 | B-03 silent connection | medium | S | After the recording |

## 7. Work packages

Packages of one wave share no file (checked by script; `+` marks a new file). The list of a later wave is a forecast.

**Wave 1, five packages in parallel**

- **P1 First frame** (B-01, B-05), S. Check: no block over 1.5 s on a first load; picture identical. Files: `src/features/scene-controller.ts`, `src/core/renderer.ts`, `src/ui/webgl-fallback.ts`, `src/main.ts`, `tests/scene-controller-loading.test.ts`, +`tests/webgl-fallback.test.ts`
- **P2 Call survives lost sound** (B-02), M. Check: a new probe suspends the context in the middle of an answer. Files: `src/audio/audio-engine.ts`, `src/features/speech-output.ts`, `src/features/voice-session.ts`, `tests/audio-engine.test.ts`, `tests/speech-output.test.ts`, `tests/voice-session.test.ts`
- **P3 Probes and CI** (B-15, B-16), M. Check: the same 43 results from the repo; CI green on Linux. Files: `scripts/smoke/run.mjs`, `scripts/smoke/mock-agent.mjs`, +`scripts/acceptance/run.mjs`, `package.json`, `.github/workflows/ci.yml`, `CONTRIBUTING.md`
- **P4 Recorder and player** (B-04), M. Check: a recorded scripted call gives the same events when it is played. Files: +`src/audio/session-recorder.ts`, `src/audio/raw-wss-client.ts`, `src/audio/elevenlabs-backend.ts`, `src/ui/studio/panels/session-panel.ts`, `src/app/app-types.ts`, `src/app/container.ts`, `src/app/copy.ts`, +`tests/session-recorder.test.ts`, +`tests/session-replay.test.ts`
- **P5 Face layer** (B-06, B-11, the face part of B-12), M to L. Check: picture identical, all face tests unchanged except those of the registry. Files: `src/lipsync/face-controller.ts`, +`src/lipsync/viseme-track.ts`, +`src/lipsync/frames-track.ts`, +`src/lipsync/pose-preview.ts`, `src/lipsync/animation-sources.ts`, `src/lipsync/calibration.ts`, `src/lipsync/viseme-overrides.ts`, `src/types/avatar.ts`, `src/features/animation-controller.ts`, `src/features/client-tools.ts`, `src/features/last-turn-buffer.ts`, `src/realism/emotion-layer.ts`, `ARCHITECTURE.md`, `docs/5-shaders-and-realism.md`, and their tests

P5 owns `ARCHITECTURE.md` in this wave; the others hand their sentences to the integrator. P2 and P4 need no new bus event.

**Later waves, each alone, because all of them meet in `container.ts` and `copy.ts`**

- **P6 Settings** (B-07, B-08, "Follow the theme"), M: `src/app/store/*`, the panels and controllers that read settings, `src/app/container.ts`. After P5. Test with stored entries of today and of v1.0.
- **P7 Plug-in** (B-13, B-14), M: `src/prod/embed-bridge.ts`, `src/features/conversation-controller.ts`, `src/app/container.ts`, `src/app/copy.ts`, +`public/embed.js`, a new guide in `docs/`, `SECURITY.md`. After P4. **If a customer page is the goal, do P7 before P6.** It only hides the Studio; P8 then takes it out of the download.
- **P8 Composition root and lazy Studio** (B-09, B-10), L: `src/app/container.ts`, +`src/app/scope.ts`, `src/ui/studio/*`, `src/style.css`, +`src/ui/studio/studio.css`. Last, because it moves what the others edit.
- **P9 Silent connection** (B-03), S: `src/audio/raw-wss-client.ts`. After a real recording.

A sensible stopping point is after wave 1.

## 8. Rejected

| Idea | Why not |
|---|---|
| Work on frame speed or memory | 1.2 ms of 16.7 ms, and no growth over 60 answers and 20 calls |
| Smaller scripts as a goal of their own | 218 kB against 4.3 MB for the avatar. The avatar file is an owner decision (D-04) |
| Splitting `voice-session.ts` or all of `style.css` | One job each. A split would only add files |
| A table of languages now | No third language is named. The first real one should shape it; P5 clears the way |
| A general description for several avatars now | One avatar exists. With a second file in hand the needed fields are visible at once |
| UI framework, state library, dependency injection, monorepo | As in v1.3. No new reason |
| Creating the audio context later | It takes 0.13 to 0.59 s at the start, but clock, microphone and volume need it. Look at it again after P1 |

## 9. For the owner

1. **One real call of 2 to 3 minutes** with the recorder (about $0.25), and permission to keep an edited file as a test.
2. Is a plug-in for customer pages a goal of v1.4? This decides the place of P7. If yes: which domains may embed it?
3. The ElevenLabs dashboard: allowlist, limits, and the tool `set_emotion`. May the agent configuration live in the repo?
4. A push of the branch, so that CI runs on Linux for the first time since v1.3.
5. A public address, and whether a release gets a version number and a tag.
6. Still open from v1.3: the visual options (D-09) and the voice of the demo (D-10).

## 10. Not verified

- No real agent, microphone, telephone, Safari or Firefox. That a phone call or sleep suspends the sound is known behaviour of browsers; I caused it by a call to `suspend()`.
- The 3 s of B-01 come from one computer with Direct3D and an empty shader cache, and headless Chrome. Other systems will differ. The prototype was not checked for an identical picture.
- B-03, B-08 and B-14 were read, not run. Playwright's offline switch does not reach a scripted WebSocket, so it could not test B-03.
- Memory was measured in JavaScript only, not on the graphics card, and over about two minutes of dense use, not over hours.
- The file counts in section 4 come from reading. I did not build the extensions.
