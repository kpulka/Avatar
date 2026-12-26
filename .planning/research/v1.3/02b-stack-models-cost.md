# 02b - Libraries, models, cost and ROI

Date: 2026-12-25. Analysis and proposal only, no product code was changed.

Evidence marks: **[M]** measured by this analysis, **[L]** measured by the lead, **[D]** read today in an official source (numbers in section 13), **[E]** estimate. Effort (size of the change, not a time estimate): S = one or two files with their tests, M = several files or a new module, L = a new subsystem or vendor.

## 1. Verdict

1. **The stack is right.** Keep the raw WebSocket to ElevenLabs Agents, three.js, Vite and no UI framework. No runtime dependency has to be replaced.
2. **Cost today is about $0.0986 per conversation minute** if the agent uses the schema default LLM (Gemini 3.5 Flash); the real setting is visible only in the owner's dashboard. **Proposed: $0.0811 (-18 %)** with GPT-6 Luna or Claude Haiku 5.5. After that the voice fee is 98.6 % of the price, so no other LLM, Nebius included, can save more than $0.0005 per minute.
3. **The only big price lever is the voice provider.** The Inworld Realtime API costs about $0.012 per minute (-85 %, [E] from [D]), is a raw WebSocket with PCM, and sends phoneme and viseme times in the same message as the audio. Polish is in its best tier for voice quality; phonemes and visemes for Polish are not stated in the docs. It needs a small token backend. Prepare for it (S-18), test it later (S-20).
4. **The blocked "Listen" clip is solved.** fal.ai serves ElevenLabs voices with character times. One take costs $0.013 to $0.017 and needs no ElevenLabs key.
5. **Four protocol defects are confirmed** against the official schema and SDK source: wrong start message, ignored event ids, unanswered client tools, delayed pong.
6. **The best quality gains cost nothing to run:** do not rescale exact timing (lead finding), give digits phonemes (in the number clip, 2.9 s of the 6.8 s of speech had no mouth movement), and stop the lips from speaking audio tags such as "[laughs]".
7. **The avatar file can shrink from 11.96 MB to 2.36 MB.** On GitHub Pages, which already compresses it, the honest saving is 4.32 MB to 2.02 MB (-53 %): the first load at 5 Mbit/s drops from 7.9 s to 4.2 s [L]. A plain JavaScript decoder works under today's strict CSP [L].
8. **Tooling:** move to Vite 8, Vitest 5 and TypeScript 6.0 as maintenance. Keep jsdom: the gain of happy-dom was not confirmed by the lead (3.3). three r188 later, behind a picture comparison. TypeScript 7 not yet.

## 2. Proposals (in recommended order)

| ID | Proposal | Gain | Effort | Running cost | Risk | Confidence | Evidence | Files |
|---|---|---|---|---|---|---|---|---|
| S-01 | Produce the "Listen" clip through fal.ai, with native character times | Unblocks 11.2-03; the avatar speaks without microphone or agent | S | one-off, under $0.06 for 3 takes | Voice choice is taste | high | 8 [M] | `public/demo/demo-hello.{wav,json}`, `scripts/make-demo-clip.mjs` |
| S-02 | Keep the provider timing when it covers 90 to 110 % of the chunk, otherwise scale the whole chunk. Stop using the speech bounds | Word restart error after a pause 137 ms -> 42 ms mean; whispered speech, worst letter 457 ms -> 53 ms [L] | S | 0 | Three synthetic tests from 17-03 must be rewritten; live agent timing not seen yet | high for clips, medium for live | 8.3 [L] | `src/audio/alignment-rescale.ts`, `src/audio/speech-backend.ts:118-126`, `tests/alignment-rescale.test.ts` |
| S-03 | Give digits, money, dates, "3D" a spoken form inside the same time window; add one prompt rule | Mouth moves during numbers: in the test clip 2.9 s of 6.8 s of speech had no phonemes, the longest gap was 2.1 s | M | 0 | EN and PL number words need tests | high | 7.3, 8.3 [M] | `src/lipsync/g2p/phoneme-merge.ts`, new `spoken-form.ts` |
| S-04 | Remove `[tag]` runs from lips and captions, and use them as emotion cues with exact times | Lips stop saying "laughs"; face and voice change together, no extra LLM call | M | 0 (expressive mode is free) | Tags are only sent when expressive mode is on | high | 7.4, 8.3 [M][D] | `src/audio/alignment-normalize.ts`, `src/realism/emotion-layer.ts`, captions |
| S-05 | Correct the start message and answer pings at once | Init follows the schema (language and dynamic variables become possible); the pong no longer adds its own delay to the measured latency | S | 0 | none known | high | 4.2 [D] | `src/audio/raw-wss-client.ts:67-70, 118-131`, `src/types/audio.ts:82-86` |
| S-06 | Drop audio whose `event_id` is lower than the last interruption id | A late chunk of a cancelled answer cannot play into the new turn | S | 0 | Equal ids are live and must play | high | 4.3 [D] | `raw-wss-client.ts:110,134`, `speech-backend.ts:102,139-145` |
| S-07 | "Listening" = `audio_event.is_final` seen and the playback queue is empty | Status no longer hangs on "speaking" until the user talks | S | 0 | Fall back to queue-empty when the flag is missing | high | 4.3 [D] | `speech-backend.ts:108,162-166`, `audio-engine.ts:125` |
| S-08 | Handle `client_tool_call` with a small registry and always send `client_tool_result` | Makes ROB-05 true; scene and emotion tools work; the agent does not wait for a missing answer | S | 0 | Tools must also be created in the dashboard | high | 4.2 [D] | `raw-wss-client.ts:189`, `src/types/audio.ts:97` |
| S-09 | Ship the avatar as meshopt 16 bit + WebP | First load on a host with gzip 7.9 s -> 4.2 s at 5 Mbit/s, 2.5 s -> 1.5 s at 20 Mbit/s [L]; wire size -53 %; max shape error 0.025 mm | M | 0 | Not tested on a real phone | high | 3.4 [M][L] | `public/models/avatar.glb`, `src/avatar/meta-person-loader.ts`, new `src/vendor/` file |
| S-10 | Loading percentage = loaded bytes / known decoded file size, then clamp | Shows up to 277 % today on a host with gzip, 117 % with the small file [L] | S | 0 | Clamping alone is not enough: the text would stand at 100 % for most of the download | high | 3.4 [L] | `src/app/container.ts:118-121`, `meta-person-loader.ts:36` |
| S-11 | Select GPT-6 Luna or Claude Haiku 5.5 in the dashboard | $0.0986 -> $0.0811 per minute; $17.5 less per 1,000 minutes | S, owner | -18 % | Small quality test only (n = 5 per model) | medium-high | 5.2, 7.1 | dashboard |
| S-12 | Protect the public agent: allowlist, require Origin header, daily limit, max duration, burst off | Worst case per day becomes about $20 instead of "until the credit is empty" | S, owner | 0 | Script clients can fake an Origin header, so limits still matter | high | 5.5 [D] | dashboard |
| S-13 | LLM evaluation script, 24 prompts, OpenAI-compatible base URL | Model changes become a measured decision; also works for Nebius | M | about $0.01 per run | Needs a key, so run on demand | high | 7.2 | new `scripts/llm-eval.mjs` |
| S-14 | Microphone through an AudioWorklet, 20 to 25 ms chunks, zeros while muted | Capture block 85 ms -> 25 ms; off the render thread; no aliasing if the context runs at 16 kHz | M | 0 | Safari and Firefox need a real test | high | 3.5 [M][D] | `src/audio/mic-capture.ts`, `pcm-resampler.ts` |
| S-15 | **Withdrawn [L]:** happy-dom instead of jsdom for the 10 DOM test files | First measured as 105 to 120 s -> 28 to 44 s; in balanced runs with cached files there is no difference (3.3) | S | 0 | One test needs a stub (it relies on a missing `showModal`) | high locally, CI unknown | 3.3 [M] | 10 test files, `package.json` |
| S-16 | Vite 8.4, Vitest 5.1, TypeScript 6.0.3, minor lint updates, Node 24 in CI | Build 5.2 s -> 1.1 s (median of 3, alternating, [L]); supported versions (Node 20 ended 2026-04-30) | M | 0 | Vitest 5 does not list Node 25 (this PC) as supported, although the lab run worked | high | 3.1, 3.2 [M] | `package.json`, `vite.config.ts`, `ci.yml` |
| S-17 | Remove `DRACOLoader` | Dead code: the file has no Draco data and the production CSP blocks its decoder host; also keeps 1.3 MB of decoder files out of `dist` after a three update | S | 0 | Own GLB files with Draco would no longer load in dev | high | 3.2 [M] | `meta-person-loader.ts:3,10,14-16,146` |
| S-18 | One internal timing type for characters, words, phonemes and visemes, behind the voice provider port | A new provider becomes an adapter, not a rewrite | M | 0 | Design work, share with the architecture plan | high | 7.5 | `src/types/avatar.ts`, `alignment-normalize.ts` |
| S-19 | three r188 | Current engine, better environment reflections | M | +11 kB gzip | Five documented lighting changes alter the look | medium | 3.2 [M][D] | `src/core/renderer.ts:27`, scene files |
| S-20 | Test the Inworld Realtime API with the owner's account | About -85 % per minute; phonemes and visemes without own G2P; for Polish not stated in the docs | L | $0.081 -> about $0.012 | New vendor, token backend, voice quality unknown | medium (docs only) | 5.7, 6 [D][E] | new provider adapter |
| S-21 | One loudness target for recorded speech: -18 LUFS, true peak under -1.5 dBTP; set `gain_db` for the live voice | No jump between clip and live voice (clips measured -21.0 to -23.6 LUFS) | S | 0 | none | high | 7.6 [M] | clip script, dashboard |
| S-22 | Short fade (20 to 50 ms) instead of an immediate `node.stop()` on interruption | Removes a possible click; the official SDK fades 150 ms | S | 0 | Not heard or measured here | medium | 4.3 [D] | `src/audio/audio-engine.ts:86-103` |

