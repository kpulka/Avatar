# 02a UI and UX analysis (v1.2)

Scope: user layer, Studio, conversation loop, failure paths, responsive, accessibility. Analysis and proposal only; no product file was changed.
Method: real app (dev server) in headless Chrome through the mock harness, so no session ever reached ElevenLabs. Screenshots: `L:\tmp\claude\s\484526048109\scratchpad\shots\` (file names below are in that folder). Logs: `tmp-func\ux-0N.log`, scripts `tmp-func\ux-0N-*.mjs`. Line numbers: working copy at commit `e0075ce`; a file name without a folder is unique in the repo (`animation-panel.ts` = `src/ui/studio/panels/animation-panel.ts`).
Images named `*-MOCK-*` are layout previews injected into the running app, not product code. `ux-08-MOCK-*` show the final wording; `ux-06` and `ux-07` are earlier rounds.
Protocol order: the harness sends the answer text before the audio. The ElevenLabs documentation says the opposite is usual in voice conversations: `agent_response` "usually arrives after the message's audio has already started streaming" (client-events page, read 2026-12-25). Where this matters (U-07, U-10) the documented order was used.

## 1. Verdict

1. The avatar, the lip-sync, the barge-in and the dialogs are good. The shell around them hides that: a visitor without a microphone and an agent cannot make the avatar speak at all, and the idle screen never says what the app is.
2. The conversation loop does not tell the truth in five states: connecting, unreachable, turn finished, muted, reconnecting. All of them are shown as "Listening…" or "Speaking…".
3. The A/B panel is the most visible secondary element and the least useful one. It is dead on load, cannot work in a production build, and is the cause of most phone overlaps. Moving it to Studio is one field (`visibleIn`), a CSS position change and two tests.
4. The two worst single defects: Interrupt does not stop the avatar while the server keeps streaming (4.40 s of speech played after the click), and an unreachable agent looks like "Listening…" for 31.8 s.
5. Most fixes are small. 21 of the 26 problems below are under 2 hours each, because the panel registry, the copy registry and the tokens already make changes cheap.
6. Phones are closer than expected: the portrait framing is good at 390x844. Without the A/B panel and the duplicate toast, portrait phones need no separate design; landscape phones need one extra CSS rule.

## 2. Ranked problems

Rank = value for the first-time viewer per effort. Effort (size of the change, not a time estimate): S = one or two files with their tests, M = several files or a new module, L = a new subsystem or vendor. "Lead" = already on the lead's list (`lead/audit-notes.md`); here it is confirmed in the running UI.

| ID | Problem | Evidence | Who is hurt | Severity | Effort | Fix in one line |
|---|---|---|---|---|---|---|
| U-01 | The avatar cannot speak for a visitor without microphone and agent. The A/B hint tells them to "play the demo", but the user layer has no demo. | `ux-01-idle-1440.png`; `copy.ts:35`; demos exist only in Studio (`animation-panel.ts:165-177`) and are synthetic tones (`speech-backend.ts:346`) | recruiter | blocker | M (code S; the clip is SHOW-01, blocked by the TTS key in `11.2-03-PLAN.md`) | "Play demo" as the first dock button, playing a recorded clip with real alignment and captions |
| U-02 | The idle screen explains nothing: no headline, title tag is jargon ("Avatar 3D — Real-time Conversational WebGL"), no description, no social preview, no favicon. An empty caption box ("YOU: — / AGENT: —") covers the chest. | `ux-01-idle-1440.png`; `index.html:6`; head has only charset, viewport and stylesheet; `captions.ts:17-18`; preview `ux-08-MOCK-idle-1440x900.png` | recruiter | high | S | Headline + one sentence left of the avatar until the first session; render captions only when there is text; add meta tags |
| U-03 | A/B panel in the user layer. On load: disabled grey button in browser default style, jargon, a hint cut mid-sentence at 1280 px ("Nothing to compare yet — have"). Compare becomes enabled only after End, while the text still says "Nothing to compare yet". Without A2F it ends in a toast "(Failed to fetch)", the status stays "A2F: processing…" for good and the button stays disabled. With A2F, blind mode is inverted: the A2F track plays as "track B", then the reveal says "A: A2F". | `ux-02-compare-enabled.png`, `ux-02-compare-result.png`, `ux-05-idle-1280x720.png`, `ux-06-blind-after-reveal.png`, log `ux-06` ("B <- playing" while A2F plays, then "A: A2F"); `algorithm-switcher.ts:169-175,194-198`; `compare-controller.ts:213,260` vs `algorithm-switcher.ts:138-143`; `style.css:1108-1117` (no colours), `:1450-1456`; CSP blocks A2F in production (lead) | recruiter, stakeholder | high | S to move, S to fix the labels | Move to Studio (`visibleIn: 'studio'` makes it the last tab, mounted only when opened, so the probe on page load disappears too), fix the stuck status and the blind labels there |
| U-04 | A dead or slow agent looks healthy. Unreachable: "Listening…" with "End conversation" for 31.8 s (6 attempts, 1+2+4+8+16 s), then an error. Silent server: "Listening…" after 25 s and no timeout in code. | log `ux-03` E and F; `ux-03-refuse-6s.png`; `raw-wss-client.ts:215-236`; `speech-backend.ts:213-215` | stakeholder | high | S | "Connecting…" until `conversation_initiation_metadata`; the first connect gets 8 s, then the error; the long retry chain only after a session was live |
| U-05 | Nobody tells the visitor "your turn". 3 s after the avatar stops, the pill still says "Speaking…". Only `vad_score` > 0.5, the next transcript, an interruption or End changes it. | `ux-02-after-greeting-3s.png`; `speech-backend.ts:108,162-166`; lead L-04 | stakeholder | high | S | When the scheduled audio has played out and no chunk came for 300 ms, switch to "Your turn. Say something" |
| U-06 | Loading shows a brown slab across the whole width (the pedestal edge, y 436 to 584) and a small pill. 7.6 s at 20 Mbit/s, 26.2 s at 5 Mbit/s (cold cache). On localhost, 3.3 s of the wait are after "100%". Start works before the face exists: the avatar talks into an empty scene. | `ux-01-load-5mbit-6000ms.png`, `ux-01-start-while-loading.png`; timeline `ux-01.log` (100% at 4084 ms, hidden at 7420 ms); `scene.ts:18-32`; `scene-controller.ts:71-92` | recruiter | high | S | Hide pedestal and canvas until `avatar:loaded`; centred progress; after 100% say "Almost ready…"; Start and Play demo disabled until then |
| U-07 | Interrupt does not stop the avatar while chunks of the same answer keep arriving. After the click: 11 buffers, 4.40 s of audio, the mouth keeps moving (pixel motion 18.6, before the click 9.6), the pill returns to "Speaking…" after 0.3 s. Nothing is sent to the server. | log `ux-02` G; `ux-02-after-interrupt-button.png`; `conversation-controller.ts:172-177`; `speech-backend.ts:102`; lead L-01, L-02 | stakeholder | high | S | After Skip ignore incoming audio until the next `user_transcript`, `agent_response_complete` (if enabled) or 2 s without a chunk. Do not wait for `agent_response`: it usually comes after the audio started, so it would bring the skipped answer back. `event_id` alone is not safe either: the documentation does not say that chunks of one answer share it |
| U-08 | If `avatar.glb` fails to load (wrong base path on GitHub Pages, network error), the visitor gets a faceless egg, a "Ready" pill and an enabled Start. No message. The error loader (`avatar:error`) is never reached because the generated fallback always works. | `ux-01-glb-404-fallback.png`; `scene-controller.ts:81-91`; same model from Studio: `ux-06-load-demo.png` | every visitor of a broken deploy | high | S | In the user layer show the error state with "Reload"; the generated avatar stays a Studio tool |
| U-09 | Mute survives End and Start. The new session says "Listening…" but sends 0 microphone chunks. The muted state is visible only as a small button label. | log `ux-02` I (0 chunks in 1.5 s of a new session); `ux-02-muted.png`; `speech-backend.ts:63,230-234` | stakeholder | high | S | Start always unmuted; while muted the state chip says "Microphone off" |
| U-10 | Captions do not follow the voice. A 389-character answer shows its first 250 characters (3 lines, clamp) while the voice reads the rest, so the last sentence, often the question to the visitor, is never visible. In the documented event order the previous answer stays on screen while the avatar already speaks the new one, for as long as the text is late (1.4 s in the test; the real delay is not known). | `ux-02-long-at-80pct.png`; clientHeight 59 of scrollHeight 98; `ux-08-late-text.png`, log `ux-08`; `captions.ts:52-54`; `style.css:591-597` | recruiter with sound off, deaf visitors | medium | M | Build the caption from the characters in the audio alignment (they arrive with the sound), show the current sentence and mark the spoken part; `agent_response` only when there is no alignment |
| U-11 | Each conversation error appears twice: banner and persistent toast, both `role=alert` (read twice by a screen reader). The toast covers the A/B panel, on a phone the whole dock including Start. Every retry stacks another toast. After a successful retry "Microphone access is blocked" stays on screen. The banner says "could not start" also for a drop in mid-conversation, and shows raw server reasons. | `ux-03-mic-denied-retry.png` (2 identical toasts), `ux-03-recovered.png`, `ux-05-error-390x844.png`; `conversation-controller.ts:38-42,133-142`; `connection-banner.ts:23-29` | stakeholder | medium | S | One channel: the banner. Toasts only for actions without their own surface |
| U-12 | Before a session Mute and Interrupt are `disabled` but look enabled (opacity 1, pointer cursor; no `:disabled` rule for `.dock-btn` or `.btn`). During a session Interrupt is enabled also when nothing plays, and it is red next to the red End button. | `ux-01-idle-1440.png`; `conversation-dock.ts:59-60,72-73`; `style.css:317` | all | medium | S | `:disabled` style; Mute only in a session; Skip only while the avatar speaks, in neutral colour |
| U-13 | The state is in the top left corner, 1015 px from the dock at 1440x900, where nobody looks during a conversation. | geometry log `ux-01` (pill centre 108,36; dock centre 720,845) | stakeholder | medium | S (with U-05) | One state chip directly above the dock, with a short hint and a microphone level meter |
| U-14 | While the browser asks for the microphone the screen still says "Ready" and "Start conversation". A second click cancels the start without a word. | log `ux-02` L; `ux-02-mic-prompt-pending.png`; `conversation-controller.ts:148-153` | stakeholder | medium | S | "Allow the microphone to start"; ignore clicks while the prompt is open |
| U-15 | The portrait is small and low: 196 px (22 %) of empty space above the head, eyes at 39 % of the height; all four presets use the same framing. | `ux-01-idle-1440.png`; preview with the head 14 % larger and the eyes at 30 %: `ux-07-MOCK-framing-idle-1440x900.png`; `camera.ts:40-47` | recruiter | medium | S | Closer camera with the eyes in the upper third, checked at every size |
| U-16 | A dropped connection is invisible: the pill keeps "Speaking…" during the reconnect, and the server starts a new conversation without the context. | log `ux-02` J; `speech-backend.ts:168-172`; lead L-05 | stakeholder | medium | M | "Reconnecting…" from the drop until metadata; then one line: "Reconnected. The avatar starts fresh." |
| U-17 | Presentation mode: Esc turns it on when nothing is open; hidden controls stay in the Tab order (Enter on the invisible Start opened a session); captions disappear although the avatar speaks; "Show controls" has 35 % opacity (about 2.5:1 on pixels). | log `ux-05`; `ux-05-presentation-speaking.png`; `container.ts:308-310`; `style.css:848,859-868` | presenter, keyboard users | medium | S | Esc only leaves; `visibility: hidden` for hidden controls; captions stay; button opacity 0.7 |
| U-18 | At widths up to 1152 px the dock labels disappear, so Start is only a phone glyph. | `ux-05-speaking-1152x648.png`; `style.css:1461`; with three short labels the dock is 268 px wide and fits 390 px: `ux-08-MOCK-speaking-390x844.png` | recruiter on a laptop | medium | S | Keep labels at every width; shorten "End conversation" to "End" on small widths |
| U-19 | A demo that runs during a live session (Studio button, or `avatar:say` from an embedding page) sets the state to idle after about 2.7 s. The dock says "Start conversation" while the microphone keeps sending (18 chunks in 1.5 s). The next click on "Start conversation" ends the session. | log `ux-04b`; `ux-04-demo-in-session-idle.png`; `speech-backend.ts:388-395`; lead C-01, L-06. The embed path was not run | tweaker, embedders; privacy | high | M | Session state and playback state become two values; the dock follows only the session |
| U-20 | Phone 390x844: the A/B panel covers captions (141x101 px) and dock (50x62 px); the banner is 200 px wide and covers 46 % of the head; Studio covers everything. | `ux-05-speaking-390x844.png`, `ux-05-error-390x844.png`, geometry in log `ux-05` | phone visitors (out of scope in v1) | medium | S after U-03 and U-11 | Banner full width below the head. Portrait needs nothing else. Landscape needs one rule for low windows (captions left of the face, dock right): without it the new layout covers 40 % of the head at 844x390, with it 0 % (`ux-08-MOCK-speaking-844x390.png` vs `ux-08-MOCK-speaking-844x390-side.png`) |
| U-21 | Studio open/close is out of sync: the × hides Studio but the mode stays "studio", so reopening from Settings takes two clicks. The checkbox is also wrong after Ctrl+Shift+D. An open left drawer covers the button of the other one; both drawers can lie on top of each other. | log `ux-04b`; `ux-04-studio-both-left.png`, `ux-04-settings-dialog-light.png`; `studio-shell.ts:170-191`; `user-settings.ts:92-93` | tweaker | low | S | × sets the mode to user; Settings reads current values on every open; opening one left drawer closes the other |
| U-22 | The eyes follow the mouse. During a conversation the mouse rests on the dock, so the avatar looks down instead of at the person. | `ux-05-gaze-pointer-on-dock.png` vs `ux-05-gaze-pointer-on-face.png`; `container.ts:271-276` | stakeholder | low | S | In a session look at the camera, pointer influence at most 30 % |
| U-23 | No landmark in the user layer, no h1, canvas without a name; the three Studio asides have no names. | axe tables in section 6; raw axe log `ux-07` | screen reader users | low | S | `main` around the canvas, labelled regions, `role="img"` and a label on the canvas, headline as h1 |
| U-24 | Studio polish: emoji as icons, 3 buttons in browser default grey, hints touching the next title (0 px, four places), 170 of 1156 px of the 39-key viseme list visible with about 320 px free below, the same A2F demo button in two tabs, raw setting keys in the locks, developer numbers in toasts, demo text in the visitor captions ("[Calibration test EN]"). | `ux-04-studio-*.png`, log `ux-04b`; `style.css:1039`; `session-panel.ts:9,88` | tweaker | low | M | One pass over Studio with the existing tokens and icons |
| U-25 | After switching to the light theme, Settings still shows "Studio Dark" although the scene changed to Light. | `ux-04-settings-dialog-light.png`; `user-settings.ts:80`; `scene-preset-controller.ts:150-156` | tweaker | low | S | Same fix as U-21 |
| U-26 | The caption box touches the dock: 2 px gap at every size, because the offset is computed for 40 px buttons and the buttons are 44 px. | geometry logs (captions end 812, dock starts 814); `style.css:571-574` | all | low | S | Compute the offset from `--target-min` |

Found but outside UI: skin highlights read as plastic on forehead, nose and cheeks (924 of 47,957 head pixels are near white in `ux-01-idle-1440.png`), and the GLB is 11.96 MB, which is the largest part of the load time. Both belong to the rendering and asset workstreams.

## 3. Target journey

### 3a. First 30 seconds, visitor without microphone or agent (desktop, 20 Mbit/s)

| Time | What the visitor sees and does |
|---|---|
| 0 to 2 s | Page opens with the headline "Talk to a 3D avatar, live in your browser" and one sentence. Dark background, no slab. Centred progress where the avatar will be. "Play demo" and "Start conversation" are visible but disabled, with the label "Loading…". |
| 2 to 8 s | Progress 0 to 100 %, then "Almost ready…". Today this phase is 7.6 s; asset work can cut it. |
| 8 s | The avatar appears, looks at the visitor and smiles (the emotion layer already has a smile). Buttons become active, "Play demo" is primary. Nothing plays by itself: browsers block sound without a click and the app must not surprise anyone. |
| 9 s | Click on "Play demo". The headline fades out, the state chip says "Demo", the avatar speaks the recorded sentence, and the captions mark the words as they are spoken. With the sound off, the captions carry the content. |
| 9 to 21 s | About 11 to 12 s of speech (estimate for the planned 168-character text). The one button in the dock is "Stop demo". |
| 21 to 30 s | The avatar stops and smiles. "Start conversation" becomes the primary button. Bottom right (on phones under the headline): "During a conversation your voice goes to ElevenLabs." On the public offline page this second step is a link to the source code instead (see the owner decision below). |

Owner decision needed: `STATE.md:76` says the GitHub Pages demo is offline without a live agent, but the bundled default agent (`agent-config.ts:18`) makes "Start conversation" work there on the owner's account (`README.md:23` says so: without an own ID the bundled one is used). Every visitor could then open a paid session. The public build needs a flag that removes Start and shows "Play demo" plus a source link. The demo text must therefore not end with "Press Start" (current text in `11.2-03-PLAN.md`).

### 3b. Conversation loop

Model: three independent values instead of one. `session` (off, mic-prompt, connecting, live, reconnecting) drives the dock. `turn` (user, thinking, agent) and `muted` drive the chip. `demo` (off, loading, playing) is separate, so a demo can never look like a session. `voice:state` keeps its four values because `embed-bridge.ts` forwards it to embedding pages.

| State | Trigger | Chip above the dock | Dock | Captions | Avatar | How the visitor knows it is their turn | Way out on error |
|---|---|---|---|---|---|---|---|
| Idle | load finished, or End | none | Play demo, Start conversation | none | looks at the visitor, blinks, breathes | headline | none |
| Microphone prompt | click on Start, until `getUserMedia` answers | "Allow the microphone to start" | End (cancels), second click on Start ignored | none | looks at the visitor | browser prompt | denied or no microphone: banner with the reason, "Try again", "Play demo" |
| Connecting | microphone granted, until `conversation_initiation_metadata` | "Connecting…" | End | none | neutral, looks at the visitor | not yet | 8 s without metadata: banner "The voice service did not answer" |
| Listening (your turn) | metadata; or playback finished (new event); or server interruption | "Your turn" + "Say something" + microphone level meter | End, Mute | last answer stays, dimmed | looks at the visitor | the chip changes and the meter moves when they speak | none |
| Thinking | `user_transcript` | "Thinking…" | End, Mute | the visitor's sentence as "You"; the old answer is removed | looks slightly away (small gaze offset, new) | not their turn | no audio 10 s after the transcript: back to "Your turn" + "Please say that again" |
| Speaking | first audio chunk of an answer | "Speaking" + "Talk to interrupt" | End, Mute, Skip | current sentence, spoken part bright, rest dimmed | lips, eyes to the visitor, emotion | "Talk to interrupt" | none |
| Interrupted | server `interruption`, or Skip (local stop, then ignore the rest of that answer, see U-07) | "Your turn" | End, Mute | flash on the answer (keep it), then the corrected text | mouth closes within 150 ms (exists) | chip | none |
| Reconnecting | socket closed abnormally while live | "Reconnecting…" + "The connection was lost" | End | frozen | neutral, waits | chip | after the retry chain: banner "The conversation stopped" + "Start again" |
| Muted | Mute while live | "Microphone off" + "Press Unmute to talk" | End, Unmute (pressed) | normal | normal | chip replaces "Your turn" | none |
| Ended | End, or server end | "Conversation ended" for 3 s | Play demo, Start conversation | last answer for 3 s, then hidden | back to idle | none | none |
| Error | start failed, or stopped for good | none | Start conversation | none | idle | banner | "Try again", "Play demo" |
| Demo playing | click on Play demo | "Demo" | Stop demo; Start disabled | as in Speaking | as in Speaking, no microphone, no socket | not needed | clip missing: button hidden |

## 4. Component changes

Shared additions (features layer, so the UI stays passive):
- Events: `voice:session`, `voice:turn`, `mic:level` (0 to 1, about 10 per second, from the RMS of the chunks in `mic-capture.ts:80-94`), `demo:state`, `captions:progress` (text and spoken character count, both from `audio:chunk.alignment` and the AudioContext clock).
- Services: `conversation.playDemo()`, `conversation.stopDemo()`, `conversation.skip()` (replaces `interrupt()` for the UI).
- Error codes instead of finished sentences from `speech-backend.ts:23-25` and `raw-wss-client.ts:101,220`; the controller maps them to copy slots. Today these visitor texts bypass `copy.ts`, and the copy test does not see them.

| File | Change | CSS | Tests to change |
|---|---|---|---|
| `src/ui/user/conversation-dock.ts` | Buttons: Play demo / Stop demo, Start / End, Mute (only in a session), Skip (only while speaking). Follows `voice:session`, not `voice:state` (U-12, U-14, U-19). | `.dock-btn:disabled`, neutral `.btn-skip`, no label hiding at 1152 px | `a11y-dom.test.ts:192,212,218-220`, `states-recovery.test.ts:105-121` (button index), `ui-fixtures.ts` (new services), `ui-typography-targets.test.ts` (new buttons). `responsive-layout.test.ts` stays green: the 1152 px block still has other rules |
| `src/ui/user/status-pill.ts` | Becomes the state chip above the dock with hint and level meter; brand text stays top left as plain text. Text changes only when the state changes, not per chunk. Keep `role=status` on the chip text only. | new `.state-chip`; remove the pill glow | `a11y-dom.test.ts:103-108`, `ui-a11y-static.test.ts:59-60`, `lipsync-degradation-chip.test.ts` |
| `src/ui/user/captions.ts` | Hide the box without text but keep the `role=log` element in the DOM (a live region must exist before its content); clear the answer on `transcript:user`; text and spoken part from `captions:progress`, `agent_response` only as a fallback (the energy fallback has blanks instead of characters, `energy-fallback.ts`); keep flash and correction. | keep a dark backing of at least 82 % (needed over the patterned shirt), remove the clamp, `bottom` from `--target-min`. Words not spoken yet: `#9fb0c3` or lighter (5.51:1 over the lightest stripe, calculated); the grey in the previews gives only 4.18:1 | `a11y-dom.test.ts:94-101`, `states-recovery.test.ts:123-130`, `responsive-layout.test.ts:52` |
| `src/ui/user/connection-banner.ts` | Only channel for conversation errors; title depends on "could not start" or "stopped"; action "Play demo" when there is no microphone. Drop the toasts in `conversation-controller.ts:40,139`. | full width below 720 px, below the head | `states-recovery.test.ts:57,67-103`, `raw-wss-reconnect.test.ts:43-55` (expects "5 attempts" in the message), `conversation-controller-start.test.ts` |
| `src/ui/user/welcome.ts` (new) | Headline (h1), one sentence, privacy line; hides on the first session or demo, returns after a reload. | `.user-hero`; at phone width above the head | `copy.test.ts`, `ui-typography-targets.test.ts`, `container.test.ts` |
| `src/ui/user/algorithm-switcher.ts` | `visibleIn: 'studio'`; it is registered last (`container.ts:248`), so it becomes the fifth tab "Compare". Five tabs fit: two rows, as today (log `ux-08`). Tabs mount when opened, so the probe of `127.0.0.1:8000` leaves the page load. On `error` reset the status text and re-check. | `.user-algo` from `position: fixed` to normal flow; give `.btn` real colours (one rule fixes all 4 default grey buttons) | `container.test.ts:218` (4 tabs become 5), `compare-ui.test.ts` (text of the empty state) |
| `src/features/compare-controller.ts` | Emit the playing position, not the source, so blind mode and reveal agree. | none | `compare-controller.test.ts:338-351` (second row: LIVE played second expects 'playing-a' today) |
| `src/features/last-turn-buffer.ts` | Clear on `transcript:user` and on the first chunk of a new answer, not on `listening`. Must land together with U-05, otherwise Compare can never be enabled. | none | `compare-controller.test.ts:145-157` (LastTurnBuffer) plus one new test for the clear rule |
| `src/ui/user/user-settings.ts` | Build controls with current values on every open; label "Studio (developer tools)". | selects at full width | `a11y-dom.test.ts:141` stays 5; `ui-discoverability.test.ts:27-36` stays valid |
| `src/app/container.ts` | Esc only leaves presentation mode; register the welcome panel; Start and demo disabled until `avatar:loaded`. | presentation mode with `visibility: hidden`, captions stay | `container.test.ts:241-253` (line 250-251 expects Esc to enter the mode) |
| `src/features/scene-controller.ts`, `src/core/scene.ts` | Pedestal hidden until the avatar is loaded; no silent egg for visitors, emit `avatar:error`; "Reload" instead of the demo avatar. | loader centred in the avatar area | `container.test.ts:255-281` (retry loads the demo avatar today), `scene-controller-loading.test.ts` |
| `src/ui/studio/*` | × sets the mode to user; one left drawer at a time; section gaps; one A2F demo button; readable lock names; no visitor captions from calibration sentences. | `.viseme-chip-list` without the 170 px limit | `a11y-dom.test.ts` (tabs), `ui-tokens.test.ts` (dead selectors) |

