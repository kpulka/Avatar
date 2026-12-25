# v1.3 research 03: lead audit and decisions

Date: 2026-12-25. Input: reports 01 (architecture), 02 (function), 02a (UI/UX), 02b (stack, models, cost), a read-only review by a second model family (codex, 14 findings) and the lead's own probes. Base commit `31a301e`.

This file decides what is built, in which order, and who has the last word. Where a report and this file differ, this file counts.

## 1. Verdict

1. The reports are sound. I re-checked every P1 and P2 claim that leads to a code change, with a browser probe or in the code, and none was wrong. Three conflicts between the reports are settled in section 3.
2. The app has one structural weakness: the state of the conversation and the control of the sound have no single owner. Most of the serious bugs come from that, so the ownership work (Phase 21) is the core of the refactoring.
3. The first iteration (Phases 19 to 22, milestone v1.3) makes the conversation truthful and gives it that structure. The larger splits (face controller, settings table, lazy studio, toolchain) wait for the second analysis. They are listed in section 6 so that nothing gets lost.
4. Nothing that changes how the avatar looks is merged without the owner. Such changes are prepared on a separate branch with pictures.

## 2. How the claims were checked

| Claim | Check by the lead | Result |
|---|---|---|
| Late audio after an interruption is played (A-02, S-06) | unit probe and browser probe on the production build | confirmed: 1 of 1 late chunk plays after a server interruption, 3 of 3 after the Interrupt button |
| The app calls the agent again after a hang-up (A-01) | browser probe: close code 1000 | confirmed: second conversation opened, microphone stays open |
| State shown to the visitor is wrong (A-03, U-04, U-05, U-14, U-16, U-19) | 8 browser probes | confirmed in all 8 |
| Mute survives into the next call (A-08, U-09) | browser probe | confirmed: 0 chunks sent |
| Start, stop, start in the microphone prompt ends with nothing (A-07) | browser probe | confirmed |
| Prebuffer inserts gaps (A-10) | browser probe | confirmed: 20 ms gap for a chunk that arrived 60 ms early |
| Lip timing is made worse by the rescale (F-01, A-05) | both measuring scripts run again on 7 real clips, 40 chunks | confirmed: letters are off by 98 ms on average, 457 ms at worst; with rule A 0 to 6 ms on average, 53 ms at worst |
| Loading percentage exceeds 100 (F-09) | browser probe behind a compressing server | confirmed: 272 % |
| Missing avatar file ends in a faceless egg (U-08) | browser probe | confirmed |
| Chest and head are not found (A-18) | node list of the shipped file | confirmed: there is no `Avatar_Torso`; the file has `Head`, `Neck`, `Spine2` |
| Model prices (S-11) | ElevenLabs price calculator called again | confirmed: GPT-6 Luna $0.00110, Claude Haiku 5.5 $0.00121, Gemini 3.5 Flash $0.01863 per minute |
| GitHub Pages compresses `.glb` files | response headers of threejs.org, which runs on GitHub Pages | confirmed |
| Stored settings, import, panel errors, morph names, blink clock, audio unlock (A-06, A-11, A-12, A-14, A-15, A-19) | code read | confirmed |

The acceptance suite of the lead has 36 browser probes. On the base commit 2 pass: a short pause inside an answer does not flicker, and Mute stops the voice. It is the measure for the first iteration. (A first run showed 4. One probe matched single words instead of the phrase that is being spoken, and one depended on the moment of the click. Both were corrected before any product code changed.) Two probes for an embedding page were added after the plan review: a conversation with a loaded avatar works today, and a conversation without an avatar can be started today, which is wrong. The review of Phase 22 added five more and made two stricter: a second try after a blocked microphone, a goodbye that is heard to its end, the first screen in a small frame, a start during the demo, and a clean Studio. So the suite has 43 probes, and one more for the public build. The base passes 4 of the 43.

## 3. Conflicts and final decisions