## 3. Libraries

### 3.1 Versions

"Current" comes from the npm registry [S1]. There is one runtime dependency (three).

| Package | Installed | Current (date) | What matters for our code | Verdict | Effort |
|---|---|---|---|---|---|
| three, @types/three | 0.174.0 | 0.188.0 (2026-12-21) | see 3.2 | upgrade later, own plan with pictures | M |
| vite | 6.4.6 | 8.4.6 (2026-12-24) | Rolldown and Oxc replace Rollup and esbuild. The object form of `manualChunks` is gone; our function form still works but is deprecated (`codeSplitting` is the new option). `build.rollupOptions` is now called `rolldownOptions` [S2] | upgrade | S |
| vitest | 4.1.12 | 5.1.2 (2026-11-25) | Needs Node ^22.12, ^24 or >=26. `clearMocks` is on by default, un-awaited async assertions fail [S3] | upgrade together with Vite | S |
| jsdom | 29.1.1 | 31.3.0 (2026-12-13) | Needs Node ^22.22.2, ^24.15 or >=26 | keep, new version together with Vitest 5 (3.3) | S |
| typescript | 5.9.3 | 7.1.2 (2026-12-17); 6.0.3 (2026-04-16) | typescript-eslint 8.77 accepts only `<6.1.0`; TypeScript 7.0 shipped without a programmatic API [S1][S4] | upgrade to 6.0.3, not 7 | S |
| eslint | 10.15.0 | 10.17.0 (2026-12-11) | minor | upgrade | S |
| @eslint/js | 10.0.1 | 10.0.1 | current | keep | - |
| typescript-eslint | 8.74.0 | 8.77.0 (2026-12-21) | minor | upgrade | S |
| prettier | 3.10.1 | 3.10.3 (2026-12-14) | patch | upgrade | S |
| jiti | 2.7.0 | 2.7.0 | current, loads `eslint.config.ts` | keep | - |
| @types/node | 22.20.5 | 22.20.8 on the 22 line | must follow the CI Node line, not "latest" (26) | patch; change with the CI Node | S |
| cmu-pronouncing-dictionary | 3.0.0 | 3.0.0 (2021) | build script only, data does not age | keep | - |

Node support [S5]: Node 20 ended on 2026-04-30 (`engines` still allows it), 22 ends 2027-04-30, 24 ends 2028-04-30, 25 (this PC) ended 2026-06-01.

**Combined lab check [M]** (copy of `src`, nothing changed in it): TypeScript 6.0.3 with three r188 types reports 0 errors. Vite 8.4.6 with three r188 builds in 5.1 s, against 11.9 s for Vite 6.4.6 with r174 (one run each). Repeated by the lead in alternating order: 1.05 / 0.89 / 3.40 s against 5.24 / 10.06 / 4.80 s [L]. The 10 DOM test files on Vitest 5.1.2 + Vite 8 + happy-dom give 110 of 111 passing, with the same single known failure as in 3.3. The full suite was not run.

| Output, gzip | r174 + Vite 6 | r188 + Vite 8 |
|---|---|---|
| app JS | 60.30 kB | 58.61 kB |
| three chunk | 151.79 kB | 163.08 kB |
| dictionary chunk | 64.51 kB | 65.84 kB |

### 3.2 three r174 -> r188, checked against our usage

