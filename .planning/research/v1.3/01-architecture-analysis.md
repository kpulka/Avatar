# v1.3 research 01: architecture analysis

Read at commit `e0075ce`, branch `implement/v1.1-refactor`. No product file was changed.

**How to read the references.** A path without a top folder is under `src/`. "Executed" means I ran the real modules (fakes only for the browser and the server) and saw the result. "Prototype" means a patched copy in the scratch folder that passes the existing tests, except where a test pins the bug. Package IDs (`AP-..`) are defined in section 7. Effort is a judgement: S = a few small edits, M = several files or one new module, L = a structural change.

## 1. Verdict in 10 lines

1. The foundation is good: layer gate, event bus, audio clock, single writer of the face, pure timing functions. Nothing here needs a rewrite.
2. The weak point is ownership, not file size. The state of a conversation is written from 12 places, and sound is started from 6 places and stopped from 10. Most of the serious bugs trace back to this.
3. Four P1 bugs, all reproduced by execution: endless redial after the agent hangs up, speech that continues after Interrupt, a session state that sticks, and swapped labels in the blind A/B test.
4. Small fixes for three of the four P1 bugs and for three P2 bugs are prototyped. Nine existing tests must change, because they pin wrong behaviour or use a message the server never sends.
5. ROB-03, ROB-04 and ROB-05 are ticked "Complete" but do not exist in the code.
6. 855 green tests missed all this because their fakes repeat our own assumptions. A browser smoke check (AP-08) belongs in the first wave. A working proof takes about 30 s and sees the jaw move without a hook in the product.
7. New structure is limited to two owners (`SpeechOutput`, `VoiceSession`), an avatar spec, a client-tool list, a typed settings table and a `Scope` for teardown. The router, the track registry, the legacy bridge and `speech-backend.ts` go away.
8. Nebius needs no client change: the LLM is chosen in the ElevenLabs agent configuration.
9. CPU cost is not a problem (32 us per frame). The avatar file and everything that changes how the avatar looks stay out of this plan and go to an owner branch (section 10).
10. The plan has 18 packages in 7 waves. Wave 3 is a sensible stopping point: every P1 and P2 bug is fixed by then. After that, cut AP-14 and AP-15 first.

## 2. What is good and must not be touched

| Keep | Evidence |
|---|---|
| Only `FaceController` writes face morphs | In `src/`, `applyWeight` is called only there and inside the driver itself (`avatar/face-driver.ts:47`) |
| Epochs in the audio engine: a late chunk of an old turn is refused | `audio/audio-engine.ts:43-47`, `:86-100` |
| The mouth follows the sound that is heard, not the sound that is queued | `lipsync/face-controller.ts:129-130`, `audio/audible-clock.ts` |
| Timing logic as pure functions with their own tests | `audio/alignment-normalize.ts`, `audio/alignment-rescale.ts`, `lipsync/g2p/phoneme-merge.ts`, `lipsync/a2f-parser.ts` |
| Gates as data: import layers, doc sync, zero handlers after dispose | `tests/layering-rules.ts:70-87`, `tests/architecture-doc.test.ts`, `tests/container.test.ts` |
| Events up, commands down; one failing handler does not stop the others | `app/events.ts`, `app/app-types.ts:146-156` |
| Panels as factories with `destroy()`, the `el()` helper, one copy file: no UI framework needed | `ui/studio/panel-registry.ts`, `ui/shared/dom.ts`, `app/copy.ts` |
| No allocation in the frame loop, with a test | `tests/hot-path-allocations.test.ts` |
| Settings blob `avatar_settings_v1` with user, studio and locks | `app/store/settings-schema.ts` (change the API, keep the format) |
| Lazy lexicon, separate `three` chunk, CSP in the build | `vite.config.ts:17`, `:40`, `lipsync/g2p/g2p-en.ts:54` |

## 3. Findings

### Bugs, P1

| ID | Type, effort | Evidence | Consequence | Proposed change |
|---|---|---|---|---|
| A-01 | bug, S | Only codes 1008 and 4xxx end a session (`audio/raw-wss-client.ts:98`); every other close reconnects (`:104`), and each new session gives the retry budget back (`:177`). Executed: after one Start, 12 agent hang-ups led to 13 conversations and 0 errors. | When the agent ends the call, the app calls it again, for ever. The microphone stays open and every call is billed. | Close code 1000 after the metadata means "the agent ended the call": stop the microphone and go idle. Give the retry budget back only after a connection has lasted 10 s. Prototype: 12 hang-ups, 1 conversation. AP-01 |
| A-02 | bug, S | Interrupt only stops the local sound (`features/conversation-controller.ts:172-177`). The next chunk takes the new epoch and plays (`audio/speech-backend.ts:100-106`). The event id is dropped (`audio/raw-wss-client.ts:110-116`, `:134-140`), and `types/audio.ts:25-30` declares a `reason` that the protocol does not have. Executed: 2 of 2 later chunks played. | The agent goes on speaking after the click (4.40 s measured in `02a`). A chunk that arrives late after a server interruption also plays. | The protocol has no client "interrupt" message, so the client drops the rest of the answer itself, by the turn rules in section 6. After a server interruption it drops audio with a lower event id, as the vendor SDK does. Prototype: 0 chunks, and the next answer plays, whether the server gives one id per answer or a new id per chunk. AP-01 |
| A-03 | bug, M | The backend writes the state in 11 places (`audio/speech-backend.ts:108`, `:144`, `:149`, `:164`, `:170`, `:205`, `:215`, `:227`, `:241`, `:348`, `:391`), the controller in one more (`features/conversation-controller.ts:176`). `app/app-types.ts:15` has no "connecting" or "reconnecting". The dock derives "a call is running" from it (`ui/user/conversation-dock.ts:65-73`). | Executed: "speaking" 60 s after a 0.5 s reply; still "listening" after the socket dropped; the demo shows "End conversation" without a call, and a demo during a call shows "Start conversation". There is no connect timeout. | One owner, `VoiceSession`, with a phase, a turn and a mute flag; demo speech never touches it. AP-12 |
| A-04 | bug, S | "Playing A" is always LIVE (`features/compare-controller.ts:213`) and "playing B" always A2F (`:260`), while the reveal uses the real order (`:143`, `ui/user/algorithm-switcher.ts:138-143`). The pause for the prediction also gives A2F away (`:188-190`). `tests/compare-controller.test.ts:340` pins the error. | When A2F plays first, the verdict of a blind test is assigned to the wrong engine. Existing blind results are not valid evidence for A2F-04. | Predict before the first sound and announce A and B by position. Prototype: both orders correct. AP-03 |

### Bugs, P2