What moves from the user layer to Studio: the LIVE and A2F switch, Compare A/B, blind mode, their status line and the A2F availability probe. The switch has no effect on a live conversation anyway (`animation-controller.ts:83-90` forces visemes for live answers). UI-01 names the "algorithm segment" as part of the user layer, so the owner must amend UI-01.

### Wireframe 1440x900 (previews `ux-08-MOCK-idle-1440x900.png`, `ux-08-MOCK-speaking-1440x900.png`)

```
+--------------------------------------------------------------------------------+
| Avatar                                                                  (gear) |
|                                                                                |
|                                  .-------.                                     |
|                                 /  head   \      eyes in the upper third       |
|   idle only:                   |           |     nothing overlaps the face     |
|   Talk to a 3D avatar,          \         /                                    |
|   live in your browser           '-------'                                     |
|   Its lips move in time      .---'       '---.                                 |
|   with its voice. You can   /     shirt       \                                |
|   interrupt it by speaking.                                                    |
|            +-----------------------------------------------------+             |
|            | I was built to show how a digital person can hold a |             |
|            | natural conversation, and you can stop me ...       |  bright =   |
|            +-----------------------------------------------------+  spoken     |
|                       ( o Speaking   Talk to interrupt )                       |
|                       [ End ]  [ Mute ]  [ Skip ]                              |
|                                   idle only: your voice goes to ElevenLabs ... |
+--------------------------------------------------------------------------------+
 dock: idle = [Play demo] [Start conversation]   demo = [Stop demo]
 error = banner at y 72, centred, 560 px, with Try again and Play demo
```