| Our code | Status in r188 | Action |
|---|---|---|
| `skin-shader.ts` replaces `#include <common>` and `#include <lights_fragment_begin>` | both includes still exist | none |
| the same shader reads `material.diffuseColor` | exists, but is no longer multiplied by (1 - metalness); that value is now `material.diffuseContribution` | equal for skin (metalness 0, `materials.ts:141`); rename for safety |
| `renderer.ts:27` `PCFSoftShadowMap` | removed: three prints a warning and uses `PCFShadowMap`, which is soft now | change the constant |
| `environment.ts` `compileEquirectangularShader`, `fromScene` | both exist | none |
| `lighting.ts:48` `AmbientLight` 0.15 together with an environment map | r188 adds specular reflection from ambient light; the guide advises a lower intensity next to an environment map | re-tune the look |
| `aoMap` in `materials.ts:25` | r188 multi-bounce occlusion weakens it | re-tune the look |
| PBR materials | r181 changes energy conservation and indirect specular; r187 rebuilds PMREM | re-tune the look |
| `DRACOLoader` | r188 makes Vite emit the decoder files: 1.31 MB in `dist`, unused | do S-17 first |

Verdict: it compiles today without code changes, but the face will look slightly different. This is a taste check, not a code risk. Sources [S6][S7].

### 3.3 happy-dom against jsdom [M]

10 DOM files, 111 tests, `--maxWorkers=4`, one run at a time, this Windows PC with an HDD.

| Run | Wall time | Environment time (sum) | Failures |
|---|---|---|---|
| jsdom, 3 runs | 112 / 120 / 105 s | 277 / 275 / 296 s | 0 |
| happy-dom, first (cold) run | 111 s | 275 s | 1 |
| happy-dom, next 2 runs | 28 / 44 s | 51 / 93 s | 1 |
| jsdom with `--no-isolate` | 47 s | 213 s | 1 (state leaks between files) |

The one failure is `tests/shared-ui.test.ts:114`. It tests the fallback for browsers without `showModal`, and happy-dom has `showModal`. Stub it as `undefined` in that block. Most of the time is disk loading, so the gain on a CI runner is unknown.

**Re-test by the lead [L]: the gain is not real.** The runs above went from jsdom to happy-dom while the file cache was filling and other work was running. The same script on a quiet machine, in balanced order, without the first cold pair: jsdom 28.5 / 15.6 / 24.4 / 19.2 / 19.6 / 37.7 s (median 22.0), happy-dom 15.1 / 15.0 / 27.3 / 28.9 / 15.5 / 28.7 s (median 21.4). jsdom with `--no-isolate` took 17.4 and 14.3 s without a failure, but failed once in the table above, so it depends on the file order. S-15 is withdrawn.

### 3.4 Avatar file (GLB) [M]

Sizes are bytes. Errors are the largest vertex shift in millimetres, measured with three's own loader in Node over all morph targets. All rows keep the names of meshes, materials, bones and the 51/29/4 targets, unless noted.

| Variant | File | gzip | Rest / morph error | Needs |
|---|---|---|---|---|
| today | 11,964,392 | 4,315,005 | - | - |
| 16 bit quantised + WebP 85 | 7,645,828 | 2,889,968 | 0.025 / 0.025 | nothing: no decoder, no code, no CSP change |
| **meshopt, 16 bit, WebP 85 (pick)** | **2,363,432** | **2,017,668** | 0.025 / 0.025 | a meshopt decoder |
| meshopt, 14 bit, WebP 85 | 2,358,588 | 1,932,244 | 0.111 / 0.099 | a meshopt decoder |
| Draco | 9,084,772 | 3,109,216 | - | does not compress morph data |
| gltfpack | 2,609,748 | 2,299,641 | - | loses mesh, target, material and bone names |
| quantised + sparse (gltf-transform 4.5.1) | 5,209,864 | 2,923,477 | jaw wrong by 41 mm | broken: wrong sparse values are written |

- **What visitors save.** GitHub Pages compresses `.glb` (checked on threejs.org: `Server: GitHub.com`, `Content-Encoding: gzip` [S8]). So the wire size goes from 4.32 MB to 2.02 MB there. The drop from 11.96 MB to 2.36 MB applies only to hosts that do not compress.
- **Load time [L]**, production build, cold cache, median of 3: with gzip 7.9 s to 4.2 s at 5 Mbit/s and 2.5 s to 1.5 s at 20 Mbit/s; without gzip 6.6 s to 2.0 s at 20 Mbit/s.
- **Without any decoder:** the 16 bit + WebP file needs no code change and saves 33 % on the wire (4.32 MB to 2.89 MB).
- **Works in the app [L].** The lead loaded the picked file in Chrome: PSNR about 40 dB against the original in 6 poses, 0.07 % of pixels differ by more than 24 levels. With today's production CSP (`vite.config.ts:17`, `script-src 'self'`) the WebAssembly decoder is refused and the visitor gets the fallback head. With `'wasm-unsafe-eval'` it loads. MDN states the same rule [S9]. Shots: `shots/lead-glb-*.png`.

**Two ways to load it.** Both need `setMeshoptDecoder` in `src/avatar/meta-person-loader.ts` and a check against a production build.

| | A: plain JS decoder | B: WebAssembly decoder |
|---|---|---|
| Source | `meshopt_decoder_reference.js` from meshoptimizer 1.3.0 (MIT) | `three/examples/jsm/libs/meshopt_decoder.module.js` |
| CSP change | none | add `'wasm-unsafe-eval'` to `script-src` in `vite.config.ts` |
| Size, minified / gzip | 5.1 kB / 2.2 kB | 24.9 kB (as shipped) / 6.5 kB |
| Decode time in Node | 47 to 62 ms | 7 to 9 ms after warm-up |
| Verified | output identical to B in all 134 buffers [M]; in Chrome with today's strict CSP, 3 of 3 loads [L] | in Chrome, only with the changed CSP [L] |
| Avatar visible after [L] | 1,019 ms; 3,586 ms with a 6x slower CPU | 951 ms; 3,787 ms with a 6x slower CPU |

A is preferred because the CSP stays strict. The file's own header says it is "not recommended for use in production because it's not performance-optimized"; at our file size no difference was measurable [L]. The npm package hides the file behind its `exports` map, so copy it to `src/vendor/` with the licence note.

- **Loading percentage bug.** three reports `total` from `Content-Length` (compressed) but counts `loaded` in decoded bytes. Seen in a browser [L]: up to 277 % on a host with gzip, and 117 % with the small file (`shots/lead-loader-over-100-*.png`). Clamping in `container.ts:120` is not enough, because the text would stand at 100 % for most of the download. Divide by the known decoded size of the bundled file, and show no percentage when the size is unknown.

### 3.5 AudioWorklet instead of ScriptProcessorNode

- Today: 4,096 frames, 85 ms at 48 kHz, on the main thread next to WebGL (`mic-capture.ts:77-78`), then a linear resampler without a low-pass filter.
- The official SDK [S10]: worklet, 25 ms chunks (`InputController.ts:4`), an `AudioContext` at the target rate so the browser resamples, **zeros while muted** (`rawAudioProcessor.js:118-122`), echo cancellation, noise suppression and gain control on. We send nothing while muted.
- **Vite [M], tested with 6.4.6 and 8.4.6:** `import url from './mic.worklet.ts?worker&url'` emits a bundled same-origin file (0.3 kB), which `script-src 'self'` allows. `new URL('./mic.worklet.ts', import.meta.url)` inlines the untranspiled TypeScript as a `data:` URL, which fails. Use the first form.
- Expected gain: about 60 ms less capture delay per turn [E], and no lost blocks when a frame takes long.