| ID | Type, effort | Evidence | Consequence | Proposed change |
|---|---|---|---|---|
| A-05 | bug, S | `audio/alignment-rescale.ts:47-53` stretches every alignment to the detected sound, including leading and trailing spaces. Real timing already gives the pauses to spaces and punctuation. Executed on 40 chunks of 7 real clips (from report 02): letters move by 98 ms on average, 38 % of them by more than 80 ms. | Lips are late or early at sentence starts and pauses, although the server times were right. | Settled, rule A of report 02: keep the timing when the text covers 90 to 110 % of the chunk, otherwise scale the whole chunk. `detectSpeechBounds` loses its only caller and goes away. Prototype: 0 ms on the same clips; three tests pin the old rule. AP-02 |
| A-06 | bug, M | Any JSON object passes (`app/store/settings-schema.ts:183-194`). `app/store/settings-store.ts:149-171` then replaces everything, but controllers and panels keep their own copy (`features/animation-controller.ts:54-55`, `:157-161`, `ui/studio/panels/visemes-panel.ts:44`). | Executed: importing an unrelated file reports success and resets all settings. A valid import does not reach the face, and the next slider move overwrites it. | Reject a file without a known section; reload the page after a successful import. AP-04 |
| A-07 | bug, S | A stopped start is handed out again (`audio/speech-backend.ts:178`, `features/conversation-controller.ts:122`, `:149`). | Executed: start, stop, start during the microphone prompt ends with no call and no error. A second click on Start cancels silently. | One `AbortController` per run (AP-12). Trap: only clearing the promise opens the microphone twice and leaks one (`audio/mic-capture.ts:64-71`). |
| A-08 | bug, S | `audio/speech-backend.ts:63` is set in `:230-234` and never reset by a new session (`:190-216`). | A call started after a muted call sends nothing (0 chunks measured in `02a`). | Reset it at the start of a session and emit `voice:muted`. AP-01 |
| A-09 | bug, M | If building the audio graph fails after the prompt, `stop()` returns early (`audio/mic-capture.ts:69-101`, `:109`). A saved device is required exactly (`:10`). Nothing listens for a lost device. | Executed: the microphone stays on after an error. While a saved headset is missing, every Start fails until the user picks another device. | Release in one `finally`, retry once with the default device, handle `ended`. AP-06 |
| A-10 | bug, S | `audio/audio-engine.ts:57` applies the 80 ms prebuffer to every chunk, not only to the first. Executed: a chunk that arrives with 50 ms left gets a 30 ms gap. | Audible gaps on a jittery network. The Phase 6 verification claims an adaptive prebuffer that does not exist. | Prebuffer only when the queue is empty. Prototype: 0 ms, 8 of 8 tests unchanged. AP-02 |
| A-11 | bug, S | The end of an A2F clip is measured on the render clock (`lipsync/face-controller.ts:638-643`), the mouth on the audible clock. Blinking uses `ctx.currentTime` (`:163`), which stands still until the first click. | Executed: with 200 ms output latency a 1000 ms clip relaxes after 803 ms. The avatar does not blink at all before the first click (0 against 17 blinks per minute). | Use the audible clock for the end and a wall clock for blinking. AP-02 |
| A-12 | bug, S | The audio context is unlocked only by a call (`audio/speech-backend.ts:192`). | Demo phrase, `avatar:say` and compare queue sound that nobody hears while the face stays in SPEAKING. | `SpeechOutput.claim()` unlocks it for every owner. AP-10 |
| A-13 | bug, M | The last turn is cleared on "listening" (`features/last-turn-buffer.ts:63-65`), and the button is re-evaluated only on `voice:state` (`ui/user/algorithm-switcher.ts:224-226`). | Compare is in practice only reachable after the call has ended, and the button can stay disabled although a comparison is possible. | Re-evaluate when the face is idle (AP-03). Move the clear rule together with the new turn state (AP-12), never separately. |
| A-14 | bug, S | The driver lists raw morph names (`avatar/face-driver.ts:21`, `:68-70`), the face controller expects normalised ones (`lipsync/face-controller.ts:137`). | Executed: a rig with alias names passes validation and does not move (jaw 0.000 instead of 0.550). | Return normalised names. AP-07 |
| A-15 | bug, S | User panels share one container (`app/container.ts:250-252`), and the error view replaces its whole content (`ui/studio/panel-registry.ts:55-65`, `:109`). | One panel that throws removes the dock and the captions; the error box stays after a successful retry. | One wrapper element per panel. AP-05 |
| A-16 | bug, S | `ui/user/algorithm-switcher.ts:58-84` calls the local A2F server on every page load. | Every production visitor gets CSP errors in the console (seen in a real browser). In dev the page probes localhost. | The panel moves to the Studio (plan 22-01), so the probe runs only while its tab is open. |
| A-17 | bug, S | Absolute asset paths (`features/scene-controller.ts:73`, `features/animation-controller.ts:23`) and no `base` in `vite.config.ts`. The Draco decoder comes from a host that our CSP blocks (`avatar/meta-person-loader.ts:15`). | On a GitHub Pages sub-path the avatar is not found and the app silently shows the demo head. Draco files never load in production. | Use `import.meta.env.BASE_URL`; ship the decoder or remove the promise. AP-07 |
| A-18 | bug, S | The chest is searched as `Avatar_Torso` (`features/scene-controller.ts:141-142`), a name the shipped avatar does not have. The whole body is passed as the "head" (`realism/head-micro-movements.ts:83-86`). | The avatar never breathes, and its small head movements turn the whole body. | The fix changes how the avatar looks: owner branch. AP-07 resolves the parts once and keeps today's movement. |
| A-19 | bug, S | Each write stores the complete state, defaults included (`app/store/settings-store.ts:179-198`). | Executed: after one volume change this user is frozen on today's agent id, A2F address, engine and calibration; later defaults never arrive. | Store only what differs from the defaults, and always store a locked key. Prototype: 12 lines, 26 of 26 tests unchanged, old saves still load. AP-04 |
| A-20 | bug, S | `audio/pcm-resampler.ts:9-32` interpolates without a low-pass filter. Capture runs on the main thread with 4096 samples (`audio/mic-capture.ts:77-78`). | Executed: 10 and 14 kHz pass at 0 dB and fold into the speech band. A slow frame can drop microphone audio. | Low-pass filter (AP-06), then an AudioWorklet (AP-11). |

### Bugs, P3

| ID | Effort | Evidence | Consequence and change |
|---|---|---|---|
| A-21 | S | `lipsync/face-controller.ts:749-757`, `realism/emotion-layer.ts:109-139` | Easing is applied per frame, so its speed depends on the frame rate: a 400 ms cross-fade is 90 % done after 167, 133 or 83 ms at 30, 60 or 144 fps. Ease from a stored start pose and keep the 60 fps curve. AP-02 |
| A-22 | S | `features/scene-controller.ts:71-101` | The default avatar can finish loading after the file the user picked and replace it. Use a load token. AP-07 |
| A-23 | S | `app/container.ts:215`, `:354`, `features/scene-preset-controller.ts:150-156`, `ui/user/user-settings.ts:31-106`, `:133-137` | A stored light theme starts with the dark scene. The settings dialog shows the values from page load. Build the form when it opens. AP-05 |
| A-24 | S | `ui/studio/studio-shell.ts:187-191`, `app/ui-mode.ts:50-52`, `features/animation-controller.ts:106-113`, `ui/studio/panels/scene-panel.ts:79-83` | Closing the studio with X leaves studio mode on. `?studio=1` bypasses the lock. Locks stop the save, not the change. AP-05; `set()` returns false for a locked key in AP-15 |
| A-25 | M | `prod/embed-bridge.ts:187`, `:36-46`, `app/container.ts:356-358` | The host page never hears about errors, "ready" is sent before the avatar exists, and any page can name itself a trusted parent in the URL. AP-12 |
| A-26 | S | `lipsync/viseme-overrides.ts:148-159`, `lipsync/face-controller.ts:171`, `:213-219` | One `null` in stored overrides makes the constructor throw on every load; the face then never moves. Validate the entries. AP-02 |
| A-27 | S | `realism/emotion-layer.ts:81-95`, called for each reply in `features/animation-controller.ts:61` | Emotions match substrings: "unhappy" and "Venice" are both happy. Match whole words, then let the agent decide through `set_emotion`. AP-13 |
| A-28 | M | `lipsync/g2p/language.ts:15`, `lipsync/face-controller.ts:452-475`, `lipsync/g2p/phoneme-merge.ts:154-203` | Digits have no visemes, and a word split over two chunks gets wrong phonemes. Not planned until a recorded session shows how often this happens (section 9). |
| A-29 | S | `realism/gaze-saccades.ts:157-168`, `realism/anim-config.ts:93-100` | The eye covers only 41-53 % of a saccade and jumps back after 35-50 ms, a twitch instead of a new fixation. Keep the new target until the next saccade. A visible change: owner branch. |
| A-30 | S | `core/adaptive-resolution.ts:29`, `:51` | On a screen with a pixel ratio below 1, a low frame rate raises the resolution. AP-18 |
| A-31 | S | `audio/raw-wss-client.ts:67-71`, `:118-131`, `:43`, `:48`, `audio/speech-backend.ts:94-96` | Protocol leftovers: `contextual_update` is not a field of the init message; the pong is delayed on purpose (the SDK answers at once); a signed URL would be reused after it expires (15 minutes); `ulaw` audio is played as PCM noise. AP-01 |
| A-32 | S | `features/last-turn-buffer.ts:51-56` | Chunks with different sample rates share one rate, so a replay can have the wrong pitch. Start a new turn when the rate changes. AP-03 |
| A-33 | S | `scene/materials.ts:83` | A mesh named "eyebrow" gets the eyeball material. The shipped avatar has no such mesh. AP-18 |
| A-34 | S | `scene/environment.ts:50-59` | Dispose frees the texture but not the render target. AP-18 |
| A-35 | S | `app/container.ts:243`, `:294`, `core/camera.ts:15` | The user layer, the exit button, the orbit controls and the loaded avatar survive `dispose()`. This matters for a widget that is mounted twice. AP-16 |
| A-36 | S | `audio/agent-config.ts:18` | The public agent id is in the bundle, so any visitor talks at the owner's cost. I do not know whether the agent has an allow-list. Owner decision. AP-09 |