| ID | Question | Decision |
|---|---|---|
| D-01 | Rule for the lip timing (A-05: 5 % and letter anchors; F-01: 90 to 110 %, else scale the whole chunk) | F-01, "rule A". It was measured on real clips. The speech bounds leave the live path and are deleted if nothing else uses them. |
| D-02 | When does a skipped answer end (A-02: reply id; 02a: text events; 02b: `is_final`) | Drop audio until the first of: `is_final`, `user_transcript`, `agent_response_complete`, an interruption by the server, 2 s without a chunk. Never use `agent_response` and never compare ids for a local skip. For a server interruption drop audio with a lower `event_id`, as the vendor SDK does. |
| D-03 | End of an answer | The queue has been heard and either `is_final` was seen or 300 ms passed without a chunk. |
| D-04 | Smaller avatar file (A-47 sparse 7.44 MB; S-09 meshopt and WebP 2.36 MB) | The owner decided on 2026-11-19 to keep the original file, so the shipped file does not change. Sparse storage brings nothing on hosts that compress. The meshopt variant goes to the owner branch with pictures and numbers (D-09). |
| D-05 | Compare and the LIVE / A2F switch | They move to the Studio. UI-01 was written so that a panel can change its layer with one field. The panel cannot work in a production build, and the switch has no effect on a live answer. UI-01 is amended and flagged for the owner. |
| D-06 | Session, turn and playback | Report 01 section 6: `SpeechOutput`, `VoiceSession`, `VoiceBackend`. `voice:state` keeps its four values for embedding pages, a new `voice:session` event carries the full state. |
| D-07 | Button names | "Play demo", "End", "Skip" as in 02a section 5. "Listen" is not used. |
| D-08 | Public build | A build flag removes the bundled agent id and shows "Play demo". Start appears only when the visitor enters an agent id. This makes the owner decision of 2026-11-19 true in code. |
| D-09 | Changes to the look: breathing and head bones (A-18), saccades (A-29), skin value (F-07), framing (U-15), gaze during a conversation (U-22), small avatar file | Prepared on the branch `agent/v1.3-visual-options`, one commit each, with pictures before and after. Not merged. On the main line the 3D picture must stay identical (visual lock, 10 frames, 0 differences). |
| D-10 | Clip for "Play demo" | Done: two takes through fal.ai with the stock voice "George", $0.033 in total. Chosen: Eleven v4, 12.6 s, word restarts 34 ms off on average (the other take: 49 ms). The text has no digits and does not mention Start. The owner can replace the clip with one command. |
| D-11 | `playwright-core` as development dependency | Yes. No browser download, no effect on the product. |
| D-12 | Event and copy names are not checked by the compiler (lead finding L-08) | Fixed in 19-01: unknown event names and unknown copy slots must not compile. |
| D-13 | Signed URL (ROB-03) | Not built now. Without a server there is no signer. The mark in REQUIREMENTS is corrected. |
| D-14 | Build tools (WP-17), planned for the second iteration | Pulled forward as plan 19-04, because later plans change dependencies and build options anyway. Vite 8 and TypeScript 6.0 need two CSS lines, one build option and one test fix. A build takes 1 to 3 s instead of 7 to 9 s; the 3D picture and the computed styles are the same. Vitest stays at 4.1: version 5 does not support Node 25 and was not faster in alternating runs. |
| D-15 | The visitor must know that it is an AI | One visible sentence on the first screen, also in the public build and in the embedded page (22-03, 22-07). Reason: EU AI Act, Article 50(1) and (5), in force since 2 August 2026. |

## 4. Accepted work, first iteration (milestone v1.3)

| Phase | Goal in one sentence | Takes in |
|---|---|---|
| 19 Safety net and true documents | A browser check runs the real app in the repo and in CI, names are checked by the compiler, and no document claims what the code does not do | AP-00, AP-08, AP-09, WP-00, WP-15 (documents), L-08 |
| 20 Correct signal path | What the server sends is played, shown and dropped as the protocol says, with exact lips, a clean microphone and an honest loader | AP-01 to AP-07, AP-11, AP-18 (without the look), WP-01 to WP-05, WP-12 |
| 21 One owner each | One object owns the sound, one owns the conversation, one interface describes a voice provider | AP-10, AP-12, tool list of AP-13, WP-06, WP-19 |
| 22 User layer and public demo | A visitor without microphone and agent understands the page and makes the avatar speak with one click | WP-07 to WP-10, WP-14, public build of 18-05 |

### Plans

| Plan | Title | Wave | Takes in | Written by |
|---|---|---|---|---|
| 19-01 | Preparation: log level, English leftovers, names checked by the compiler | 0, alone | AP-00, L-08 | architecture lead |
| 19-02 | Browser smoke check in the repo and in CI | 1 | AP-08, WP-00 | architecture lead |
| 19-03 | Documents tell the truth | 1, merged last | AP-09, WP-15 (documents) | architecture lead |
| 19-04 | Current build tools | 0, after 19-01 | WP-17 | lead |
| 20-01 | Protocol truth | 1 | AP-01, WP-04 | architecture lead |
| 20-02 | Mouth and playback timing | 1, after 20-01 in the same worktree (both touch `speech-backend.ts`) | AP-02 without the emotion layer, WP-01 | architecture lead |
| 20-03 | Spoken form for the mouth | 1 | WP-02 | functional lead |
| 20-04 | Truthful compare | 1 | AP-03 | architecture lead |
| 20-05 | Safe settings | 1 | AP-04 | architecture lead |
| 20-06 | Shell fixes | 1 | AP-05 | architecture lead |
| 20-07 | Microphone: release, low-pass filter, worklet | 1 | AP-06, AP-11, WP-05 | architecture lead |
| 20-08 | Avatar rig and honest loader. Owns `container.ts` in wave 1 | 1 | AP-07, WP-03 without the new file | architecture lead |
| 20-09 | Emotion words and frame-rate independent easing | 1 | WP-12, A-21 (emotion layer) | functional lead |
| 20-10 | Renderer details without a visible change | 1 | A-30, A-33, A-34 | architecture lead |
| 21-01 | One owner of playback | 2, alone | AP-10 | architecture lead |
| 21-02 | One owner of the conversation, one interface for a voice provider, tool list | 3, alone | AP-12, WP-06, WP-19, `set_emotion` | architecture lead |
| 22-01 | Compare and engine switch in the Studio | 4 | WP-07 | functional lead |
| 22-02 | State chip, dock and one error channel | 4 | WP-08 (U-11, U-12, U-13, U-14, U-16, U-18) | functional lead |
| 22-03 | First screen, loading, presentation mode, landmarks, small screens | 5 | WP-08 (U-02, U-06, U-17, U-20, U-23, U-26) | functional lead |
| 22-04 | Captions that follow the voice | 5 | WP-09 | functional lead |
| 22-05 | Studio polish and own agent in Settings | 6 | WP-14 | functional lead |
| 22-06 | Play demo | 4 | WP-10, 11.2-03, SHOW-01 | functional lead |
| 22-07 | Public build without a live agent | 6 | code part of 18-05 | functional lead |