## 4. Protocol check

Official sources: AsyncAPI file [S11], event pages [S12][S13], SDK source at commit `6545863` (`@elevenlabs/client` 1.45.0) [S10].

### 4.1 Events

| Server event | Today (`raw-wss-client.ts`) | Value here |
|---|---|---|
| `conversation_initiation_metadata` | handled (174) | input format is read but the microphone always sends 16 kHz |
| `audio` | partly (110): `event_id` and `is_final` ignored | core |
| `interruption` | partly (134): reads `reason`, ignores `event_id` | core |
| `ping` | handled, but late (118-131) | core |
| `user_transcript`, `agent_response`, `agent_response_correction`, `vad_score` | handled | - |
| `client_tool_call` | ignored (189) | high: scene and emotion actions |
| `agent_chat_response_part` (opt-in) | ignored | medium: streamed text for captions, before the audio ends |
| `agent_response_complete` (opt-in) | ignored | medium: fires once when an answer is fully delivered [S14] |
| `queue_status` | ignored; `timed_out` is followed by close code 4300, shown as a generic rejection (98) | low: a better message |
| `client_error`, `guardrail_triggered` | ignored | low: a better message |
| `agent_response_metadata` (opt-in, custom LLM only) | ignored | none until there is a custom LLM |
| `mcp_*`, `agent_tool_*`, `context_usage`, `agent_speaker` | ignored | none today |

| Client message | Today | Value here |
|---|---|---|
| `conversation_initiation_client_data` | wrong body | core |
| `pong` | late | core |
| `client_tool_result` | missing | high |
| `user_message` | missing | high: typed input for quiet rooms and accessibility |
| `contextual_update` as its own message | missing | medium: tell the agent about the scene |
| `user_activity` | missing | low: stops the turn timeout while the user types |

"Opt-in" means the event must be switched on in the agent's `client_events`.

### 4.2 Wrong or missing fields

| Where | Ours | Official |
|---|---|---|
| `raw-wss-client.ts:67-70`, `types/audio.ts:85` | `contextual_update` inside the start message | not in the schema. Allowed: `conversation_config_override`, `custom_llm_extra_body`, `dynamic_variables`, `user_id`, `source_info`, `branch_id`, `environment` [S11] |
| `types/audio.ts:84`, `docs/2:59` | `custom_config` | does not exist [S11] |
| `types/audio.ts:28`, `raw-wss-client.ts:135` | interruption `reason` | the schema has only `event_id`, required [S11]. One older sample page still shows `reason` [S47] |
| `raw-wss-client.ts:118-131` | waits `ping_ms`, then sends the pong | "requiring immediate response"; `ping_ms` is only an estimate [S12]. The SDK answers at once (`BaseConversation.ts:755-759`). The same older sample page shows the delay [S47] |
| `raw-wss-client.ts:189` | `client_tool_call` falls into `default` | the SDK always answers, also for unknown tools, with `is_error: true` (`BaseConversation.ts:407-465`) |
| `raw-wss-client.ts:215-236` | reconnects with the old signed URL | signed URLs expire after 15 minutes [S15]; also, each reconnect starts a new conversation |

### 4.3 The lead's assumptions, checked

| Assumption | Result |
|---|---|
| `contextual_update` in the start message and `custom_config` are not in the schema | **confirmed** |
| `client_tool_call` and the event ids are ignored; `client_tool_result` is never sent | **confirmed**, so ROB-05 is ticked without code |
| The epoch is read at arrival, so a late chunk plays | **confirmed** (`speech-backend.ts:102`) |
| The SDK drops audio with `event_id` <= the interruption id | **wrong.** Only lower ids are stale, equal is live: `VoiceConversation.ts:153` `if (this.lastInterruptTimestamp <= event.audio_event.event_id)`. This gate protects callbacks and status only; the SDK's playback path is not gated (`WebSocketConnection.ts:301-318`, `attachConnectionToOutput.ts:14-16`) |
| Which event ends the agent's turn? | `audio_event.is_final`: "last audio chunk of the current agent response" [S11]. `agent_response_complete` is the opt-in alternative. The SDK itself uses "playback queue is empty" (`VoiceConversation.ts:80-84`) |
| avatar.glb is 11,964,392 bytes, morph data is the main lever | **confirmed**, but the wire size on GitHub Pages is already about 4.32 MB |

No proposal here depends on one `event_id` per answer, because the docs do not promise that. S-06 only compares with the last interruption id.

**Docs to correct:** `docs/2:59-60` (start message), `docs/2:79-80` (44.1 kHz; the schema default is 16 kHz), `docs/2:81` (`reason`), `docs/2:110` (says AudioWorklet), `docs/3:15` and `17-CONTEXT.md:105-107` (digits "never" arrive), `docs/0:51` and ROB-05 (`set_emotion` does not exist in `src`).

## 5. Voice stack and prices

### 5.1 ElevenLabs Agents [S16][S17]

| Plan | Per month | Included minutes | Parallel calls |
|---|---|---|---|
| Free | $0 | 15 | 4 |
| Starter | $6 | 75 | 6 |
| Creator | $22 | 275 | 10 |
| Pro | $99 | 1,238 | 20 |
| Scale | $299 | 3,738 | 30 |
| Business | $990 | 12,375 | 40 |

- The minute costs **$0.080 on every plan**; a bigger plan buys parallel calls, not a lower price. Burst calls above the limit cost $0.160. A typed message costs $0.010.
- Included: speech recognition, turn-taking, voice. The LLM is added at the provider's price, without markup. Silence longer than 10 s gets a 95 % discount.
- The free plan is not for commercial use and needs attribution.

### 5.2 LLM price per minute

ElevenLabs' own calculator [S18], called today. It is a planning tool, not an invoice.

| LLM | $/min, 1,500-character prompt | $/min, 6,000-character prompt |
|---|---|---|
| **GPT-6 Luna** | 0.00110 | 0.00217 |
| **Claude Haiku 5.5** | 0.00121 | 0.00238 |
| Qwen 3.6 35B A3B (hosted by ElevenLabs) | 0.00274 | 0.00413 |
| Gemini 3.5 Flash-Lite | 0.00396 | 0.00748 |
| Gemini 3.8 Flash | 0.00907 | 0.01787 |
| GPT-6.1 Terra | 0.01099 | 0.02166 |
| **Gemini 3.5 Flash (schema default)** | 0.01863 | 0.03624 |
| GPT-6.2 Sol | 0.02198 | 0.04333 |
| Claude Sonnet 5.5 | 0.02418 | 0.04766 |
| custom LLM | 0 at ElevenLabs | you pay your provider |