### Architecture

| ID | Severity, effort | Evidence | Consequence | Proposed change |
|---|---|---|---|---|
| A-37 | P1, M | Sound is started in 6 places (`audio/speech-backend.ts:106`, `:385`, `features/compare-controller.ts:219`, `:267`, `features/animation-controller.ts:230`, `:240`) and stopped in 10 (`audio/speech-backend.ts:142`, `:226`, `:239`, `features/conversation-controller.ts:173`, `:202`, `:211`, `features/compare-controller.ts:179`, `:215`, `:262`, `features/animation-controller.ts:316`). | Executed: the first live chunk during a comparison is stopped by the comparison it cancels. `feedFrames` or an engine change during a reply deletes the queued visemes (30 to 0, 26 to 0). The A2F demo has no run token (`features/animation-controller.ts:299-354`). | `SpeechOutput`: one object that owns playback; whoever wants to speak claims it. AP-10 |
| A-38 | P2, M | The `SpeechBackend` contract (`types/avatar.ts:19-32`) is not what the controller uses: it imports the concrete class (`features/conversation-controller.ts:7`, `:15`). Demo synthesis and sync diagnostics live in the same class (`audio/speech-backend.ts:346-396`). | A second provider or a network-free test must imitate the ElevenLabs class. | `VoiceBackend` reports facts only; the session and playback are ours. AP-12 |
| A-39 | P2, S | `client_tool_call` is requested (`audio/agent-config.ts:29`) and then ignored (`audio/raw-wss-client.ts:189-192`). | A tool that expects an answer gets none. Emotions by the agent cannot work. | Answer unknown tools with an error at once (AP-01), add a tool list (AP-13). |
| A-40 | P2, M | 26 reads use an untyped string key in 10 files. A write copies, validates and saves everything and calls every subscriber (`app/store/settings-store.ts:179-209`); the bridge adds seven more writes (`app/store/legacy-bridge.ts:32-39`). | Executed: one slider step is 8 `localStorage` writes. A typing error in a key compiles. | A table with one row per setting. AP-15 |
| A-41 | P2, M | `createApp` is one 339-line function (`app/container.ts:63-401`) with 32 manual teardown steps (`:362-399`). | Every feature is added in three places, and a forgotten step is a leak. The studio cannot be loaded on demand. | `Scope`: a resource registers its own teardown. AP-16 |
| A-42 | P2, L | `lipsync/face-controller.ts` does six jobs: viseme feeding `:411-514`, frames `:289-315` and `:576-643`, previews `:357-366`, `:527-546`, `:795-834`, overrides `:214-219`, `:322-351`, state machine `:657-793`, and a track registry `:138-160`, `:178-211` that no product code calls. It reads `localStorage` in its constructor (`:171`). | Each change to one track risks the others. The preview functions have no test. | Delete the registry, then extract the two tracks and the preview; the driver stays with `FaceController`. AP-14 |
| A-43 | P3, S | `lipsync/animation-router.ts:35` always returns visemes for a live turn, and the only caller always passes a live turn (`features/animation-controller.ts:87`). | The LIVE / A2F switch does nothing during a conversation, and the router has no function. | The switch moves to the Studio (plan 22-01). Delete the router: the payload decides the track. AP-10 |
| A-44 | P3, S | `AnimationService` has 17 methods (`app/app-types.ts:112-130`); the user layer calls 2. | Studio tools leak into the contract every panel sees. | The demos move to `StudioDemos` (AP-10). Preview and calibration move to a studio-only interface when the studio becomes lazy (AP-16). |
| A-45 | P3, S | No caller at all: `setVisemeOverride`, `clearVisemeOverride`, `clearAllVisemeOverrides`, `getVisemeOverridesRecord`, `getTargetEmotion`, `getDomElement`, `getGlContext`, `ClientToServerMsg`, `getA2fStats`, `recordJitterEvent`, `setControlsEnabled`, `notifyError`, `triggerInterruption`, `toggleLeft`, `AudioEngine.setVolume`, `services.lastTurn`, `AnimationService.demoSpeech`. Only tests call: `startTrack`, `feedTrack`, `stopTrack`, `setBlinkProvider`, `setCharMapper`, `fetchA2fStatus`, `rmsDiff`, `disposables`. | Reading cost and false seams. | Delete each one in the package that opens its file. `notifyError` and `triggerInterruption` get callers in AP-12 and AP-01. |
| A-46 | P3, S | One exception in the layer gate: `audio/a2f-backend.ts` imports the parser from `lipsync` (`tests/layering-rules.ts:94-103`). | The only upward import. | Move the file to `lipsync/`; AP-10 edits both importers anyway. |

### Performance, documents, developer experience

| ID | Type | Severity, effort | Evidence and consequence | Proposed change |
|---|---|---|---|---|
| A-47 | perf | P2, S | `public/models/avatar.glb` is 11.96 MB, and 4.32 MB on the wire where the host compresses `.glb` files, as GitHub Pages does (checked on a public site). The meshopt file of report 02b has 2.36 MB, 2.02 MB on the wire. My own comparison confirms it: same meshes, materials, bones and 84 targets, largest error 0.03 mm. | Not in this plan: the owner keeps the original file (`.planning/STATE.md:76`). Owner branch. |
| A-48 | perf | P3, S | The frame loop is healthy: 32 us per frame. Two thirds of it is `normalizeShapeName`, called for each weight (`avatar/face-driver.ts:52`). | Remember normalised names, about 11 us. AP-07 |
| A-49 | perf | P3, M | The studio is in the user bundle: 29.6 kB, 6.3 kB with gzip (15 % and 10 % of the app chunk). | Lazy chunk. AP-16 |
| A-50 | docs-truth | P2, S | ROB-03, ROB-04 and ROB-05 are ticked (`.planning/REQUIREMENTS.md:46-48`, `:224-226`). There is no signer, no agent configuration and no tool handling. The Phase 6 verification has no row for them, and `SECURITY.md:5-7` says the agent configuration is outside the repository. | Untick them; ROB-04 and ROB-05 return with AP-13. AP-09 |
| A-51 | docs-truth | P3, S | `ARCHITECTURE.md` cites lines. In my sample 13 of 26 no longer point at the right place, one month after verification. It still lists CI and the embed teardown as missing (`:90`, `:172`). | Cite file and symbol, and let the doc test check that the symbol exists. AP-09 |
| A-52 | docs-truth | P3, S | `vite.config.ts:36` says 154 kB for the app chunk (it is 197.8). The README says there is no Polish test (there is `tests/g2p-pl.test.ts`). | AP-07, AP-09 |
| A-53 | dx | P2, M | No check runs the app in a browser. Fakes hide protocol errors: `tests/raw-wss-client.test.ts:172-186` uses a message shape that does not exist. | `npm run smoke`. AP-08 |
| A-54 | dx | P3, S | 19 of the 49 `eslint-disable` lines are for `console.log`. 11 Polish lines without diacritics pass the language gate: `app/store/settings-store.ts:164` (visible to users), `audio/mic-capture.ts:85`, `app/container.ts:80` and 8 lines in 7 test files. | `console.debug` plus a word list in the gate. AP-00 |
| A-55 | dx | P3, M | Not tested: a successful `SpeechBackend.start()`, `features/animation-controller.ts`, `avatar/meta-person-loader.ts`, `runA2fDemo`, the preview API. `tests/poc-stress-harness.test.ts` never calls the real `runPocStress`. | Tests come with AP-07, AP-10, AP-12 and AP-14. |