### Wireframe 390x844 (previews `ux-08-MOCK-idle-390x844.png`, `ux-08-MOCK-speaking-390x844.png`)

```
+------------------------------+
| Talk to a 3D avatar,  (gear) |  idle: headline; in a session: empty
| live in your browser         |
| Its lips move in time ...    |
|          .-------.           |
|         /  head   \          |  today's portrait framing, unchanged
|        |           |         |
|         \         /          |
|          '-------'           |
|      .---'       '---.       |
|  +------------------------+  |
|  | caption, max 3 lines   |  |  16 px text on a solid box
|  +------------------------+  |
|       ( o Speaking )         |  hint only above 720 px
|  [ End ]  [ Mute ] [ Skip ]  |  dock 268 px wide with labels
+------------------------------+
 errors: banner full width under the head, never over the dock
 idle: the privacy line goes under the headline
 height below 480 px (landscape phone): captions left of the face, dock right
```

## 5. Copy

Rules used: plain words, no product jargon in the user layer, no claim that is not true. "Listen" (planned in SHOW-01) is not used as a button label, because the avatar also "listens"; "Play demo" is unambiguous.

| Slot | Now | Proposed | Reason |
|---|---|---|---|
| `<title>` in `index.html` | Avatar 3D — Real-time Conversational WebGL | Talk to a 3D avatar in your browser | first thing a recruiter reads |
| meta description, og:title, og:description (new) | missing | A 3D avatar you can talk to in the browser: live voice, matching lips, and you can interrupt it. | link previews |
| `hero.title` (new) | | Talk to a 3D avatar, live in your browser | says what it is |
| `hero.body` (new) | | Its lips move in time with its voice. You can interrupt it by speaking. | the two features that impress |
| `hero.privacy` (new) | | During a conversation your voice goes to ElevenLabs. | true (`raw-wss-client.ts`), builds trust |
| `dock.demo` / `dock.demoAria` (new) | | Play demo / Play a short demo with sound | |
| `dock.demoStop` (new) | | Stop demo | |
| `dock.end` | End conversation | End (aria-label: End conversation) | fits every width |
| `dock.interrupt` | Interrupt | Skip | short; "Interrupt" is jargon |
| `dock.interruptAria` | Interrupt the agent's speech | Stop the avatar and take your turn | nobody knows "agent" (inline snapshot, `copy.test.ts:48`) |
| `status.listening` + `status.listeningHint` (new) | Listening… | Your turn / Say something | tells people what to do |
| `status.speaking` + `status.speakingHint` (new) | Speaking… | Speaking / Talk to interrupt | shows the best feature. Only true if the agent allows interruptions |
| `status.thinking` | Thinking… | unchanged | |
| `status.connecting` (new) | | Connecting… | U-04 |
| `status.micPrompt` (new) | | Allow the microphone to start | U-14 |
| `status.muted` + hint (new) | | Microphone off / Press Unmute to talk | U-09 |
| `status.reconnecting` + hint (new) | | Reconnecting… / The connection was lost | U-16 |
| `status.demo`, `status.ended` (new) | | Demo / Conversation ended | |
| `status.idle` | Ready | not shown | the buttons say it |
| `captions.you`, `captions.agent` | YOU: / AGENT: | You / Avatar | plain words |
| `captions.empty` | — | removed | no empty box |
| `errors.connection.title` | The conversation could not start | unchanged, only for a failed start | correct there |
| `errors.connection.stoppedTitle` (new) | | The conversation stopped | drop in mid-conversation |
| `errors.mic.denied` (new slot, text now in `speech-backend.ts:23`) | Microphone access is blocked. Allow it via the icon in the address bar, then press Start again. | Your browser blocks the microphone. Click the icon next to the address, allow the microphone, then press Try again. | the banner button is "Try again" |
| `errors.mic.missing` (new, now `speech-backend.ts:25`) | No microphone was found. Connect one and press Start again. | No microphone found. Connect one, or play the demo without it. | gives a way on |
| `errors.agent.unreachable` (new, now `raw-wss-client.ts:220`) | Could not reach the voice agent after 5 attempts (…). Check your connection and try again. | The voice service did not answer. Check your internet connection and try again. | no internals |
| `errors.agent.rejected` (new, now `raw-wss-client.ts:101`) | The voice agent rejected the connection (reason). | This voice agent is not available right now. | the raw reason goes to the console and Studio |
| `loader.avatar`, `loader.avatarProgress` | Loading 3D avatar… {percent}% | Loading the avatar… {percent}% | |
| `loader.avatarPreparing` (new) | | Almost ready… | 3.3 s after 100 % today |
| `errors.avatarRetry` | Load demo avatar | Reload | the "demo avatar" is the egg |
| `settings.presetLabel` | Scene preset: | Background: | plain word |
| `settings.studioMode` | Studio mode | Studio (developer tools) | says who it is for |
| `algo.empty` (Studio) | Nothing to compare yet — have one conversation turn or play the demo, then come back. | Nothing to compare yet. Let the avatar answer once, then compare. | correct after the buffer fix |
| `compare.a2fDownToast` (Studio) | A2F unavailable — check the service URL in Studio → A2F. (Failed to fetch) | The A2F service does not answer at {url}. | shown in the tab itself |
| `session.lockLabel` | {key} (locked for user) with raw keys | Volume, Theme, Background, Animation source, Studio mode | readable |
| `animation.calibrationLabelPrefix` | [Calibration test EN] in visitor captions | not sent to captions | test text is not a conversation |