- Solving two prompt lengths gives the calculator's traffic model: 5.27 messages, 301 output tokens and 5,929 + 2,371.5 x K input tokens per minute, with K = prompt length in thousands of characters. With the published token prices [S17] it reproduces the calculator's figures for both Realtime models (within 0.1 %).
- **Gemini 2.5 Flash and Flash-Lite were retired on 2026-11-30.** Agents that used them now run 3.5 Flash and 3.5 Flash-Lite [S19], which costs 5.2 and 3.7 times more. An older agent may have become more expensive without any change by the owner. If the owner wants to stay with Google, Gemini 3.8 Flash is selectable and costs half of 3.5 Flash here.

### 5.3 Custom LLM and Nebius Token Factory

- **Requirement [S20]:** an OpenAI-compatible `/v1/chat/completions` (or `/v1/responses`) that streams `data: {...}` lines and ends with `data: [DONE]`. Tools arrive in the normal `tools` field, extra parameters as `elevenlabs_extra_body`. For slow models, send a short filler such as "... " first. It does not work together with the Realtime voice models. A fallback model is used only if one is configured (`backup_llm_config`).
- **Nebius fits without code:** base URL `https://api.tokenfactory.nebius.com/v1/`, function calling supported [S21]. Server URL, model name and key go into the ElevenLabs dashboard.
- **It does not lower the price.** With the traffic model above and the public Nebius catalogue [S22]: Nemotron 3.5 Lightning $0.00064 per minute, Qwen3 30B A3B $0.00104, GLM 5.3 Flash $0.00157, gpt-oss-120b $0.00160. Best case against GPT-6 Luna: $0.46 less per 1,000 minutes.
- **Where Nebius does pay off:** the evaluation runs (S-13), EU hosting (`eu-north1`), and an own pipeline later.

### 5.4 Voice model inside the agent

| Model | $ per 1,000 characters (TTS API) | Latency [S23] | Timing found in the experiments [M] |
|---|---|---|---|
| Eleven v4 Turbo (default) | 0.04 | about 100 ms median | word bounds on a 40 or 80 ms grid, characters spread evenly inside a word |
| Eleven v4 | 0.08 | not listed for live use | the same |
| Flash / Turbo v2.5 | 0.04 | about 100 ms | true time per character (Turbo v2.5 tested) |
| Multilingual v2 | 0.08 | higher | true time per character |

- Inside Agents the voice is part of the $0.080 minute, whichever model is chosen. Stay on **v4 Turbo**: expressive tags, no accent problem between languages, Polish supported.
- The even spacing does not hurt us. The default phoneme path uses only the start and end of each word (`phoneme-merge.ts:174-176`).
- `text_normalisation_type`: keep the default `system_prompt` (the LLM writes numbers as words). The option `elevenlabs` keeps "$1,000" in the transcript and adds some latency [S24]; what the alignment then contains is not documented.

### 5.5 Free protection for the public agent id [S15][S25]

| Setting | Default | Proposed |
|---|---|---|
| Host allowlist (up to 10 names) | empty | the demo host and `localhost` |
| `require_origin_header` | **false: a client that sends no Origin header passes the allowlist** | true |
| `daily_limit` | 100,000 calls | 50 |
| `max_duration_seconds` | 600 | 300 |
| `agent_concurrency_limit` | -1 (plan limit) | 2 |
| `bursting_enabled` | true (3x calls at double price) | false |
| `silence_end_call_timeout` | -1 (never) | 60 s |

Worst case per day: 50 calls x 5 minutes x $0.0811 = **$20**. An Origin header can be faked by a script, so the limits are the real protection. Signed URLs are stronger but need a backend; the docs advise against combining them with the allowlist. The conversation token endpoint is for WebRTC only.

### 5.6 Latency settings

`turn_eagerness: eager` ends the user's turn earlier. `speculative_turn` starts the LLM early and may raise LLM cost. A soft timeout of about 3 s adds a filler sentence and is off by default. A shorter prompt also helps: each 1,000 characters cost $0.0039 per minute on Gemini 3.5 Flash and $0.00024 on Luna [S25].

### 5.7 Alternatives: does the timing arrive?

This product needs mouth timing, so it is the first filter.

| Option | Timing in the live stream | Fit |
|---|---|---|
| ElevenLabs Agents | character, same message as the audio | works today |
| **Inworld Realtime API** [S26][S27] | word + phoneme + viseme, or character, same message (`timestamp_type: WORD`, `SYNC`); phonemes and visemes for Polish not stated in the docs | best fit: raw WebSocket, OpenAI Realtime protocol, PCM 24 kHz, tools, interruption, Polish in Tier 1 for voice quality. Tags can stay in the text with a position, "for example to drive an avatar animation". Browser clients need a token from a backend |
| Cartesia TTS socket [S28] | word + phoneme | good voice part for an own pipeline |
| Cartesia Managed Agents [S29] | none, only text pieces as they are spoken | not usable for lips |
| LiveKit Agents [S30] | word, marked experimental; Cartesia, ElevenLabs, Rime, Speechify | WebRTC and a server |
| OpenAI Realtime, GPT-Live [S31] | no timing found in the guide | needs lips from audio |
| Gemini Live [S32] | transcription text only | needs lips from audio |
| Deepgram Voice Agent [S33] | none found | no gain |

Inworld's timestamp page says "Timestamp alignment is available in every language the model supports", but not whether that includes phonemes and visemes. Its TTS API has a separate option, `lipsyncConfig`, with mouth shapes for "every model and language"; the Realtime pages do not mention it [S27].

Pipecat is a framework, not a price: its Cartesia service lists word times, the rest depends on the chosen voice.

## 6. Cost model

**Assumptions [E]:** half of each minute is user speech, half is agent speech; 150 words per minute; 6 characters per word, so 450 agent characters per minute; 1,500-character prompt; the LLM traffic model from 5.2; no silence discount; 5-minute conversations for models that re-read audio context.

**Formula**

```
LLM $/min        = ((5,929 + 2,371.5 x K) x price_in + 301 x price_out) / 1,000,000     (prices per 1M tokens)
ElevenLabs $/min = 0.080 + LLM
Inworld $/min    = 450 x TTS_price / 1,000,000 + 0.10 / 60 + LLM                        (TTS price per 1M characters)
```