## 4. Verdict on the 12 hypotheses

| # | Verdict | Reason |
|---|---|---|
| 1 | Confirmed | A-39, A-50. `signedUrl` exists only as a parameter nobody passes (`audio/raw-wss-client.ts:41-48`). |
| 2 | Confirmed, but less urgent than it looks | A-42. The class is large but tested and correct in its main job. Take the audio owner out first (AP-10); after that the split is mechanical: `VisemeTrack` and `FramesTrack` write into a map owned by `FaceController`, `PosePreview` holds the manual pose, and only `FaceController` has the driver. The 16 existing test files stay unchanged except the registry tests. |
| 3 | Confirmed, with corrected numbers | A-41: 339 lines and 32 teardown steps. `disposables()` (`app/events.ts:64-83`) is not the answer: it releases in creation order and only tests use it. `Scope` releases in reverse order and also handles results that arrive after dispose. |
| 4 | Confirmed, small gain | A-49: 6.3 kB with gzip is not a loading-time argument next to a 12 MB avatar. The reason to do it is the boundary: user code can then not depend on the studio. |
| 5 | Partly wrong | (a) Changing the LLM needs no client seam, it is server configuration. (b) A recorded clip is not a voice backend; it is one more owner of `SpeechOutput`. (c) Tests without a network need the `VoiceBackend` seam. So there are two seams, and only the second one is about providers. |
| 6 | Confirmed, and worse | A-06, A-19, A-40. The type problem is the smallest of the three. |
| 7 | Rejected as a performance problem | A complete miss costs 3 us per frame. The real defect is that the searched names do not exist (A-18). |
| 8 | Confirmed | A-20. The structure allows a worklet cleanly: `MicCapture.start(onChunk)` hides the source. Two conditions: the build must emit the worklet as a file of its own, because the CSP blocks `blob:` and `data:` scripts, and base64 moves to the ElevenLabs client. |
| 9 | Partly wrong | Only 19 of the 49 are for `console.log`. A logger module has no legal home, because `audio` and `lipsync` may not import `core`. `console.debug` gives the level for free. |
| 10 | Confirmed, larger | 11 lines instead of 2 (A-54). |
| 11 | Confirmed | A-53. Smallest useful layer: one script, one mock agent, eight checks, about 30 s. No screenshot comparison: random gaze and blinking make every frame different. |
| 12 | Confirmed | Section 5. The `viseme` / `frames` union is closed on purpose and should stay closed. |

## 5. Extension cost: files touched today and after the plan

| Extension | Today | Target | Where it happens after the plan |
|---|---|---|---|
| Second avatar | about 10 | 2 and the model | `avatar/avatars.ts`, `app/copy.ts` |
| New voice provider | 9-10 | 3 | new `audio/<name>-backend.ts`, `app/container.ts`, the CSP host in `vite.config.ts` |
| Other LLM (Nebius) | 0 | 0 | ElevenLabs "custom LLM" setting; from AP-13 a field in `agent_configs/` |
| Agent tool | 8-9 | 2 | `features/client-tools.ts`, `agent_configs/avatar.json` |
| Animation source with a known payload | 8-9 | 2 | a caller that claims `SpeechOutput`, and its UI control |
| Studio panel | 3-5 | 3 | the panel, `ui/studio/index.ts`, `app/copy.ts` |
| User-layer widget | 4 | 3-4 | the widget, `app/container.ts`, `app/copy.ts` |
| Scene preset | 4 | 2 | `features/scene-presets.ts`, `app/copy.ts` (today also `features/scene-preset-controller.ts:93` and `:152`) |
| Saved setting | 5-7 | 2 | one row in the settings table, its UI control |
| Bus event | 4 | 4 | unchanged; the doc test asks for the catalog row on purpose |
| UI language | `app/copy.ts` and about 17 files | not planned | texts are read when a module loads; worth it only when the owner names a second language |

## 6. Target architecture

### Data flow

```
microphone -> MicCapture -> VoiceSession -> VoiceBackend.sendMic -> server
server -> VoiceBackend -> audio / interrupted / text / toolCall / ended -> VoiceSession
VoiceSession -> SpeechOutput.claim('live') -> AudioEngine (sound) + FaceController (mouth), one start time
demo, compare, studio -> SpeechOutput.claim(owner)                  never through the session
VoiceSession -> event voice:session {phase, turn, muted} -> dock, chip, banner, telemetry, embed host
```

### Module map: what moves, what is new, what goes away

| Module | Origin |
|---|---|
| `types/voice.ts` | new; replaces `SpeechBackend` in `types/avatar.ts:19-32` |
| `features/speech-output.ts` | new; takes over all 6 `playChunk` and 10 `hardStop` calls |
| `features/voice-session.ts` | new; takes over the 12 state writers |
| `features/conversation-controller.ts` | stays as a thin adapter between the session, the bus and the embed host |
| `audio/elevenlabs-backend.ts` | the protocol part of `audio/speech-backend.ts`; `audio/raw-wss-client.ts` stays as the socket |
| `audio/sync-diagnostics.ts` | the alignment log from `audio/speech-backend.ts:261-341` |
| `features/studio-demos.ts` | demo sentence, A2F demo and stress run from `audio/speech-backend.ts:346-396`, `features/animation-controller.ts:123-143` and `:216-354`, `features/conversation-controller.ts:191-218` |
| `features/client-tools.ts` | new; `set_emotion` is the first entry |
| `avatar/avatars.ts` | new; one row per avatar |
| `lipsync/viseme-track.ts`, `lipsync/frames-track.ts`, `lipsync/pose-preview.ts` | extracted from `lipsync/face-controller.ts` |
| `lipsync/a2f-backend.ts` | moved from `audio/`; the only layering exception disappears |
| `app/store/settings-table.ts`, `app/scope.ts` | new |
| `ui/studio/panels/compare-panel.ts` | moved from `ui/user/algorithm-switcher.ts` by plan 22-01: compare and the LIVE / A2F switch |
| `ui/studio/index.ts` | new; the lazy entry with the shell and the seven panels |
| `ui/shared/panel-registry.ts` | moved from `ui/studio/`; the user layer uses it too |
| **Deleted** | `audio/speech-backend.ts`, `lipsync/animation-router.ts`, `app/store/legacy-bridge.ts`, the track registry, the unused methods of A-45 |

### The seams

Each one was written as a small prototype, type-checked with the project's strict flags and run against the real `AudioEngine` and `FaceController`. The line counts are those of the prototypes.

