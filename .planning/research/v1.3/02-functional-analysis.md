# 02 Functional analysis (v1.2): what to improve, ranked by return

Scope: product behaviour, UI and UX, voice stack, models, cost. Analysis and proposal only; no product file was changed. Date of all measurements and web facts: 2026-12-25, working copy at `e0075ce`.
Details: `02a-ui-ux-analysis.md` (IDs `U-xx`), `02b-stack-models-cost.md` (IDs `S-xx`). My own findings have the IDs `F-xx` (section 3).

Labels: **[M]** measured here, **[D]** from official documentation, **[E]** estimate. Scripts are in `L:\tmp\claude\s\484526048109\scratchpad\tmp-func\lead\`, screenshots in `...\scratchpad\shots\`. No session with the owner's ElevenLabs agent was opened: every conversation ran against a mock server.

## 1. Verdict

1. **The core works.** A production build holds a complete conversation against the mock agent, the lips follow the sound, interruption reacts. What holds the product back is the first impression, six moments in which the screen says something untrue (U-04, U-05, U-09, U-14, U-16, U-19), and one timing error that we make ourselves. Most fixes are small and cost nothing to run.
2. **Largest gain for the least work:** stop correcting lip timing that is already right (F-01). The error at a word start after a pause falls from 137 to 42 ms.
3. **A visitor of the public page cannot hear the avatar today (U-01), and a build for GitHub Pages would show a faceless egg (F-06).** Both are solved technically. A clip with real timing costs about $0.05 for three takes and needs no ElevenLabs key.
4. **Cost:** $0.0986 to $0.0811 per minute (-18 %) through one setting in the dashboard, if the agent uses the default language model. After that 98.6 % of the price is the voice fee, so Nebius or any other language model can save at most $0.0005 per minute.
5. **A real price cut needs another voice provider** (Inworld, about $0.012 per minute, known from documents only). At 100 minutes per month the whole bill is about $8, so this does not pay now. A clean provider interface keeps the option open.
6. **No library has to be replaced.** The upgrades are maintenance, not return. They go last.
7. **Largest open risk:** nobody has seen the messages of the live agent. One recorded session of 2 to 3 minutes settles six open points (F-12).

## 2. All proposals, ranked by return

Rank = gain for a visitor or for the owner's bill, divided by effort. S = one or two files with their tests, M = several files or a new module, L = a new subsystem or vendor. "Cost" is the change of the running cost. WP = work package in section 6.

| Rank | IDs | Proposal | Gain | Effort | Cost | Risk | Confidence | Evidence | WP |
|---|---|---|---|---|---|---|---|---|---|
| | | **A. Do first** | | | | | | | |
| 1 | F-01, S-02 | Keep lip timing that is already right | Word starts after a pause 137 to 42 ms; 38 % of the letters no longer displaced | S | 0 | low for clips; live agent not seen | high / medium | F-01 | 01 |
| 2 | F-06, U-08 | Asset paths that work under `/Avatar/`; a visible error instead of the egg | The public page shows the avatar at all | S | 0 | low | high | F-06 | 03 |
| 3 | F-08, S-12 | Limits and host allowlist for the public agent | Worst case per day: from "until the credit is empty" to $12 | S, owner | 0 | none | high | F-08, 02b 5.5 | 15 |
| 4 | U-07, S-06 | Skip and interruption really stop the avatar | 4.40 s of speech after the click to at most one buffer | S | 0 | low | high | 02a U-07, F-04 | 06 |
| 5 | U-19 (guard) | The microphone never sends while the screen says "Ready" | 23 chunks in 2.0 s to 0; privacy | S | 0 | low | high | 02a U-19 | 06 |
| 6 | U-01, S-01, S-21 | "Play demo": recorded voice, real timing, one loudness | A visitor without microphone hears the avatar with one click; unblocks 11.2-03, then 18-05, 11.2-09, 13-03 | S plus the clip | 0 (about $0.05 once) | the voice is taste | high | 02b 8 | 10 |
| 7 | S-11 | Language model GPT-6 Luna, Claude Haiku 5.5 as fallback | $0.0986 to $0.0811 per minute | S, owner | -6 to -18 % | small test, 5 prompts | medium | section 4 | 15 |
| 8 | S-09, S-10, S-17, F-09, F-10 | Small avatar file, true percentage, unused Draco loader removed | Avatar visible after 1.5 instead of 2.5 s (20 Mbit/s), 4.2 instead of 7.9 s (5 Mbit/s); counter no longer up to 277 % | M | 0 | medium: 3D asset, the owner should look | high | F-09, F-10 | 03 |
| 9 | U-03 | A/B panel to Studio, status and blind labels repaired | Removes a dead panel and two console errors per page load; most overlaps on phones disappear | S | 0 | low | high | 02a U-03 | 07 |
| 10 | U-04, U-05, U-09, U-14, U-16, S-07 | States that are true | Dead agent visible after 8 instead of 31.8 s; "Your turn" right after the answer instead of only when the visitor makes a sound; mute does not survive into the next session | M | 0 | medium: central file | high | 02a | 04, 06 |
| 11 | U-02, U-06, U-12, U-13, U-26 | A first screen that explains itself | Headline, no empty caption box, no brown slab while loading, disabled buttons look disabled, state next to the buttons | S each | 0 | low | high | 02a | 08 |
| 12 | F-04, S-05, S-08 | Correct protocol messages | Valid start message, pong without extra delay, client tools answered; base for ranks 4, 10 and 18 | S | 0 | low | high | F-04, 02b 4 | 04 |
| | | **B. Next** | | | | | | | |
| 13 | F-02, S-03, S-04 (lips) | The mouth speaks numbers and skips stage directions | In the number clip 2.9 s of 6.8 s of speech had no mouth shapes | M | 0 | low | high for clips | F-02 | 02 |
| 14 | F-07 | Skin roughness applied once | Near-white pixels on the head 1.85 to 0.13 %; no plastic look | S | 0 | taste | high | F-07 | 11 |
| 15 | U-10 | Captions follow the voice | Today 139 of 389 characters of a long answer are never visible | M | 0 | low | high | 02a U-10 | 09 |
| 16 | F-12 | Session recorder and one real session | Settles six open points, gives real fixtures | S | about $0.25 once | contains speech, stays local | high | F-12 | 13 |
| 17 | U-11 | One channel for errors | Today every error twice; on a phone the toast covers Start | S | 0 | low | high | 02a | 08 |
| 18 | F-03, S-04 (emotion) | An emotion that fits: first word boundaries and negation, then audio tags | No smile at "not happy"; tags are exact in time and free | S, then M | 0 | tags need a real session | high / medium | F-03, 02b 7.4 | 12 |
| 19 | U-15, U-22 | Larger face, eye contact | Head 14 % larger, eyes at 30 instead of 39 % of the height | S | 0 | taste | medium | 02a | 11 |
| 20 | U-17, U-18, U-20, U-23 | Presentation mode, labels on small laptops, phones, landmarks | Esc no longer hides the interface; labels at every width; 0 axe findings | S each | 0 | low | high | 02a | 08 |
| 21 | F-05, S-14 | Microphone: low-pass, worklet, silence while muted | Blocks of 25 instead of 85 ms; folded noise gone | M | 0 | medium: Firefox, Safari | high for the defect; effect on recognition unknown | F-05, 02b 3.5 | 05 |
| 22 | F-11 | Documents corrected | Public claims match the code | S | 0 | none | high | F-11, 02b 4.3 | 15 |
| 23 | S-22 | Fade of 20 to 50 ms when the voice is cut | A possible click disappears | S | 0 | none | low, nobody listened | 02b | 06 |
| | | **C. Maintenance and later** | | | | | | | |
| 24 | S-16 | Vite 8, Vitest 5, TypeScript 6.0.3 | Supported versions; build 5.2 to 1.1 s (median of 3 alternating runs) | M | 0 | low | high | 02b 3.1 | 17 |
| 25 | S-13 | Evaluation script for language models | A model change becomes a measured decision | M | $0.01 per run | none | high | 02b 7.2 | 18 |
| 26 | S-18 | One timing type behind a provider interface | The next provider is an adapter | M | 0 | belongs to the architecture plan (report 01) | medium | 02b 7.5 | 19 |
| 27 | U-21, U-24, U-25 | Studio polish | Opens with one click, shows true values | M | 0 | low | high | 02a | 14 |
| 28 | S-19 | three r188 | Current engine | M | 0 | changes the look | medium | 02b 3.2 | 20 |
| 29 | S-20 | Trial of the Inworld Realtime API | Pays from about 1,000 minutes per month ($69 saved) | L, owner | about -85 % | new vendor, backend, voice unknown | low, documents only | 02b 5.7, 6 | 21 |
| - | S-15 | happy-dom instead of jsdom | None: not confirmed (section 7) | S | 0 | - | high | section 7 | dropped |

## 3. Findings by the functional lead

These are new, or they correct or extend 02a and 02b.

### F-01 The lip timing is made worse by our own correction step
`speech-backend.ts:118-126` stretches the character times of every chunk so that the first character starts at the first audible sound and the last one ends at the last audible sound (`rescaleAlignmentToAudio` with `detectSpeechBounds`, added in plan 17-03). In real ElevenLabs timing a full stop, comma or space carries the pause. The step therefore pushes the pause into the words.

| 7 real clips, 40 chunks, 4 speech models [M] | as delivered | our step today | rule A | rule B |
|---|---|---|---|---|
| Error of a word start after a pause, mean / p90 / max | 42 / 85 / 95 ms | 137 / 347 / 412 ms | as delivered | as delivered |
| Letters moved by more than 80 ms | 0 % | 38 % | 0 % | 0 % |
| Letter error when the timing is artificially wrong (x0.6 to x2.0), mean | - | 47 to 98 ms | 5 to 6 ms | 7 to 15 ms |
| same, worst letter | - | 490 ms | 53 ms | 457 ms |

Both rules keep the timing when it already covers 90 to 110 % of the chunk. Otherwise **rule A** scales the whole chunk (the behaviour before 17-03); **rule B** still uses the audible bounds when the text has no pause character at its edges.
**Recommendation: rule A.** The worst case of rule B is a whispered phrase ("keep it between you and"): its quiet half is below the energy threshold, so the detected "end of speech" is wrong by half a second.
Price of rule A: three synthetic tests from 17-03 must be rewritten (two in `alignment-rescale.test.ts`, one in `speech-backend.test.ts`), the other 157 of 160 tests in the 8 affected files stay green. Those three describe exactly the assumption that real audio disproves. Rule B needs no test change. Both were run in memory, without touching the repo [M].
Why nobody noticed: `17-03-SUMMARY.md`, point 7, says that this change still needed a check with a real session.
Limit: the clips come from the text-to-speech endpoint. For the live agent, `alignment-rescale.ts:4-8` records ratios of 0.56 to 2.5. One recorded session (F-12) is needed to confirm the gain there.
Scripts: `rescale-check.mjs`, `rescale-outlier.mjs`, `vitest.patch.config.mjs`.

### F-02 The mouth stops at digits and speaks stage directions
`docs/3:15` and `17-CONTEXT.md:106-107` say that digits never reach the client. The text-to-speech endpoint does send them [M]: "$1,250." is 2.3 s of speech with the mouth almost closed (jaw at most 0.16, for words 0.34 to 0.60). The audio tag "[laughs]" is spoken by the mouth as L-AE-F-S. Whether the live agent sends digits is not known.
The endpoint returns two versions, `alignment` (written form) and `normalized_alignment` (spoken form) [D]. `alignment-normalize.ts:51` takes the written one first. For the lips the spoken one is right, for captions the written one.

### F-03 The emotion comes from single keywords and is often wrong
`emotion-layer.ts` searches for substrings [M]: "not happy", "deeply unhappy", "Gladiators" and "super sad story" give a smile; "so sorry for your loss" and "Congratulations" give a neutral face.
Word boundaries and a negation check cost little. The real fix is an emotion chosen by the language model (see conflict 8 in section 5).

### F-04 Four deviations from the voice protocol
Checked against the official AsyncAPI file and the official SDK 1.45.0 [D]:
- `raw-wss-client.ts:66-71` puts `contextual_update` into the initiation message. That field does not exist there; dynamic variables and overrides belong there. `src/types/audio.ts:82-86` and docs/2 repeat it.
- `raw-wss-client.ts:118-131` waits `ping_ms` before it answers a ping. The documentation asks for an immediate answer, so the server measures a latency that is too high.
- `client_tool_call` falls into `default` (`:189-191`). An agent with a client tool would wait until the timeout. ROB-05 is ticked in the requirements but is not in the code.
- `interruption` is read as `interruption_event.reason`, which does not exist; the `event_id` that is there is ignored. A late chunk of the interrupted answer is played: 0.4 s, and the pill returns to "Speaking" [M]. `README.md:64` and `ARCHITECTURE.md:133` claim the opposite.

### F-05 The microphone signal contains folded noise
`pcm-resampler.ts` reduces 48 kHz to 16 kHz by linear interpolation without a low-pass filter. Everything between 8 and 24 kHz folds into the speech band: a 10 kHz tone arrives as 6 kHz at full level [M].
On real speech the folded part is 24 to 27 dB below the signal over the whole band, but only 5 to 8 dB below it between 4 and 8 kHz, where "s", "f" and "sh" live; 5 to 6.5 % of the speech frames are affected clearly (above -10 dB) [M, 24 kHz clips, so a lower bound].
The effect on recognition was not measured. That is why this is not in the top group.

### F-06 A production build on GitHub Pages would show a faceless egg
Measured with the production build under `/Avatar/` (`prod-pages.mjs`):
- `scene-controller.ts:73` asks for `/models/avatar.glb`, gets 404 and shows the generated head with the pill "Ready" (`lead-prod-pages-sub-path-today.png`). `animation-controller.ts:23` has the same problem with the demo sound. Plan 18-05 lists only `vite.config.ts` for this; it needs these two files as well.
- With the model found, the same build holds a complete conversation (microphone, socket, speech).
- Every page load writes two CSP errors, because the A/B panel probes `http://127.0.0.1:8000`.