## 6. Accessibility

Automatic check (axe-core, all rules, 1440x900 unless noted):

| State | Rules violated / nodes |
|---|---|
| Idle dark, listening, thinking, speaking, banner + toast, user layer light, error at 390x844 | 1 / 4 each: `region` (canvas, brand, segment, label outside landmarks) |
| Studio: Animation, A2F, Session, Scene | 1 / 4 each: `region` |
| Studio with Visemes open, Studio with Inspector open | 2 / 5 each: `region` + `landmark-unique` (unnamed `aside`) |
| Settings dialog, dark and light | 0 |
| Idle, "needs review" | `color-contrast` x6 (text over the canvas, axe cannot decide) |

| Area | Evidence | Fix |
|---|---|---|
| Landmarks, headings, canvas | three `aside` elements, no `main`; only h3 titles of hidden drawers; canvas without role and name (log `ux-07`) | U-23 |
| Tab order | Start, LIVE, Blind mode, Settings, then out (disabled buttons are skipped). Logical, but two of four stops belong to the A/B panel (log `ux-05`) | U-03 leaves: Play demo, Start, Settings |
| Focus visibility | every stop has a 2 px accent outline (`ux-05-focus-first.png`); the dialog returns focus to the gear | keep |
| Presentation mode | focus on invisible controls works and Enter activates them (log `ux-05`) | U-17 |
| Live regions | 105 DOM changes inside the status element while one answer of 35 chunks streamed; the same error in two `role=alert` elements; the agent's text is announced while the avatar speaks it | write only on change; one error channel; captions stay `polite`, but the answer is added once, when complete |
| Contrast (measured on rendered pixels, approximate) | "Show controls" 2.5:1; disabled Compare 1.4:1 (disabled controls are exempt, but it is the only text there); pill text 5.3:1, hint 7.0:1 | opacity 0.7 for the button; the rest passes |
| Reduced motion | 3 running CSS animations (the endless pulse dot and two short button transitions); with reduced motion 0 (log `ux-05`) | keep; the state chip meter must respect it too |
| Target size | dock, segment and gear 44 px high; the 13x13 px checkbox has a 44 px label around it | keep |
| Zoom | 150 % on 1440x900 (960x600 CSS px): no overlap, nothing clipped, labels hidden (`ux-07-zoom150-speaking.png`) | U-18 |