### Interface contract between Phase 21 and Phase 22

Both leads plan against these names. A change needs a note in both phases.

```ts
// app/app-types.ts, events
'voice:session': { phase: 'off' | 'mic-prompt' | 'connecting' | 'live' | 'reconnecting'; turn: 'user' | 'thinking' | 'agent'; muted: boolean };
'voice:state':   'idle' | 'listening' | 'thinking' | 'speaking';   // derived from voice:session, kept for embedding pages
'voice:error':   VoiceErrorCode;                                   // a code; copy.ts holds the sentence
'demo:state':    'off' | 'loading' | 'playing';                    // added by 22-06
'mic:level':     number;                                           // 0 to 1, about 10 per second, added by 22-02
// AppServices.conversation
start(): Promise<void>; stop(): Promise<void>; toggleMute(): void; skip(): void;   // skip() replaces interrupt() for the UI
playDemo(): Promise<void>; stopDemo(): void;                                       // added by 22-06
// features/speech-output.ts, the only caller of playChunk and hardStop
type SpeechOwner = 'live' | 'demo' | 'compare' | 'studio';
```

Rules that belong to these names (added after the review of Phase 22):

- C1. `speech:interruption` means: queued sound was cut before it had been heard. Only `SpeechOutput` emits it, once per cut, for every reason. It does not fire when everything was heard.
- C2. `audio:chunk` comes for the owners `live`, `demo` and `studio`, not for a replay by Compare.
- C3. A correction by the server goes only to the embedding page, not to `transcript:agent`.
- C4. When the connection drops, sound that has arrived is heard to its end, the phase is `reconnecting`, the mute stays, and the microphone sends nothing until the new conversation is ready.
- C5. When the agent hangs up, the phase is `off` at once and the last sentence is heard to its end.
- C6. The compare service has `cancel()`, which is safe at any time.

## 5. Rejected or corrected

| Item | Reason |
|---|---|
| S-15 happy-dom | already withdrawn by the functional lead; the gain was an effect of the file cache |
| A-47 sparse avatar | 4.32 against 4.30 MB after compression, and the owner keeps the original |
| S-20 trial of another voice provider | no return below about 1,000 minutes per month. The `VoiceBackend` interface keeps the door open |
| A new language model as a code change | it is one setting in the agent's dashboard. It goes on the owner list |
| New libraries for state, UI or dependency injection | both reports agree: the present helpers are enough |

## 6. Candidates for the second iteration

To be confirmed or dropped by the analysis after the first iteration: AP-14 (split of the face controller), AP-15 (typed settings table), AP-16 (scope and lazy studio), AP-13 (agent configuration in the repo), WP-13 (session recorder), WP-18 (model evaluation over an OpenAI-compatible address, usable with Nebius), WP-20 (three r188).

## 7. For the owner only

1. ElevenLabs dashboard: allowlist, limits, language model, client events (02b, sections 5.5 and 11).
2. The visual branch (D-09): look and decide.
3. UI-01 amendment (D-05) and the voice of the demo clip (D-10): confirm or change.
4. One recorded real session of 2 to 3 minutes. It answers four open questions about the live agent: do the chunks of one answer share an id, does `is_final` arrive, how do digits and tags arrive, which close code follows a hang-up.

## 8. Rules for the plans

- Each plan has one goal, a file list that no other plan of the same wave shares, and a check that a script can run. Front matter: `phase, plan, type, wave, depends_on, files_modified, allowed_paths, forbidden_paths, verify_cmd, oracle_type, max_retries, autonomous, requirements, created`.
- A test may change only if the plan names it and says which wrong behaviour it pins. All such tests are listed in the phase summary.
- Every bug fix starts with a test that fails.
- After two failed attempts at `verify_cmd` the agent stops and reports.
- The result of a plan is checked by someone who did not write it, against the plan.
- `ARCHITECTURE.md` changes in the same commit as the structure it describes.