### F-07 The skin looks like plastic because its roughness is applied twice
`materials.ts:156` sets `roughness: 0.52`, but the model already has a roughness texture (mean 0.72) and three.js multiplies both, so the skin gets about 0.37. With the factor at 1.0 the near-white pixels on the head fall from 1.85 % to 0.13 % and the pores become visible (`lead-skin-compare.png`) [M]. One number, but a matter of taste: the owner should look at it. `docs/5:22` and `lighting-materials.test.ts:73` contain the same value.

### F-08 The public agent has no visible limits
The default agent ID is in the public repo and in every build (`agent-config.ts:18`). ElevenLabs defaults per agent are 100,000 conversations per day of up to 10 minutes, bursting at double price allowed, no end on silence [D]. One full call costs $0.80 plus the language model. Which limits the owner's agent has is not known.
Proposed: 50 conversations per day, 3 minutes each, 2 at the same time, end after 60 s of silence, no bursting, an allowlist of host names together with `require_origin_header` (without it a client that sends no Origin header passes). Worst case then $12 per day. It costs nothing; it is a handful of settings in the dashboard.
The ID is public in the repo anyway, so removing it from the build does not protect the account. The limits do.

### F-09 The loading counter runs to 277 %
GitHub Pages compresses `.glb` files (checked on a public site hosted there) [M]. three.js then divides unpacked bytes by the packed size. The loader showed up to 277 % (`lead-loader-over-100-dist-today.png` shows 110 %). With the small model it would be 117 %.
Cutting the number off at 100 is not enough: today it would stand at 100 % for almost two thirds of the download. The fraction must use the known size of the file.