## 7. What must stay, and what not to do

Keep:
- The barge-in feedback: flash on the interrupted line and the corrected text (`ux-02-interrupted-flash.png`). It is the clearest proof that interruption works.
- The native settings dialog (0 axe findings, Esc, focus return) and the focus ring.
- The caption box background. A version without it was tested and is hard to read over the patterned shirt (`ux-06-MOCK-speaking-1440x900.png`).
- Microphone errors that name the reason, and the retry button in the banner.
- Copy registry, tokens, panel registry and the static tests around them. They are the reason that most fixes here are small.
- The reduced-motion rules, the loading percentage, and a free face at every desktop size (no overlap with the head box from 960 to 1920 px).
- The `voice:state` values for embedding pages.

Do not:
- play sound without a click;
- add a tour, a chat log or more panels to the user layer;
- add a UI framework or a separate mobile layout;
- make the A/B panel "nicer" for visitors. In production it cannot work.

## 8. Rejected ideas

| Idea | Why not |
|---|---|
| Avatar speaks silently on load ("attract mode") | Lip-sync runs on the AudioContext clock, which is suspended until a click. It would need a second clock |
| Demo voice from the browser's own speech synthesis | gives no audio stream and no character timing for the lips; the voice differs on every computer |
| Sample tones from Studio as the visitor demo | they are 140/280/420 Hz tones, not a voice; worse than no demo |
| Push-to-talk as the default | slower than the working voice detection, and it hides the interruption feature |
| Captions without a box, film style | tested, unreadable over the shirt |
| Headline as static HTML in `index.html` | breaks the rule that `index.html` has no visible copy (`copy.test.ts:269-272`); JS mounts the UI long before the avatar is ready |
| Full transcript panel for visitors | the avatar should stay the centre; captions carry the current sentence |
| Video fallback for browsers without WebGL | larger work; worth revisiting once the hero recording (SHOW-10) exists |