| Option | $/min | Against proposed | 100 / 1,000 / 10,000 minutes per month | Timing |
|---|---|---|---|---|
| **Today, if default LLM**: ElevenLabs + Gemini 3.5 Flash | 0.0986 | +22 % | $9.86 / $99 / $986 | character |
| ElevenLabs + Gemini 3.5 Flash-Lite | 0.0840 | +4 % | $8.40 / $84 / $840 | character |
| **Proposed**: ElevenLabs + GPT-6 Luna or Claude Haiku 5.5 | **0.0811** | 0 | **$8.11 / $81 / $811** | character |
| Inworld Realtime, TTS-2 | 0.0118 | -85 % | $1.18 / $12 / $118 | phoneme + viseme (Polish not stated) |
| Inworld Realtime, TTS-2 Flash | 0.0095 | -88 % | $0.95 / $10 / $95 | phoneme + viseme (Polish not stated) |
| LiveKit Cloud + Deepgram Flux + Cartesia | 0.0336, plus $50 per month from the Ship plan | -59 % | $3.36 / $84 / $386 | word |
| Cartesia Managed Agents | 0.0311 | -62 % | $3.11 / $31 / $311 | none |
| Deepgram Voice Agent, Standard | 0.0750 | -8 % | $7.50 / $75 / $750 | none found |
| OpenAI gpt-live-1.2 | 0.0500 + backend model | -38 % | $5 / $50 / $500 | none found |
| OpenAI gpt-realtime-2.1 / mini | 0.0527 / 0.0186 | -35 % / -77 % | $5.27 / $53 / $527 and $1.86 / $19 / $186 | none found |
| Gemini Live, new audio only | 0.0140 or more | -83 % | $1.40 / $14 / $140 | none |

Unit prices: Inworld TTS-2 $20 and Flash $15 per 1M characters, speech recognition $0.10 per hour, LLM billed by tokens [S34]; LiveKit $0.01 per agent minute, Flux $0.0065, Cartesia $0.03 per spoken minute [S35]; Cartesia agents $0.03 [S36]; OpenAI [S37]; Gemini $0.005 in and $0.018 out per minute [S38]. The LLM is counted at Luna's price for Inworld, LiveKit and Cartesia. Hosting of a token backend is not included.

**Reading:** at 100 minutes per month the whole bill is about $8, so switching provider has no return. At 1,000 minutes Inworld would save about $69 per month, at 10,000 about $693.

## 7. LLM choice, evaluation, normalisation

### 7.1 What a better or cheaper LLM changes

Answers are short, so knowledge matters little. What matters: following the spoken-form rules, a usable emotion, correct and honest tool use, Polish, and time to the first word. Test: 5 prompts x 3 light models through fal's OpenRouter endpoint, one call each [M]. This is a smoke test, not a benchmark.

| | GPT-6 Luna | Claude Haiku 5.5 | Qwen 3.6 35B A3B |
|---|---|---|---|
| Valid JSON | 5/5 | 5/5 | 3/5 (two plain texts) |
| Spoken form (no digits or symbols) | 5/5 | 3/5 ("3D" twice) | 5/5 |
| Dates and money as words | yes | yes | yes |
| Tool call correct, honest about the music it cannot control | yes | yes | yes, but says "I have set the scene" before the tool ran |
| Emotion for "I lost my job" | thoughtful | thoughtful | thoughtful |
| Longest answer (limit 35 words) | 29 | 32 | 28 |
| Cost per call | $0.000047 | $0.000069 | $0.000040 |
| Total time, queue included | 2.3 to 2.7 s | 2.4 to 3.3 s | 2.3 to 2.6 s |

Recommendation: **GPT-6 Luna first, Claude Haiku 5.5 as the fallback model.** Haiku counts more tokens for the same text and thinks by default [S39], so set a low effort. The endpoint does not stream, so time to first token was **not measured**. Measure it in the app: time from the final user transcript to the first played audio.

### 7.2 Evaluation design

- **Dataset, 24 prompts (15 EN, 9 PL):** persona 4, short facts 4, numbers, dates, units and acronyms 6, tool requests including impossible ones 5, emotional 5. Each prompt has a list of accepted emotions and an expected tool or none.
- **Automatic checks and pass marks:** valid structure at least 98 %; no digits, symbols or markdown at least 98 %; 35 words or fewer at least 95 %; answer in the user's language 100 %; correct tool and arguments at least 95 %; no claim about an action that did not happen 100 %; emotion in the accepted list at least 85 %; time to first token 500 ms median, 900 ms p90 (target values [E]).
- **Cost of one run:** 24 prompts x 3 repeats x 3 models = 216 calls, about **$0.011** at the measured prices.
- **Automation:** `scripts/llm-eval.mjs` with base URL, model and key from the environment, so it runs against OpenAI, OpenRouter and Nebius. Start it by hand or with `workflow_dispatch`, not on each pull request. For the configured agent itself use ElevenLabs agent tests (next reply, tool call, simulation) through their CLI or API [S40].

### 7.3 Numbers, dates, units, acronyms

- Evidence [M]: for "12 March 2026 at 5:30 pm ... $1,250" the alignment keeps the digits. The voice says "one thousand two hundred and fifty dollars". Our word pattern accepts only letters, so digits create no phonemes. Of 6.8 s of speech, 2.9 s have no phonemes; the longest gap, 2.1 s, is the spoken price. The control clips have 0.0 to 0.4 s (`gapcheck.mjs`, 10 ms windows, 30 dB below peak, 40 ms tolerance).
- Fix in two layers: (1) one prompt rule, "write numbers, dates, money, units and acronyms as words"; (2) a client fallback that turns the token into words (EN and PL) and spreads the phonemes over the token's own time window. Captions keep "$1,250".
- When a payload has both `alignment` and `normalized_alignment` (the TTS API), the mouth needs the normalised one. `alignment-normalize.ts:51` prefers the other one today [L]. The live agent's schema has only `alignment`; whether digits arrive there is unknown.

### 7.4 Emotion output: which channel is early enough?

| Channel | Arrives | Cost | Verdict |
|---|---|---|---|
| Keywords in `agent_response` (today) | usually after the audio has started [S12] | none | keep only as fallback |
| **Audio tags in the alignment** | exactly at the word, with the audio | none | **main channel**: voice and face agree |
| `agent_chat_response_part` | while the text is generated | none, opt-in | good for early captions, coarse emotion |
| Client tool `set_emotion` | before the speech, if the model calls it first | an extra tool turn | use tools for scene actions, not for emotion |
| `agent_response_metadata` | with the response | needs a custom LLM server | later |

Evidence that tags reach the client: in the test clip "[laughs] " takes 0 to 0.40 s and "[whispers] " 3.04 to 3.20 s of the character times. Our code turns them into the sounds L-AE-F-S and W-IH-S-P-ER-Z [M]. For the live agent, the SDK source warns that text without tags "no longer lines up character-for-character with the timings" (`BaseConnection.ts:132`) [S10]. Selecting v4 Turbo in the dashboard switches expressive mode on [S41]. Map a small list of tags to neutral, happy, surprised, focused and a new "thoughtful".

### 7.5 One timing type

```ts
interface SpeechTiming {
  unit: 'char' | 'word' | 'phoneme' | 'viseme';
  items: { t: string; startMs: number; endMs: number }[];
  cues: { tag: string; atMs: number }[];     // [laughs] and similar, removed from items
  caption: string;                           // original text without tags
  exact: boolean;                            // true: times cover 90 to 110 % of the audio, do not scale
}
```