### F-10 Load time in production is better than 02a says
02a measured 7.6 s at 20 Mbit/s and 26.2 s at 5 Mbit/s on the development server, which compresses nothing. Production build, cold cache, median of 3 runs (`load-time.mjs`) [M]:

| Host | Network | Model today (11.96 MB) | Small model (2.36 MB) |
|---|---|---|---|
| with gzip (GitHub Pages) | 20 Mbit/s | 2.5 s | 1.5 s |
| with gzip (GitHub Pages) | 5 Mbit/s | 7.9 s | 4.2 s |
| without gzip | 20 Mbit/s | 6.6 s | 2.0 s |

The small model needs a decoder. The usual WebAssembly decoder is refused by the production CSP (`vite.config.ts`, `script-src 'self'`), and the egg appears [M]. The plain JavaScript decoder from the same library works with the CSP unchanged: 3 of 3 loads, visible after 1,019 ms against 951 ms with WebAssembly, and 3,586 against 3,787 ms on a CPU slowed down 6 times, so no measurable difference [M].
The author's comment in that file says "not recommended for use in production because it's not performance-optimized". For one file of this size that does not matter.
The check must run on a production build, because the development server has no CSP. Without any decoder a version of 2.89 MB (packed) is possible with no code change at all (02b 3.4).
Picture quality: about 40 dB PSNR against the original in six face poses, no visible difference (`lead-glb-original-vs-small-jawopen.png`) [M].