## 9. Acceptance checks (mock harness, `tmp-func\ux-lib.mjs`)

New selectors are proposals: `.user-hero`, `.btn-demo`, `.btn-skip`, `.state-chip[data-state]`. "Today" is the measured value.

| # | Setup and action | Expected | Today |
|---|---|---|---|
| 1 | user mode, idle | `.user-algo` count 0; `.user-hero h1` visible; `.user-captions` not visible | 1; none; visible |
| 2 | idle, `.btn-demo` click (mic `none`, agent `refuse`) | within 1.5 s: chip `demo`, `__ux.audio.length` > 0, captions not empty; `agent.connections` 0 | no button |
| 3 | GLB throttled to 5 Mbit/s | `.btn-call` disabled until the loader hides; no pixel of the pedestal in the loading screenshot | enabled; slab |
| 4 | `context.route('**/avatar.glb', 404)` | `.loader-error` visible with a text; `.btn-call` disabled | egg, "Ready" |
| 5 | click Start, `getUserMedia` delayed 1.5 s, second click | chip `mic-prompt`; the session starts after the prompt | "Ready"; start cancelled |
| 6 | agent `silent` | chip `connecting`; banner within 10 s | "Listening…" at 25 s |
| 7 | agent `refuse` | banner within 10 s | 31.8 s |
| 8 | `say()` then wait `totalMs` + 700 ms, no vad event | chip `listening` | "Speaking…" |
| 9 | `say(…, {chunkMs:400, gapMs:400})`, click `.btn-skip` after 2.2 s | at most 1 buffer started after the click; chip stays `listening` | 11 buffers |
| 10 | Mute, End, Start | `agent.micChunks` grows within 1.5 s | 0 |
| 11 | long answer (389 characters), screenshot at 80 % of the audio | the visible caption contains the character spoken at that moment (index 311) | shows up to 250 |
| 12 | mic denied, then working mic, "Try again" | one visible `[role=alert]` during the error, none after recovery | 2, then 1 |
| 13 | `agent.drop(1011)` while live | chip `reconnecting` within 500 ms | "Speaking…" |
| 14 | Esc at idle; H; Tab 10 times | no presentation mode; mode on; focus never on a control with opacity 0 | mode on; focus on hidden Start |
| 15 | H while the avatar speaks | captions opacity 1 | 0 |
| 16 | 390x844, 844x390, 1152x648, 1280x720, 1440x900: idle, speaking, error | `geometry().overlaps` empty; head overlap 0 % (844x390 needs the landscape rule) | see U-20; captions cover 10 % of the head at 844x390 |
| 17 | 1152x648 | `.dock-btn .btn-label` visible | hidden |
| 18 | idle | every `.dock-btn:disabled` has `cursor: not-allowed` and opacity below 0.6; `.btn-skip` not in the DOM unless speaking | pointer, 1 |
| 19 | blind compare, `Math.random` pinned to 0.9, `/predict` mocked | the chip highlighted during the A2F track is the one revealed as A2F | inverted |
| 20 | Studio ×, then Settings | checkbox off; one click opens Studio | on; two clicks |
| 21 | Studio demo during a live session | `.btn-call` says End while `agent.micChunks` grows | "Start conversation" |
| 22 | axe in all states above | 0 violations | 1 or 2 rules |
| 23 | documented order: `say(text, {response: false, gapMs: 200})`, `agent.send({type: 'agent_response', …})` 1.2 s later | the caption never shows the previous answer while the avatar speaks | previous answer for 1.4 s |
| 24 | same order, click `.btn-skip` before the text arrives | the late `agent_response` does not restart the skipped audio | no such button; Interrupt fails check 9 |