`char` and `word` go through G2P, `phoneme` and `viseme` skip it. The phoneme path already uses only word bounds, so word times from any provider are good enough. Checks at the border: monotonic, no overlap, last end at most 100 ms after the audio (v4 ends 80 ms late), leading and trailing spaces allowed (v2 and v2.5 add one each).

### 7.6 Loudness

Clips measure -21.0 to -23.6 LUFS with true peaks of -1.8 to -4.0 dBTP [M]. AES TD1008 is reported to recommend -18 LUFS for speech [S42] (secondary source). Target for committed clips: **-18 LUFS, true peak under -1.5 dBTP**. For the live voice the agent has `gain_db` from -12 to 12 [S25]; start with +3.

## 8. Experiments

Spent **$0.2796** of the $1.50 limit, 11 log lines in `COSTS.md`. Stock voices only.

### 8.1 Calls

| Step | Endpoint | Cost | Time to result (upper bound) | Granularity |
|---|---|---|---|---|
| EN greeting, 118 characters | `elevenlabs/tts/eleven-v4-turbo` | $0.0047 | 2.7 s | word, characters spread evenly |
| same | `elevenlabs/tts/eleven-v4` | $0.0094 | 4.4 s | same |
| same | `fal-ai/elevenlabs/tts/turbo-v2.5` | $0.0059 | 2.3 s | character |
| same | `fal-ai/elevenlabs/tts/multilingual-v2` | $0.0118 | 2.9 s | character |
| same | `fal-ai/inworld-tts` | $0.0012 | 4.5 s | none on fal |
| PL greeting / tags / numbers | `elevenlabs/tts/eleven-v4-turbo` | $0.0098 | 4.4 to 10.8 s | word |
| All 8 clips joined, 70 s | `fal-ai/elevenlabs/speech-to-text/scribe-v2` | $0.016 | 2.4 s | word |
| All 8 clips joined | `fal-ai/elevenlabs/forced-alignment` | **$0.22** | - | character |
| 15 LLM calls | `openrouter/router` | $0.0008 | 2.3 to 3.3 s | - |

### 8.2 Method (1) native timing against method (2) forced alignment, same audio [M]

Reference: energy in 10 ms windows. "Onset" is the first sound after at least 80 ms of quiet. "Closure" is the energy dip of p, b, m above 700 Hz, compared with the centre of the sound that **our own phoneme code** produces. Values: median / p90 of the absolute error, then the bias, in ms (negative = too early).

| | Native, v4 family | Forced, same audio | Native, v2 / v2.5 | Forced, same audio |
|---|---|---|---|---|
| Word onset | 50 / 90, -22 (n 16) | 69 / 89, +69 | **36 / 57, -36** (n 11) | 45 / 70, +45 |
| p, b, m closure | 34 / 73, +11 (n 12) | 58 / 98, +37 | **36 / 59, +19** (n 13) | 46 / 78, +46 |

| Clip | Monotonic, overlaps | Coverage of the audio | Last character end against audio end |
|---|---|---|---|
| v4-en, v4turbo-en, -pl, -num, -tags | yes, 0 | 1.00 | +80 ms |
| turbo25-en | yes, 0 | 0.997 | -26 ms |
| mlv2-en | yes, 0 | 0.996 | -35 ms |
| forced alignment, all clips | yes, 0 | 0.89 to 0.97 | -126 to -369 ms |

- **Method (1) wins:** better in 7 of 8 values, 13 to 47 times cheaper than a forced alignment call, and no extra step.
- Scribe v2 and the forced aligner give identical word starts (median 0, p90 0 ms), so Scribe is the cheap choice if a voice has no timing.
- The samples are small (11 to 16 points) and the reference is acoustic, not hand-labelled.

### 8.3 Lead finding on timing (not re-measured here) [L]

The numbers above use the provider times directly. The product adds one step, `rescaleAlignmentToAudio(..., detectSpeechBounds(...))` (`speech-backend.ts:118-126`). On these 7 clips that step makes good timing worse: the error at a word restart after a pause rises from 42 ms to **137 ms** on average (maximum 412), and 38 % of the letters move by more than 80 ms. Reason: it pins the first and last character to the audible speech, but in real ElevenLabs timing a full stop or a space carries the pause. The bounds also fail on whispered speech: worst letter 457 ms, against 53 ms without them.

**Final rule [L]:** keep the timing when it covers 90 to 110 % of the chunk, otherwise scale the whole chunk, and never use the speech bounds. Three synthetic tests from 17-03 must be rewritten. The same rule covers the "Listen" clip. Scripts: `tmp-func/lead/rescale-check.mjs`, `rescale-fix.mjs`, `rescale-final.mjs`.

### 8.4 Recommended production clip

- **Model:** `multilingual-v2` for the most precise mouth (it is also the model in 11.2-03), or `eleven-v4` for a livelier voice. Timing is good enough in both; the choice is by ear.
- **Text:** the planned sentence contains "3D". Write "three D", or drop it, because digits have no phonemes today.
- **Cost:** 168 characters are $0.0168 (v2) or $0.0134 (v4) per take, about **$0.05 for three takes**.
- **Format:** the files already match the 11.2-03 contract. Add `source: 'elevenlabs'` if wanted; the code accepts it missing. v2 clips have one extra space at each end, so `chars.join('')` is not equal to `text`.
- **Licence, not legal advice:** fal marks these endpoints "Commercial use" [S43], fal's terms have no explicit sentence on who owns the output and give no warranty for it [S44], and ElevenLabs' terms leave output rights with the user [S45]. ElevenLabs' own free plan would need attribution. Output of its beta services may not be used in production or commercially [S45]; neither model is marked as beta in the pages we read. Suggested credit: "Voice generated with ElevenLabs through fal.ai".

### 8.5 Files