### F-11 Documents that promise more than the code does
README and ARCHITECTURE (late audio, F-04), docs/2 (initiation message), docs/3 (digits), ROB-05 in the requirements, `agent-config.ts` (lists client events, input format and a role, but only the ID and the address are ever read). For a public portfolio repo this is a credibility risk, and fixing it is cheap.

### F-12 One recorded real session would answer most open questions
Six facts are only known from documentation or from the mock: chunk size and pace, timing ratio per chunk, spoken or written form, meaning of `event_id`, presence of `vad_score` and `is_final`, delay until the first sound. A small recorder (Studio, off by default, saves the incoming messages as a file) plus one session of 2 to 3 minutes (about $0.24) turns all of them into test fixtures.

## 4. Cost per minute: today and proposed

| | Today | Proposed |
|---|---|---|
| Voice platform, the same on every plan [D] | $0.0800 | $0.0800 |
| Language model | $0.0186 (Gemini 3.5 Flash, default in the official API schema) | $0.0011 (GPT-6 Luna) or $0.0012 (Claude Haiku 5.5) |
| **Sum** | **$0.0986** | **$0.0811 (-18 %)** |
| 100 / 1,000 / 10,000 minutes | $9.9 / $99 / $986 | $8.1 / $81 / $811 |
| One visitor of the public page | up to $0.99 (call of 10 minutes) | $0 (recorded demo) |
| Worst case per day | no limit of our own | $12 (50 calls of 3 minutes) |

- I called the official calculator again for two prompt lengths and read the default model and all limits from the official API schema: the numbers in 02b are correct [D].
- **The -18 % is the upper end.** The calculator assumes 5.3 messages per minute. With 3 turns per minute and a short history, Gemini 3.5 Flash costs about $0.006, and the saving is about 6 % [E].
- Which model, plan and limits the owner's agent uses is not known. If it still says "Gemini 2.5 Flash", it has been running on 3.5 Flash since 2026-11-30, at about five times the price of the old model [D].
- What lowers the bill without touching the price: the recorded demo instead of a live call, the 3-minute limit and an end on silence.
- Inworld: I checked its price page ($20 per 1M characters, $0.10 per hour of recognition) and its timing format myself. The $0.012 per minute follows from them [E]. It needs a small backend for tokens, and its documents do not say whether mouth shapes exist for Polish.