## 10. Not verified, limits

- No real agent was used. Open questions for a real session: does the owner's agent send `vad_score` and `agent_response_complete` (the documentation says that the second must be enabled in `client_events`; for `vad_score` it does not say so), do the chunks of one answer share an `event_id` (the harness assumes it), does it allow interruptions (needed for "Talk to interrupt"), and how far ahead does the server stream? U-07 shows the effect with chunks arriving at speaking speed; if the server sends the whole answer at once, the effect is smaller.
- Dev server only. The production build (CSP, load time without dev modules) was not run; the CSP effect on A2F comes from the lead's facts.
- Load times come from Chrome's network throttling against localhost, with the cache off.
- No screen reader, no real phone, no touch, no Firefox or Safari. Zoom was emulated by viewport size.
- Sound was muted in the harness, so audio quality was not judged. "Mouth motion" is a pixel difference between two screenshots, not a lip-sync measurement.
- The head box used for overlap percentages is a fixed fraction of the viewport, measured once at 1440x900.
- The mocks check layout and legibility only. The framing preview scales the canvas image; the real camera change must be checked with the renderer.
- The demo clip is not in the repo yet (SHOW-01); the lead was testing candidates while this was written (`tmp-func\lead\e2e-clip.mjs`). A TTS provider with character timestamps would also do; that is a question for workstream 2.2.
- The `avatar:say` embed path was judged from code (same function as the Studio demo), not run in an iframe.