| Seam | Lines | Concrete users | Deliberately left out |
|---|---|---|---|
| `SpeechOutput` | 103 | live reply, demo sentence, A/B compare, A2F demo; next: the recorded clip on GitHub Pages, streaming A2F | mixing two voices, priorities |
| `VoiceSession` and `VoiceBackend` | 195 and 40 | ElevenLabs, the test fake | a provider registry or a provider setting. Nobody has named a second voice provider yet, so the reason for this seam is state ownership and testing |
| `ClientTool` | 4 | `set_emotion`; later gestures and UI tools | a plugin system |
| `AvatarSpec`, `AvatarRig` | 20 | the shipped avatar, the demo head, more avatars; the named bones are what gestures will need | a gesture layer: the GLB has a full skeleton but no animation clip |
| Settings table | 90 | the 13 files that use settings | cross-tab sync |
| `Scope` | 29 | all of `createApp`, the widget (unmount), the lazy studio | a dependency-injection container |

```ts
// types/voice.ts
type SessionPhase = 'off' | 'mic-prompt' | 'connecting' | 'live' | 'reconnecting';
type Turn = 'user' | 'thinking' | 'agent';
interface SessionState { phase: SessionPhase; turn: Turn; muted: boolean }
type VoiceErrorCode = 'mic-denied' | 'mic-missing' | 'unreachable' | 'rejected';
interface VoiceBackendEvents {                       // facts only: no playback, no face, no UI
  ready(): void;
  audio(chunk: { pcm: Uint8Array; sampleRate: number; alignment: CharAlignment | null; eventId: number; isLast: boolean }): void;
  interrupted(eventId: number): void;                // audio with a lower event id is stale from now on
  replyDone(): void;                                 // the whole answer has been sent (optional event, next to isLast)
  userText(text: string): void;
  userSpeaking(): void;
  agentText(text: string, isCorrection: boolean): void;
  toolCall(call: { id: string; name: string; args: unknown; expectsResult: boolean }): void;
  reconnecting(): void;
  ended(reason: 'agent' | VoiceErrorCode): void;
}
interface VoiceBackend {
  readonly inputSampleRate: number;
  connect(events: VoiceBackendEvents, signal: AbortSignal): void;   // abort closes it, no event follows
  sendMic(pcm: Int16Array): void;
  sendToolResult(id: string, result: string, isError: boolean): void;
}
interface ClientTool { name: string; run(args: unknown): string | Promise<string> }

// features/speech-output.ts - the only caller of playChunk and hardStop
type SpeechOwner = 'live' | 'demo' | 'compare' | 'studio';
type Mouth = { alignment: CharAlignment } | { clip: FramesClip };   // the payload selects the face track
interface Playback { readonly active: boolean; play(pcm: Uint8Array, sampleRate: number, mouth: Mouth | null): void; cancel(): void }
class SpeechOutput {
  constructor(engine: AudioEngine, face: () => SpeechFace | null, audibleNowSec: () => number);
  owner(): SpeechOwner | null;
  claim(owner: SpeechOwner, hooks?: { drained?(): void; cancelled?(): void }): Playback;   // ends the previous owner, unlocks the audio
}

// features/voice-session.ts - the only writer of SessionState; one AbortController per run
class VoiceSession { start(): Promise<void>; stop(): void; setMuted(muted: boolean): void; skip(): void; getState(): Readonly<SessionState> }

// avatar/avatars.ts
type RigPart = 'head' | 'neck' | 'chest' | 'leftEye' | 'rightEye';   // on the main line they resolve to the objects that move today
interface AvatarSpec { id: string; url: string; parts?: Partial<Record<RigPart, string>>; eyeRestPitchRad?: number }
interface AvatarRig { root: THREE.Object3D; parts: Partial<Record<RigPart, THREE.Object3D>>; faceY: number; face: FaceDriver }

// app/store - one row per setting; type, default, scope and validation in one place
const SETTINGS = { volume: setting<number>('user', 1, numberIn(0, 1)) /* ... */ };
get<K extends SettingKey>(key: K): Settings[K];
set<K extends SettingKey>(key: K, value: Settings[K]): boolean;      // false = locked or invalid, so the caller does not apply it
onChange(keys: readonly SettingKey[], run: (key: SettingKey) => void): () => void;

// app/scope.ts - released in reverse order; a cleanup added after dispose runs at once
class Scope { add(cleanup: () => void): void; own<T extends { dispose(): void }>(x: T): T; child(): Scope; dispose(): void }
```

**Turn rules (settled).** One answer, from its first chunk to its end:
1. It is over when the queue has been heard and either its last chunk was seen (`is_final`, `agent_response_complete`) or 300 ms passed without a new chunk.
2. Skip stops the sound and drops the rest of the answer until `is_final`, `agent_response_complete`, the next `user_transcript`, or 2 s without a chunk. If the last chunk is already here, nothing is left to drop and the next answer plays at once. Event ids are not compared, because no document says which ids belong to one answer.
3. After a server interruption, audio with a lower event id is dropped. An equal id is live.

What the prototype runs showed: no sound after Skip and the next answer plays, with one id per answer and with a new id per chunk; the turn is handed over by rule 1 with and without the flag, even when the flag comes on an empty chunk; an unknown tool gets an error result; an agent hang-up closes the microphone and lets the last sentence finish; start, stop, start leaves exactly one open microphone; a comparison without timers is heard to the end in both orders; a live chunk during a comparison survives; 101 changes to a setting cause 1 write. The settings store writes the same v1 blob, which today's reader accepts.

### Rules that keep it this way (each a small test)

1. Only `features/speech-output.ts` calls `playChunk` and `hardStop`.
2. Only `features/voice-session.ts` changes `SessionState`.
3. Only `lipsync/face-controller.ts` holds a `FaceDriver`.
4. No static import path leads from `main.ts` into `ui/studio/`.

### Traps for whoever implements this

- The clear rule of the last-turn buffer and the new "your turn" state must land together, otherwise compare loses its audio.
- The live claim stays open across replies (tool answer, then the real answer). Only an interruption or the end of the session cancels it.
- `app/container.ts:261-268` opens and closes the shell on a store notification. With key filters it must listen to `uiMode`.
- `ui/studio/studio-shell.ts:214-217` destroys every panel, including those of the user layer. This must change before the shell becomes lazy.
- The worklet must be emitted as a file: import it with `?worker&url` (tested in 02b). `new URL()` turns a small file into a `data:` address, and the CSP blocks those.
- After AP-09 the doc test checks symbols. In wave 1 only AP-09 may edit `ARCHITECTURE.md`, so the other packages must not rename a symbol it cites.
- The studio destroys a panel when its tab closes. The compare panel must therefore cancel a running comparison in `destroy()`.
- A package that adds, removes or moves a bus event must edit the event catalog in `ARCHITECTURE.md` in the same commit. Such packages cannot run in parallel.

## 7. Work packages

Base check for every package, called **gates** below:
`npm run typecheck && npm run lint && npm run format:check && npx vitest run --dir tests tests/layering.test.ts tests/architecture-doc.test.ts tests/language.test.ts`

"Tests" means `npx vitest run --dir tests <listed files>`. The machine is slow, so the full `npm run verify` runs once per wave, by the integrator. "Smoke" means `npm run build && npm run smoke` and exists from AP-08 on. A script checked the file lists: every path exists or is marked `+` (new) or `-` (removed), every importer of a removed file is in the list, and **no two packages in one wave share a file**, except AP-01 and AP-02. For AP-10 and later the lists are a forecast; whoever plans the phase should run the check again.

| Wave | Packages | Can run in parallel |
|---|---|---|
| 0 | AP-00 | alone; it edits files that AP-01 to AP-07 need |
| 1 | AP-01, 02, 03, 04, 05, 06, 07, 08, 09, 18 | all ten, except that AP-02 follows AP-01, because both edit `audio/speech-backend.ts` |
| 2 | AP-10, AP-11 | both |
| 3 | AP-12 | alone |
| 4 | AP-13, AP-14 | both |
| 5 | AP-15 | alone |
| 6 | AP-16 | alone |