## 5. Conflicts and how they are resolved

| # | Conflict | Decision |
|---|---|---|
| 1 | 02a proposes to leave the "skip" state on `user_transcript`, `agent_response_complete` or 2 s without a chunk. The protocol also has `audio_event.is_final` ("last audio chunk of the current agent response") [D]. | Use `is_final` first, then the three others as fallback. Never `agent_response` (it arrives after the audio started) and never a comparison of `event_id` for a local skip (no documented meaning per answer). For a server interruption drop chunks with a lower `event_id`, as the SDK does. |
| 2 | The visitor's captions should follow the characters of the timing (U-10), but these contain audio tags and, if F-02 is applied, the spoken form. | Two texts from one message: lips use the spoken form, captions the written form without `[...]`. |
| 3 | Plan 11.2-03 and SHOW-01 call the button "Listen" and end the clip with "Press Start"; 02a wants "Play demo"; the public build has no Start. | "Play demo". The text of the clip has no digits and does not mention Start. |
| 4 | `STATE.md` (2026-11-19): the public demo is offline. The code ships a working default agent, so Start would open a paid session. | Public build flag: no default agent ID in the bundle. Start appears only after the visitor enters an own agent ID (already planned in 18-05). |
| 5 | The A/B panel moves to Studio (U-03), but UI-01 names it as part of the user layer. | Move it; the owner amends UI-01. In production it cannot work at all (F-06). |
| 6 | "Your turn" after the sound has ended (U-05) triggers `listening`, and that clears the buffer that Compare needs. | Both changes in one work package (WP-06), with the new clear rule from 02a. |
| 7 | A demo during a live session (U-19): full split of session and playback state (M) or a guard in the timer (S). | Both. The guard first, because the microphone keeps sending while the screen says "Ready" (23 chunks in 2.0 s [M]); the split with WP-06. |
| 8 | Emotion: better keywords, a client tool, or the audio tags of the expressive voice. | Step 1 word boundaries and negation (S, no agent change). Step 2 decided after the recorded session: tags are placed exactly in time and need no extra call, a client tool works with every voice. |
| 9 | Smaller GLB through sparse accessors. | Not with three r174: the open jaw is wrong by 41 mm. Quantised + meshopt + WebP is correct to 0.025 mm. |
| 10 | Decoder for the small avatar: WebAssembly with a looser CSP, or plain JavaScript with the CSP unchanged. | Plain JavaScript (F-10). |
| 11 | Limits: 02b proposes 5 minutes per call ($20 per day), I propose 3 minutes ($12 per day). | 3 minutes. A demo visitor needs no more, and the owner can raise it any time. |
| 12 | End of an answer: 02a waits 300 ms without a new chunk, 02b waits for `is_final` and an empty queue. | Queue empty and (`is_final` seen or 300 ms without a chunk). Works with and without the flag. |
| 13 | 02a: "Mute and Interrupt look enabled". The task description said that they are enabled. | They are disabled in the code (`conversation-dock.ts:59-60`) but have no disabled style. Only CSS is missing. |

## 6. Work packages

Rules: `allowed_paths` = `files_modified`. Tests that change are named. `vitest` means `npx vitest run --dir tests <names>`. Every package ends with `npm run verify`. "Checks n" are the acceptance checks in 02a, section 9; they need the mock harness, therefore WP-00 comes first. Architecture work from report 01 that touches the same files goes first or is merged into the package; the behaviour and the checks stay valid.