All under `L:\tmp\claude\s\484526048109\scratchpad\experiments\`: `COSTS.md`; clips `v4-en`, `v4turbo-en`, `turbo25-en`, `mlv2-en`, `v4turbo-pl`, `v4turbo-num`, `v4turbo-tags` (each `.wav` PCM16 mono 24 kHz + `.json` contract); `raw/` (provider answers); `timing-quality.json`, `timing-quality-pooled.json`, `pipeline-closures.json`, `llm-eval.json`. Best samples to hear: `mlv2-en.wav`, `v4-en.wav`, `v4turbo-pl.wav`. Scripts and the GLB variants: `tmp-func\stack\` (`quality2.mjs`, `pipeline.mjs`, `costmodel.mjs`, `glb\build.mjs`, `glb\out\meshopt-q16+webp85.glb`).

## 9. Images (GPT Image through codex2)

OpenAI's calculator [S46], 1536 x 1024: GPT-Image-2.6 low $0.020, medium $0.034, high $0.041, max $0.165.

| Use | Recommendation |
|---|---|
| README hero | **real screenshot or short GIF**; for a portfolio the proof is the product |
| Social preview | real screenshot with a text overlay; free |
| Scene backgrounds | the one place where generated images pay: 4 scenes x 3 takes at high = about $0.50. Only if the owner wants photographic scenes |

## 10. Rejected

| Idea | Why not |
|---|---|
| Official ElevenLabs SDK as a dependency | plays the audio itself, no shared time axis. Its MIT source is the best reference for S-05 to S-08 and S-14 |
| Nebius or another custom LLM to save money | at most $0.0005 per minute against Luna |
| ElevenLabs Realtime v1 Mini / Max | $0.0837 / $0.0998 per minute, no custom LLM and no expressive mode setting; timing not documented |
| OpenAI Realtime, Gemini Live | cheaper, but no mouth timing |
| Own pipeline now (LiveKit, Pipecat) | needs a server; no return below about 1,000 minutes per month |
| Forced alignment for clips | $0.22 per call and later by 45 to 69 ms than the sound |
| Wizper on fal for word times | returns segments only now |
| Draco, gltfpack, sparse + quantised | no gain on morph data, lost names, broken output (3.4) |
| KTX2 textures | textures are only 1.71 MB and the transcoder alone is 263 kB gzip |
| TypeScript 7 | typescript-eslint does not support it yet |
| `--no-isolate` for DOM tests | state leaks between files (1 failure also with jsdom) |

## 11. Needs the owner

1. **Dashboard, about 10 settings:** check which LLM and voice model the agent uses, select Luna, add Haiku 5.5 as fallback, and apply the table in 5.5.
2. **Dashboard, events and tools:** add `agent_chat_response_part` and `agent_response_complete` to `client_events`; create the scene tool.
3. **Taste:** which clip and voice becomes the public "Listen" sample.
4. **Inworld account for S-20:** the On-Demand plan lists up to 70 minutes of speech for free; for recognition the two official pages disagree (400 or 600 minutes) [S34]. Also a decision about a small token backend.
5. **Nebius key**, only for evaluation runs.

## 12. Not verified

- The live agent: no session was opened, on purpose. Unknown: its LLM and voice model, whether digits, tags and `is_final` really arrive, real latency, real invoice.
- The small avatar file and its decoder on a real phone.
- Time to first token of any LLM.
- Inworld, Cartesia, LiveKit, OpenAI, Gemini, Deepgram: documents only, no call. Inworld's voice quality, phonemes and visemes for Polish, its delay with timestamps on (the docs say it adds latency) and the availability of GPT-6 Luna there.
- Whether Gemini Live bills the earlier audio again on each turn; the table counts new audio only.
- "Persistent sessions" of ElevenLabs: present in the SDK source, but the docs page needs a login. Do not plan on it.
- Loudness target: read in secondary sources, not in the AES document.
- Voice quality: judged by numbers only, nobody listened.
- The full test suite on the new toolchain; the look with three r188.

## 13. Sources (all read on 2026-12-25)

| No. | Source |
|---|---|
| S1 | https://registry.npmjs.org/ (one request per package) |
| S2 | https://github.com/vitejs/vite/blob/v8.0.0/docs/guide/migration.md |
| S3 | https://vitest.dev/guide/migration.md |
| S4 | https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ (through search results) |
| S5 | https://raw.githubusercontent.com/nodejs/Release/main/schedule.json |
| S6 | https://github.com/mrdoob/three.js/wiki/Migration-Guide |
| S7 | https://github.com/mrdoob/three.js/tree/r188/src (shader chunks, `WebGLShadowMap.js`, `PMREMGenerator.js`) |
| S8 | https://threejs.org/examples/models/gltf/Soldier.glb (response headers) |
| S9 | https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src |
| S10 | https://github.com/elevenlabs/packages/tree/6545863ffdb9cc9b68f14be1d805b8dc19281f41/packages/client (`src/` and `worklets/`) |
| S11 | https://elevenlabs.io/docs/asyncapi/elevenagents.json |
| S12 | https://elevenlabs.io/docs/eleven-agents/customization/events/client-events.md |
| S13 | https://elevenlabs.io/docs/eleven-agents/customization/events/client-to-server-events.md |
| S14 | https://elevenlabs.io/docs/changelog/2026/4/27.md |
| S15 | https://elevenlabs.io/docs/eleven-agents/customization/authentication.md |
| S16 | https://elevenlabs.io/pricing/agents |
| S17 | https://elevenlabs.io/pricing/api |
| S18 | https://api.elevenlabs.io/v1/convai/llm-usage/calculate (POST, no key) |
| S19 | https://elevenlabs.io/docs/eleven-agents/customization/llm.md |
| S20 | https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm.md and `/llm/llm-cascading.md` |
| S21 | https://docs.tokenfactory.nebius.com/api-reference/introduction.md and `/ai-models-inference/function-calling.md` |
| S22 | https://tokenfactory.nebius.com/api/public/models_info |
| S23 | https://elevenlabs.io/docs/overview/models.md |
| S24 | https://elevenlabs.io/docs/eleven-agents/best-practices/prompting-guide.md |
| S25 | https://api.elevenlabs.io/openapi.json and https://elevenlabs.io/docs/eleven-agents/customization/conversation-flow.md |
| S26 | https://docs.inworld.ai/realtime/connect/websocket.md and `/portal/session-tokens.md` |
| S27 | https://docs.inworld.ai/realtime/provider-data.md and `/tts/capabilities/` `multilingual.md`, `timestamps.md`, `lipsync.md` |
| S28 | https://docs.cartesia.ai/api-reference/tts/websocket |
| S29 | https://docs.cartesia.ai/api-reference/agents/agent-websocket.md |
| S30 | https://docs.livekit.io/agents/multimodality/text.md |
| S31 | https://developers.openai.com/api/docs/guides/realtime-conversations.md |
| S32 | https://ai.google.dev/gemini-api/docs/live-api/capabilities.md.txt |
| S33 | https://developers.deepgram.com/llms.txt and https://deepgram.com/pricing |
| S34 | https://inworld.ai/pricing and https://docs.inworld.ai/portal/billing.md |
| S35 | https://livekit.com/pricing |
| S36 | https://cartesia.ai/pricing |
| S37 | https://developers.openai.com/api/docs/pricing and `/guides/voice-latency-cost.md` |
| S38 | https://aistudio.google.com/docs/pricing |
| S39 | https://platform.claude.com/docs/en/models/haiku-5-5/overview |
| S40 | https://elevenlabs.io/docs/eleven-agents/customization/agent-testing.md |
| S41 | https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode.md |
| S42 | https://productionadvice.co.uk/td1008/ (through search results) |
| S43 | https://fal.ai/models/elevenlabs/tts/eleven-v4 and https://fal.ai/models/fal-ai/elevenlabs/tts/multilingual-v2 |
| S44 | https://fal.ai/terms |
| S45 | https://elevenlabs.io/terms and https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform.md |
| S46 | https://developers.openai.com/api/docs/guides/image-generation.md |
| S47 | https://elevenlabs.io/docs/eleven-agents/libraries/web-sockets.md |