How these packages became Phases 19 to 22 is decided in `03-lead-audit.md`, section 4; where the two differ, that file counts. Small enough for a small-task agent (at most 5 files): AP-03, AP-04, AP-06, AP-11. No package changes the 3D picture on purpose, so none needs a person to judge it; those changes are in the owner branch (section 10). AP-17 (a smaller avatar file) left the plan, and its number stays unused.

### AP-00 Preparation

- **Goal:** A-54. Replace `console.log` by `console.debug` and allow it in ESLint, translate the 11 Polish lines, add a word list to the language gate.
- **Wave 0**, effort M, depends on nothing. **Oracle:** test. **Verify:** gates + full `npm test` once, because every other package starts from here.
- **Risk:** Low. Chrome shows `console.debug` only when the level "Verbose" is on.
- **Gain:** `eslint-disable` lines 49 to 30.
- **Files (18):** `src/features/scene-controller.ts`, `src/features/compare-controller.ts`, `src/lipsync/face-controller.ts`, `src/audio/speech-backend.ts`, `src/audio/audio-engine.ts`, `src/audio/raw-wss-client.ts`, `src/audio/mic-capture.ts`, `src/app/container.ts`, `src/app/store/settings-store.ts`, `eslint.config.ts`, `tests/language.test.ts`, `tests/raw-wss-client.test.ts`, `tests/viseme-scheduler.test.ts`, `tests/a2f-parser.test.ts`, `tests/a2f-backend.test.ts`, `tests/animation-frames.test.ts`, `tests/scene-presets.test.ts`, `tests/procedural-blink.test.ts`

### AP-01 Protocol truth

- **Goal:** A-01, A-02, A-08, A-31, first half of A-39. Message types follow the documented protocol; the agent can end a call; stale audio is dropped; mute is reset; unknown tools get an error answer.
- **Wave 1**, effort M, depends on AP-00. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Medium: close code 1000 is read as "the agent ended the call", as the vendor SDK does (section 9). Three tests change: the fixture with `reason`, the retry-budget test, the fake without `triggerInterruption`.
- **Gain:** Conversations after one Start and 12 agent hang-ups: 13 to 1. Speech after Interrupt: 4.4 s to 0.
- **Files (9):** `src/audio/raw-wss-client.ts`, `src/audio/speech-backend.ts`, `src/types/audio.ts`, `src/features/conversation-controller.ts`, `tests/raw-wss-client.test.ts`, `tests/raw-wss-reconnect.test.ts`, `tests/states-recovery.test.ts`, `tests/speech-backend.test.ts`, `tests/conversation-controller-start.test.ts`

### AP-02 Mouth timing

- **Goal:** A-05, A-10, A-11, A-21, A-26. Follows AP-01 in the same worktree.
- **Wave 1**, effort M, depends on AP-00, AP-01. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Medium: the golden weights in `tests/hot-path-allocations.test.ts` must stay, so keep the 60 fps curve. Three tests pin the old anchoring.
- **Gain:** Letter shift on 40 real chunks 98 ms to 0, inserted gap 30 ms to 0, clip end 197 ms early to 0.
- **Files (17):** `src/audio/speech-backend.ts`, `tests/speech-backend.test.ts`, `src/audio/energy-fallback.ts`, `tests/energy-fallback.test.ts`, `docs/3-lip-sync-and-coarticulation.md`, `src/audio/alignment-rescale.ts`, `src/audio/audio-engine.ts`, `src/lipsync/face-controller.ts`, `src/lipsync/viseme-overrides.ts`, `src/realism/emotion-layer.ts`, `tests/alignment-rescale.test.ts`, `tests/audio-engine.test.ts`, `tests/face-controller-audible-clock.test.ts`, `tests/face-controller-transitions.test.ts`, `tests/viseme-overrides.test.ts`, `tests/emotion-layer.test.ts`, `tests/hot-path-allocations.test.ts`

### AP-03 Truthful compare

- **Goal:** A-04, first half of A-13, A-32.
- **Wave 1**, effort S, depends on AP-00. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Low. Three tests change, one of them pins the swapped label.
- **Gain:** Correct labels in both orders.
- **Files (5):** `src/features/compare-controller.ts`, `src/features/last-turn-buffer.ts`, `src/ui/user/algorithm-switcher.ts`, `tests/compare-controller.test.ts`, `tests/compare-ui.test.ts`

### AP-04 Safe settings import

- **Goal:** A-06: reject a file that has none of `user`, `studio`, `schemaVersion`; reload after a successful import. A-19: store only what differs from the defaults.
- **Wave 1**, effort S, depends on AP-00. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Low: exports of older versions must still work. A value set to today's default is not stored, so it follows a later change of that default.
- **Gain:** An unrelated file is refused instead of resetting everything. Later defaults reach existing users.
- **Files (4):** `src/app/store/settings-schema.ts`, `src/app/store/settings-store.ts`, `src/ui/studio/panels/session-panel.ts`, `tests/settings-store.test.ts`

### AP-05 Shell fixes

- **Goal:** A-15, A-23, first half of A-24.
- **Wave 1**, effort M, depends on AP-00. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Low: the wrapper per panel must not change the layout (`display: contents`).
- **Gain:** A failing panel no longer removes the dock.
- **Files (10):** `src/ui/studio/panel-registry.ts`, `src/ui/studio/studio-shell.ts`, `src/app/ui-mode.ts`, `src/features/scene-preset-controller.ts`, `src/ui/user/user-settings.ts`, `tests/panel-registry.test.ts`, `tests/ui-mode.test.ts`, `tests/scene-presets.test.ts`, `tests/ui-discoverability.test.ts`, `tests/a11y-dom.test.ts`

### AP-06 Robust microphone

- **Goal:** A-09 and the low-pass filter of A-20.
- **Wave 1**, effort S, depends on AP-00. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Low.
- **Gain:** No open track after an error; 10 kHz at 48 kHz input reduced by 40 dB or more (target, today 0 dB).
- **Files (4):** `src/audio/mic-capture.ts`, `src/audio/pcm-resampler.ts`, `tests/mic-capture-device.test.ts`, `tests/pcm-resampler.test.ts`

### AP-07 Avatar rig and loader

- **Goal:** A-14, A-17, A-22, A-48, and the loading percentage (F-09 of report 02). `AvatarSpec`, parts resolved once while loading, base path. The movement stays as it is today.
- **Wave 1**, effort M, depends on AP-00. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Low: a test compares the resolved parts with today's lookups on the shipped avatar. Keep the constructor of `SceneController`, because AP-18 edits a test that uses it.
- **Gain:** Second avatar: 10 files to 2. Works on a sub-path. Frame cost 32 to about 11 us.
- **Files (13):** +`src/avatar/avatars.ts`, `src/avatar/meta-person-loader.ts`, `src/avatar/face-driver.ts`, `src/avatar/shape-normalizer.ts`, `src/avatar/test-avatar-generator.ts`, `src/types/avatar.ts`, `src/features/scene-controller.ts`, `src/features/animation-controller.ts`, `vite.config.ts`, `tests/face-driver.test.ts`, +`tests/meta-person-loader.test.ts`, `tests/scene-controller-loading.test.ts`, `tests/gaze-single-writer.test.ts`

### AP-08 Browser smoke check