| WP | Goal | files_modified | depends_on | verify command | oracle_type | Risk |
|---|---|---|---|---|---|---|
| WP-00 Smoke harness | Mock agent and acceptance checks run from the repo, never against the real service | `scripts/smoke/*` (new), `package.json` (`smoke` script, dev dependency playwright-core), `CONTRIBUTING.md` | none | `npm run smoke` (fails today on the known defects) | browser-smoke | low; uses the installed Chrome, not in CI at first |
| WP-01 Lip timing (F-01, S-02) | Good timing stays untouched | `src/audio/alignment-rescale.ts`, `src/audio/speech-backend.ts` (one call), `tests/alignment-rescale.test.ts` (2 tests change), `tests/speech-backend.test.ts` (1 test changes), `tests/fixtures/alignment/` (new, real timing as JSON), `docs/3-*.md` | none | `vitest alignment-rescale speech-backend lipsync-corpus`; new test: letters move less than 1 ms when the ratio is 0.9 to 1.1 | test | low for clips, medium for the live agent until F-12 |
| WP-02 Spoken form for the mouth (F-02, S-03, S-04 lips) | Spoken form for lips, no tags, a simple number reader as fallback | `src/audio/alignment-normalize.ts`, `src/lipsync/g2p/language.ts`, `src/lipsync/g2p/phoneme-merge.ts`, `tests/speech-backend-alignment.test.ts`, `tests/phoneme-merge.test.ts` | WP-01 (fixtures) | `vitest speech-backend-alignment phoneme-merge language lipsync-corpus`; "$1,250." gives phonemes, "[laughs]" gives none | test | low |
| WP-03 Small model, correct paths, true progress (F-06, F-09, F-10, U-08, S-09, S-10, S-17) | The avatar loads fast and under every path; a failure is visible | `public/models/avatar.glb`, `scripts/optimize-avatar.mjs` (new), `src/avatar/meta-person-loader.ts`, `src/features/scene-controller.ts`, `src/features/animation-controller.ts` (URL only), `src/app/container.ts` (loader), `src/app/copy.ts`, `src/vendor/meshopt-decoder.js` (new, MIT), `THIRD-PARTY-NOTICES.md`, `vite.config.ts` (`BASE_PATH` only, CSP unchanged), `tests/scene-controller-loading.test.ts`, `tests/container.test.ts` | WP-00 | build with `BASE_PATH=/Avatar/`, then smoke on `dist`: avatar loaded, no page error, counter never above 100, all 51 morph names present | build, browser-smoke, manual-visual (owner compares the face) | medium: 3D asset, keep the original outside `public/` |
| WP-04 Protocol (F-04, U-04, S-05, S-08) | Correct messages; 8 s limit for the first connect; error codes instead of sentences | `src/audio/raw-wss-client.ts`, `src/types/audio.ts`, `docs/2-*.md`, `tests/raw-wss-client.test.ts`, `tests/raw-wss-reconnect.test.ts` | none | `vitest raw-wss-client raw-wss-reconnect speech-backend`; checks 6, 7 | test, browser-smoke | low |
| WP-05 Microphone (F-05, S-14) | No folding; capture off the main thread | `src/audio/pcm-resampler.ts`, `src/audio/mic-capture.ts`, `src/audio/mic-worklet.ts` (new), `tests/pcm-resampler.test.ts`, `tests/mic-capture-device.test.ts` | none | `vitest pcm-resampler mic-capture-device`; new test: a 10 kHz tone is at least 40 dB lower; check 10 | test, browser-smoke | medium: Firefox needs the context at the rate of the microphone |
| WP-06 Session, turn and playback state (U-05, U-07, U-09, U-14, U-16, U-19, S-06, S-07, S-22) | The app says the truth in every state; Skip really stops | `src/audio/speech-backend.ts`, `src/audio/audio-engine.ts` (drained event), `src/features/conversation-controller.ts`, `src/features/last-turn-buffer.ts`, `src/app/events.ts`, `src/app/app-types.ts`, `tests/speech-backend.test.ts`, `tests/race-condition-epoch.test.ts`, `tests/conversation-controller-start.test.ts`, `tests/compare-controller.test.ts`, `README.md` and `ARCHITECTURE.md` (one sentence each) | WP-04, WP-00 | `vitest speech-backend race-condition conversation compare barge-in embed-bridge`; checks 5, 8, 9, 10, 13, 21, 24 | test, browser-smoke | medium: central file; `voice:state` keeps its four values for embedding pages |
| WP-07 A/B panel to Studio (U-03) | No dead panel, no probe on load, correct blind labels | `src/ui/user/algorithm-switcher.ts` (move to `studio/panels/`), `src/features/compare-controller.ts`, `src/app/container.ts` (registration), `src/style.css` (`.user-algo`), `src/app/copy.ts`, `tests/container.test.ts`, `tests/compare-ui.test.ts`, `tests/compare-controller.test.ts` | WP-06 (buffer rule), owner: UI-01 | `vitest container compare a11y-dom ui-tokens copy`; checks 1, 19; no console error on load of the production build | test, browser-smoke | low |
| WP-08 User layer (U-02, U-06, U-11, U-12, U-13, U-17, U-18, U-20, U-23, U-26) | The page says what it is; one place for the state, one for errors | `src/ui/user/{conversation-dock,status-pill,captions,connection-banner}.ts`, `src/ui/user/welcome.ts` (new), `src/app/copy.ts`, `src/app/container.ts`, `src/core/scene.ts` (pedestal), `src/style.css`, `index.html`, the tests named in 02a section 4 | WP-06, WP-07 | `vitest a11y-dom states-recovery copy responsive-layout ui-`; checks 1, 3, 4, 11 to 18, 22 | test, browser-smoke, manual-visual | medium: many small tests |
| WP-09 Captions that follow the voice (U-10) | The spoken sentence is visible and marked | `src/features/caption-timeline.ts` (new), `src/ui/user/captions.ts`, `src/app/events.ts`, `tests/caption-timeline.test.ts` (new) | WP-02, WP-08 | `vitest caption copy a11y-dom`; checks 11, 23 | test, browser-smoke | low |
| WP-10 Play demo (U-01, S-01, S-21, SHOW-01) | A visitor without microphone and agent hears the avatar | the list of plan 11.2-03 (new: `scripts/make-demo-clip.mjs`, `src/audio/demo-clip.ts`, `public/demo/demo-hello.wav` and `.json`, `tests/demo-clip.test.ts`; changed: `src/audio/speech-backend.ts`, `src/features/conversation-controller.ts`, `src/app/app-types.ts`, `src/app/container.ts`, `src/ui/user/conversation-dock.ts`, `tests/speech-backend.test.ts`), plus `src/app/copy.ts`. The script accepts the fal result, so no ElevenLabs key is needed | WP-01, WP-06, WP-08; owner: voice | `vitest demo-clip speech-backend`; check 2; error of word starts after a pause below 80 ms (`verify-clip.mjs`) | test, browser-smoke, manual-visual (here: by ear) | low |
| WP-11 Look: skin, framing, gaze (F-07, U-15, U-22) | Natural skin, larger face, eye contact | `src/scene/materials.ts`, `src/avatar/test-avatar-generator.ts`, `src/core/camera.ts`, `src/app/container.ts` (gaze), `docs/5-*.md`, `tests/lighting-materials.test.ts` | WP-03, WP-08 | `vitest lighting-materials skin-shader gaze`; screenshots before and after in all 4 presets and 5 sizes | manual-visual | low, but taste |
| WP-12 Emotion, step 1 (F-03) | No smile at bad news | `src/realism/emotion-layer.ts`, `tests/emotion-layer.test.ts`, `tests/emotion-mix-parity.test.ts` | none | `vitest emotion` with the sentences from F-03 | test | low |
| WP-13 Session recorder (F-12) | Real messages become fixtures | `src/diagnostics/session-recorder.ts` (new), `src/audio/raw-wss-client.ts` (tap), `src/ui/studio/panels/session-panel.ts`, `src/app/copy.ts`, `tests/session-recorder.test.ts` (new) | WP-04; owner: one session | `vitest session-recorder` | test | low; the file contains the visitor's words, so it stays local and is never committed unedited |
| WP-14 Studio polish (U-21, U-24, U-25) | Studio opens and closes predictably | `src/ui/studio/*`, `src/ui/user/user-settings.ts`, `src/style.css` | WP-07 | `vitest a11y-dom ui- panel-registry`; checks 20, 22 | test, browser-smoke | low |
| WP-15 Agent settings and docs (F-08, F-11, S-11, S-12) | Cost has an upper bound; documents are true | `docs/2-*.md`, `docs/3-*.md`, `SECURITY.md`, `README.md`, `.planning/REQUIREMENTS.md` (ROB-05), remove the unused part of `src/audio/agent-config.ts` | owner: dashboard | `npm run verify`; `vitest agent-id architecture-doc` | test | none |
| WP-17 Toolchain (S-16) | Supported versions | `package.json` (also `engines`: Node 20 has ended), `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `.github/workflows/ci.yml` | all of waves 1 to 5 | `npm ci` and `npm run verify` on Node 22 and 24 | typecheck, test, build | low; Vitest 5 does not list the local Node 25 |
| WP-18 Model evaluation (S-13) | Choice of the language model is measured | `scripts/llm-eval.mjs` (new), `scripts/llm-eval.prompts.json` (new), `CONTRIBUTING.md` | owner: a key | `node scripts/llm-eval.mjs --dry-run`; one paid run, about $0.01 | test | none |
| WP-19 Timing type and provider interface (S-18) | New voice provider = one adapter | decided in report 01 | WP-01, WP-02 | `npm run verify` | typecheck, test | design |
| WP-20 three r188 (S-19) | Current engine with the same look | `package.json`, `package-lock.json`, `src/core/renderer.ts`, `src/scene/*` | WP-03, WP-11, WP-17 | `npm run verify`; picture comparison of 4 presets | build, manual-visual | medium: 5 documented lighting changes |
| WP-21 Trial Inworld (S-20) | Decide with a real voice and real timing | outside the product: `spikes/` (new) | owner: account; WP-19 | one recorded conversation, `verify-clip.mjs` on its timing | manual-visual | throwaway code, no effect on the product |

WP-16 was planned for S-15 and is dropped.

Order for parallel work (no shared files inside a wave):

| Wave | Packages |
|---|---|
| 1 | WP-00, WP-01, WP-04, WP-05, WP-12 |
| 2 | WP-02, WP-03, WP-06 |
| 3 | WP-07, then WP-13 (both need `copy.ts`); in parallel WP-15 and WP-18 |
| 4 | WP-08 |
| 5 | WP-09, WP-10, WP-11, WP-14 (one after another where they share `style.css` or `container.ts`) |
| 6 | WP-17, then WP-20. WP-19 as report 01 decides, WP-21 only if the owner wants it |

The waves follow the shared files, not the ranking. Two small things can go first on their own: the guard for the microphone (rank 5) and the skin value (F-07, one line).

After that the blocked plans can run: 18-05 (Pages), 11.2-09 (hero recording), 13-03 (README pictures).

## 7. Rejected

| Idea | Why not |
|---|---|
| Nebius or another language model to lower the price | at most $0.0005 per minute. Useful later for evaluation runs and for an own pipeline |
| Own pipeline (LiveKit, Pipecat) now | needs a server, and the whole bill at 100 minutes per month is about $8 |
| OpenAI Realtime, Gemini Live, Deepgram Voice Agent | cheaper or similar, but no mouth timing found in their documents |
| The official ElevenLabs SDK as a dependency | plays the sound itself, no shared time axis for the lips. Good as a reference |
| Forced alignment or speech recognition for the clip | $0.22 per call, and later than the native timing by 45 to 69 ms |
| Rule B for the timing (F-01) | keeps the old tests but fails on whispered speech |
| WebAssembly decoder with `'wasm-unsafe-eval'` | same speed as plain JavaScript, but a looser CSP |
| Draco, KTX2, gltfpack, sparse accessors for the avatar | no gain on face shapes, lost names, or a wrong jaw (02b 3.4) |
| Cutting the percentage at 100 | it would stand still for most of the download |
| TypeScript 7 | typescript-eslint does not support it yet |
| happy-dom instead of jsdom (S-15) | The gain that 02b first reported (105 to 120 s against 28 to 44 s) came from the order of the runs and from cold files. In 6 balanced runs each the medians are 22.0 s (jsdom) and 21.4 s (happy-dom) [M]. What counts is whether the files are cached: jsdom needed 90.7 s for the same 10 files on the first run and 22.0 s afterwards. The 176 to 386 s of "environment" in the test output are a sum over parallel workers, not waiting time. The whole suite took 71.5 s on the SSD and 108.2 s on the HDD, but that is one run each from existing logs, so only a hint |
| Generated hero picture | the proof is the product itself; a real screenshot costs nothing |
| Silent avatar on load, browser speech, sample tones, push-to-talk, tour, chat log, UI framework | see 02a, sections 7 and 8 |

## 8. What needs the owner

| # | What | Why | Blocks |
|---|---|---|---|
| 1 | ElevenLabs dashboard: limits and allowlist (F-08), language model (S-11), `agent_response_complete` in the client events | only the owner has access | ranks 3, 7 |
| 2 | Confirm: the public page has no live agent, and the build carries no default agent ID | decided 2026-11-19, but the code does the opposite today | WP-08, 18-05 |
| 3 | Change requirement UI-01: the A/B panel belongs to Studio | the requirement names it in the user layer | WP-07 |
| 4 | Choose the voice by ear (`experiments\mlv2-en.wav`, `v4-en.wav`) and approve the text | taste. ElevenLabs does not allow publishing the output of beta services; neither model is marked as beta in the pages we read [D]. Licence notes: 02b 8.4 | WP-10 |
| 5 | Look at the small avatar, the skin and the framing | taste | WP-03, WP-11 |
| 6 | One real session of 2 to 3 minutes with the recorder | about $0.25 or 3 included minutes | F-12, confirms rank 1 for the live agent |
| 7 | Later: Nebius key (evaluation only), Inworld account (trial) | no return at today's volume | WP-18, WP-21 |

Images: none are needed now. Generated scene backgrounds would cost about $0.50 for 4 scenes with 3 takes each (GPT Image, high quality) and only make sense if photographic scenes are wanted.

## 9. What was checked, and what was not

**Checked again by me:** U-07 and U-19 with my own run, U-03 and U-04 in the code and the logs, the load numbers of 02a; prices, default model, limits and protocol fields of 02b at the official sources; the small avatar in a browser and in a production build; all file references that are used here; the spending log ($0.2796 of $2.00, computed from published prices).

**Corrected:** load times (F-10); the CSP question (F-10); the timing rule (F-01, my first version had a weak spot).
The gain of happy-dom (S-15) was an artefact of the measurement; 02b carries the correction.

**Not verified:**
- The live agent: its settings, its messages, its delay, its invoice.
- Real phones, Safari, Firefox, screen readers. The real GitHub Pages: load times come from a local server that compresses like Pages, with a throttled Chrome.
- Whether the folded noise (F-05) harms recognition. Whether a click is audible when the voice is cut (S-22).
- Voices: nobody listened to the clips. The loudness target comes from a secondary source.
- Language models: 5 prompts, one call each. Time to the first token was not measured.
- All alternatives to ElevenLabs: documents only.
- The full test suite on the new toolchain.

**Independence.** Subagent 2.1 found and read the orchestrator's own list (`scratchpad\lead\audit-notes.md`), which says that a part of it should not be shown to the subagents. 02a cites its numbers in U-05, U-07, U-16 and U-19. I opened it myself when I followed that citation; by then F-01 to F-08, F-11 and F-12 were already measured or read in the code. The overlap in these points, the split into session, turn and playback (02a 3b, WP-06) and the smoke checks in the repo (WP-00) are therefore not independent confirmation. Findings that exist only in that list are not repeated here.