- **Goal:** A-53. One script and one mock agent. Checks: (1) app and avatar load without console errors, (2) jaw at 0 while idle, (3) Start reaches the live state and microphone chunks arrive, (4) jaw above 0.2 and a caption during a reply, (5) no new sound after Interrupt, (6) one connection in total after the agent hangs up, (7) the demo sentence plays and the dock still says Start, (8) the studio opens with all tabs. CI also gets a bundle budget. Today four checks fail: 1 (fixed by the panel move, plan 22-01), 5 and 6 (AP-01) and 7 (AP-12). List them as expected failures with their package, and fail the run when one of them starts to pass, so the list stays honest.
- **Wave 1**, effort M, depends on nothing. **Oracle:** browser-smoke. **Verify:** gates + `npm run build && npm run smoke`, and a green CI run.
- **Risk:** Medium: software rendering runs at about 5 fps, so use thresholds, not exact values. In three runs of my proof the jaw read 0 when idle and 0.42 to 0.60 during speech.
- **Gain:** The first automatic proof that the app works in a browser, about 30 s per run. The jaw is read from the values sent to the GPU (`uniform1fv`), without a hook in the product. A mock agent already exists in the UI analysis harness (`tmp-func/mock-agent.mjs` in the scratch folder, needs `playwright-core`).
- **Files (7):** +`scripts/smoke/run.mjs`, +`scripts/smoke/mock-agent.mjs`, `package.json`, `package-lock.json`, `.github/workflows/ci.yml`, `index.html`, +`public/favicon.svg`

### AP-09 Documents tell the truth

- **Goal:** A-36 (write it down), A-50, A-51, A-52.
- **Wave 1**, effort M, depends on nothing. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Low.
- **Gain:** Three false "Complete" marks removed; 117 line references in `ARCHITECTURE.md` become symbols that a test can check.
- **Files (6):** `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md`, `ARCHITECTURE.md`, `SECURITY.md`, `README.md`, `tests/architecture-doc.test.ts`

### AP-18 Renderer details without a visible change

- **Goal:** A-30, A-33, A-34.
- **Wave 1**, effort S, depends on nothing. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Low: the shipped avatar has no mesh named "eyebrow", and A-30 needs a pixel ratio below 1.
- **Gain:** No leaked render target after dispose.
- **Files (6):** `src/scene/materials.ts`, `src/scene/environment.ts`, `src/core/adaptive-resolution.ts`, `tests/lighting-materials.test.ts`, `tests/scene-dispose.test.ts`, `tests/adaptive-resolution.test.ts`

### AP-10 One owner of playback

- **Goal:** A-12, A-37, A-43, A-46, first half of A-44: `SpeechOutput` and `StudioDemos`.
- **Wave 2**, effort L, depends on AP-01, AP-02, AP-03, AP-07, AP-08, AP-09. **Oracle:** test and browser-smoke. **Verify:** gates + the tests in the file list + smoke.
- **Risk:** High: every sound goes through new code. Covered by the smoke check and by the scenarios of the prototype.
- **Gain:** Places that start sound 6 to 1, that stop it 10 to 1. The demo can be heard before the first call.
- **Files (26):** +`src/features/speech-output.ts`, +`src/features/studio-demos.ts`, `src/features/animation-controller.ts`, `src/features/compare-controller.ts`, `src/features/last-turn-buffer.ts`, `src/features/conversation-controller.ts`, `src/audio/speech-backend.ts`, `src/app/container.ts`, `src/app/app-types.ts`, -`src/lipsync/animation-router.ts`, -`src/audio/a2f-backend.ts`, +`src/lipsync/a2f-backend.ts`, `src/ui/studio/panels/animation-panel.ts`, `src/ui/studio/panels/a2f-panel.ts`, `ARCHITECTURE.md`, +`tests/speech-output.test.ts`, `tests/compare-controller.test.ts`, -`tests/animation-router.test.ts`, `tests/speech-backend.test.ts`, `tests/container.test.ts`, `tests/a2f-backend.test.ts`, `tests/layering-rules.ts`, `tests/layering.test.ts`, `tests/conversation-dispose.test.ts`, `tests/states-recovery.test.ts`, `tests/conversation-controller-start.test.ts`

### AP-11 AudioWorklet microphone

- **Goal:** Second half of A-20.
- **Wave 2**, effort S, depends on AP-06, AP-08. **Oracle:** browser-smoke, then one test with a real microphone. **Verify:** gates + the tests in the file list + smoke.
- **Risk:** Medium: not tried in Safari or Firefox.
- **Gain:** Capture no longer depends on the main thread. Buffer 85 ms to 25 ms, the value of the vendor SDK.
- **Files (4):** +`src/audio/mic-worklet.ts`, `src/audio/mic-capture.ts`, `tests/mic-capture-device.test.ts`, `scripts/smoke/run.mjs`

### AP-12 One owner of the conversation

- **Goal:** A-03, A-07, second half of A-13, A-25, A-38: `VoiceSession`, `VoiceBackend`, connect timeout, honest dock and banner.
- **Wave 3**, effort L, depends on AP-10, AP-05. **Oracle:** test and browser-smoke. **Verify:** gates + the tests in the file list + smoke.
- **Risk:** High: the largest package. Embed hosts read today's four state strings, so keep them as a derived value and add the new state next to them.
- **Gain:** Writers of the state 12 to 1. A whole conversation can be tested without a network.
- **Files (31):** +`src/types/voice.ts`, +`src/features/voice-session.ts`, +`src/audio/elevenlabs-backend.ts`, +`src/audio/sync-diagnostics.ts`, -`src/audio/speech-backend.ts`, `src/audio/raw-wss-client.ts`, `src/types/avatar.ts`, `src/types/audio.ts`, `src/features/conversation-controller.ts`, `src/app/app-types.ts`, `src/app/copy.ts`, `src/app/container.ts`, `src/ui/user/conversation-dock.ts`, `src/ui/user/status-pill.ts`, `src/ui/user/connection-banner.ts`, `src/prod/embed-bridge.ts`, `ARCHITECTURE.md`, +`tests/voice-session.test.ts`, `tests/speech-backend.test.ts`, `tests/states-recovery.test.ts`, `tests/conversation-controller-start.test.ts`, `tests/conversation-dispose.test.ts`, `tests/embed-bridge.test.ts`, `tests/helpers/ui-fixtures.ts`, `tests/container.test.ts`, `tests/a11y-dom.test.ts`, `src/features/last-turn-buffer.ts`, `src/ui/user/algorithm-switcher.ts`, `tests/compare-controller.test.ts`, `tests/lipsync-degradation-chip.test.ts`, `tests/responsive-layout.test.ts`

### AP-13 Agent tools and agent configuration

- **Goal:** A-27, second half of A-39, ROB-04, ROB-05. A test compares the tools in the configuration with those in the client.
- **Wave 4**, effort M, depends on AP-12, AP-02. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Medium: pushing a configuration overwrites the live agent. The owner pulls, reads the difference and pushes; CI never does.
- **Gain:** A new agent tool: 8-9 files to 2.
- **Files (9):** +`src/features/client-tools.ts`, `src/features/animation-controller.ts`, `src/realism/emotion-layer.ts`, `src/app/container.ts`, +`agent_configs/avatar.json`, +`tests/agent-config.test.ts`, `tests/emotion-layer.test.ts`, `docs/6-opensource-analysis-and-future.md`, `SECURITY.md`

### AP-14 Split FaceController

- **Goal:** A-42, A-45. Order: write the missing preview test, delete the registry, extract the tracks. The public methods stay.
- **Wave 4**, effort L, depends on AP-12, AP-02. **Oracle:** test. **Verify:** gates + the tests in the file list.
- **Risk:** Medium. 16 test files are the safety net.
- **Gain:** `face-controller.ts` 861 to about 400 lines (estimate).
- **Files (11):** `src/lipsync/face-controller.ts`, +`src/lipsync/viseme-track.ts`, +`src/lipsync/frames-track.ts`, +`src/lipsync/pose-preview.ts`, `src/lipsync/viseme-scheduler.ts`, `src/lipsync/viseme-overrides.ts`, `src/types/avatar.ts`, `ARCHITECTURE.md`, +`tests/face-controller-preview.test.ts`, `tests/animation-sources.test.ts`, `src/lipsync/animation-sources.ts`

### AP-15 Typed settings

- **Goal:** Second half of A-24, A-40, and imports that take effect without a reload.
- **Wave 5**, effort L, depends on AP-04, AP-05, AP-13, AP-14. **Oracle:** test and typecheck. **Verify:** gates + the tests in the file list.
- **Risk:** Medium: real user data. Keep the storage key, the v1 layout and `migrate.ts`, and test with an old blob. The bridge file asks to stay for one public milestone; that reason ends here because the migration stays.
- **Gain:** A misspelled key no longer compiles. 8 writes per slider step become at most 5 per second.
- **Files (31):** +`src/app/store/settings-table.ts`, `src/app/store/settings-schema.ts`, `src/app/store/settings-store.ts`, `src/app/store/migrate.ts`, -`src/app/store/legacy-bridge.ts`, `src/app/container.ts`, `src/app/ui-mode.ts`, `src/features/animation-controller.ts`, `src/features/scene-preset-controller.ts`, `src/lipsync/face-controller.ts`, `src/lipsync/viseme-overrides.ts`, `src/lipsync/calibration.ts`, `src/ui/studio/panels/a2f-panel.ts`, `src/ui/studio/panels/animation-panel.ts`, `src/ui/studio/panels/scene-panel.ts`, `src/ui/studio/panels/session-panel.ts`, `src/ui/studio/panels/visemes-panel.ts`, `src/ui/user/algorithm-switcher.ts`, `src/ui/user/user-settings.ts`, `tests/layering-rules.ts`, `tests/settings-store.test.ts`, `tests/agent-id.test.ts`, `tests/ui-mode.test.ts`, `tests/scene-presets.test.ts`, `tests/e2e-self-test.test.ts`, `ARCHITECTURE.md`, `tests/container.test.ts`, `tests/helpers/ui-fixtures.ts`, `tests/states-recovery.test.ts`, `tests/viseme-overrides.test.ts`, `tests/calibration.test.ts`

### AP-16 Scope and lazy studio

- **Goal:** A-35, A-41, second half of A-44, A-49.
- **Wave 6**, effort L, depends on AP-15. **Oracle:** test, build and browser-smoke. **Verify:** gates + the tests in the file list + smoke.
- **Risk:** Medium: `tests/container.test.ts:209-231` expects the shell synchronously.
- **Gain:** 32 manual teardown steps to 0. App chunk 197.8 to about 168 kB. `container.ts` 404 to about 250 lines (estimate).
- **Files (29):** +`src/app/scope.ts`, `src/app/events.ts`, `src/app/container.ts`, -`src/ui/studio/panel-registry.ts`, +`src/ui/shared/panel-registry.ts`, +`src/ui/studio/index.ts`, `src/ui/studio/studio-shell.ts`, `src/ui/studio/panels/a2f-panel.ts`, `src/ui/studio/panels/animation-panel.ts`, `src/ui/studio/panels/inspector-panel.ts`, `src/ui/studio/panels/scene-panel.ts`, `src/ui/studio/panels/session-panel.ts`, `src/ui/studio/panels/visemes-panel.ts`, `src/ui/user/algorithm-switcher.ts`, `src/ui/user/captions.ts`, `src/ui/user/connection-banner.ts`, `src/ui/user/conversation-dock.ts`, `src/ui/user/status-pill.ts`, `src/ui/user/user-settings.ts`, `tests/layering-rules.ts`, `tests/layering.test.ts`, `tests/container.test.ts`, `tests/panel-registry.test.ts`, `tests/a11y-dom.test.ts`, `tests/helpers/ui-fixtures.ts`, `ARCHITECTURE.md`, `src/app/app-types.ts`, `tests/events.test.ts`, `tests/ui-discoverability.test.ts`

## 8. Rejected ideas

| Idea | Why not |
|---|---|
| UI framework, state library, dependency-injection container | The `el()` helper, the event bus and `Scope` cover the need. A framework means rewriting working panels. |
| Rewrite for frame-loop speed | 32 us of a 16.7 ms frame. One memo line is enough (A-48). |
| Own speech-to-text, LLM and speech pipeline in the client | The server does this today, and the LLM can already be changed there. |
| ElevenLabs SDK or WebRTC for playback | We would lose the raw samples and character times that lip-sync needs. The SDK is useful as a reference for the protocol. |
| Plugin system or general track registry | The existing track registry has never had a caller. We delete it. |
| Provider registry and a provider setting | No second voice provider is named. `VoiceBackend` alone keeps the option open. |
| `ReplayBackend` for recorded clips | A clip is playback, not a conversation. It uses `SpeechOutput`. |
| Logger module | Hypothesis 9: no legal layer for it, and `console.debug` does the job. |
| Monorepo or package split | One application, one deployment. |
| Translation framework now | No second UI language is named; the change would touch about 18 files. |
| Signed-URL code in the client before a signer exists | It would be a second unused path next to today's `signedUrl` parameter. |
| A smaller avatar file on the main line | The owner keeps the original file (A-47). |
| Screenshot comparison in CI | Random gaze and blinking, adaptive resolution and software rendering make frames differ. |
| Changing the default test environment | It is already `node`; only 10 of 78 files ask for jsdom. |

## 9. What I could not verify

**Against the real service.** No live session was run. One recorded session would settle all of these:
- whether `is_final` and `agent_response_complete` really arrive, and how event ids are numbered. The turn rules work either way, but without a flag a skipped answer ends only at the next user text or after 2 s;
- the close code after the agent ends a call and after the maximum duration. The vendor SDK treats 1000 as "ended by the agent", and I rely on that;
- how the timing of live chunks compares with their sound (the code speaks of ratios from 0.56 to 2.5), and how it treats digits and words split over two chunks. The 40 chunks behind A-05 come from the text-to-speech endpoint. On them rule A leaves 70-139 ms if the timing is off by only 4-8 %, inside its tolerance; a tolerance of 2 % would leave 6 ms;
- how far ahead the server sends audio, and the behaviour when the microphone is muted or unplugged in mid-sentence.

**Other limits**
- Browsers: only headless Chrome on Windows with software rendering. No Safari, Firefox, phone, Bluetooth headset or real microphone. The lead ran an AudioWorklet in Chrome under the production CSP; I did not.
- The final prototype was run against 15 test files, not the full suite. Nine tests in six of them fail, and each pins an old rule: two in `alignment-rescale`, three in `compare-controller`, one each in `speech-backend`, `raw-wss-client`, `raw-wss-reconnect` and `states-recovery`. The other nine files pass unchanged: `audio-engine`, `barge-in-pipeline`, `compare-ui`, `container`, `conversation-controller-start`, `conversation-dispose`, `poc-stress-harness`, `race-condition-epoch`, `settings-store`.
- Line targets for `face-controller.ts` and `container.ts` are estimates. So is the CI time of the smoke check.
- The bundle split was measured by a sub-agent in a scratch build; I read its output but did not repeat it. The figures marked `02a` come from the UI analysis.

## 10. Decisions for the owner

1. ROB-03: drop it for v1.3, or host a small signer? Without a server there is no signed URL.
2. ROB-04: may the agent configuration live in this repository (`agent_configs/`, pushed by hand with the owner's key)?
3. Is `playwright-core` acceptable as a development dependency (14 MB, no further packages)? If not, the smoke check can use the dependency-free script I tested, at the price of an own WebSocket mock.
4. Should the public page offer Start at all, given that visitors talk at the owner's cost (A-36)?
5. The recorded clip for the public demo (SHOW-01): which voice? Report 02 produced test clips without an ElevenLabs key.

**Settled since the first draft:** compare and the LIVE / A2F switch move to the Studio (plan 22-01); rule A for the lip timing; the turn rules in section 6; the original avatar file stays.

**For the owner branch**, because it changes what a visitor sees: breathing and head bones (A-18), eye movements (A-29), the smaller avatar file (A-47).
