# Avatar — a real-time conversational 3D avatar in the browser

An interactive 3D avatar that **holds a voice conversation with you**. It listens through your microphone, answers out loud through ElevenLabs Conversational AI, and keeps its lips, gaze and blinks in step with the speech. When you interrupt it mid-sentence (*barge-in*), the old audio is dropped and the face returns to neutral.

<!-- 13-03: hero screenshot (dark theme, avatar mid-speech). Alt: "The Avatar talking —
     mouth shapes match the audio waveform playing in real time." ≤ 300 kB. -->

**What makes it interesting:** lip-sync is not canned blendshape playback. The client converts English text to phonemes with the CMU Pronouncing Dictionary (with fallback rules for unknown words), maps them to ARKit viseme targets, and schedules them against the same audible clock that plays the audio. After an interruption, audio that is already queued stops, and audio of the interrupted answer that arrives later is dropped. A second animation source, neural frames in the Audio2Face style, has its own path to the face. The codebase is TypeScript in strict mode with automated tests, and the planning process records each architectural decision.

## Quickstart

```bash
git clone https://github.com/kpulka/Avatar.git
cd Avatar
npm install
npm run dev        # → http://localhost:5310
```

Requires **Node.js 20.19 or newer** (ESLint 10 sets that floor; CI runs Node 22).

- **The avatar appears with no setup.** The MetaPerson model is committed in the repo (`public/models/avatar.glb`, 11.9 MB) and loads at startup.
- **Hear it right away (no agent, no microphone, no backend):** press **Play demo**. The avatar speaks a short recording (an AI voice, made with ElevenLabs) with captions. For developers: in the Studio (`?studio=1` or Ctrl+Shift+D) **Sample speech (EN)** in the tab **Animation** speaks with generated tones, and **A2F demo (frames)** in the tab **A2F** plays `public/demo/demo-speech.wav` with generated frames.
- **To talk with it:** in Studio → **Session**, paste the public `agent_id` of an ElevenLabs Conversational AI agent, press **Start conversation** in the dock, and allow microphone access. A `?agent_id=` URL parameter takes priority over the saved value. In a frame of another page only the parameter counts ([docs/8](docs/8-embedding.md)). If neither is set, the app uses the default agent ID bundled in `src/audio/agent-config.ts`. The public build has none: a visitor hears the recorded demo, or enters an own agent ID in Settings.
- **Presentation mode:** press **H** to hide the controls; **H** or **Esc** brings them back. Captions stay.

<details>
<summary>Troubleshooting</summary>

- **The conversation does not start?** The banner says why: the microphone is blocked or missing, the voice service did not answer, or the agent is not available. The client connects without a signed URL, so the agent must allow public connections. Check the agent ID in Studio → Session.
- **Port 5310 busy?** The port is pinned in `vite.config.ts` (`strictPort: true`), so Vite fails instead of picking another port. Change `server.port` there.
- **Mic blocked?** The browser gates microphone access per origin. Check the permission in the address bar. The app shows the microphone error in the connection banner.
- **No WebGL?** The app shows a fallback card ("WebGL not supported") instead of a black canvas.

</details>

<!-- 18-05: live demo link line — "Try it without installing anything: <GitHub Pages URL>"
     (demo mode: avatar + demo speech, conversation = bring-your-own agent_id). -->

## Status

✅ implemented and covered by automated tests · 🧪 experimental: code exists, not wired end to end · 🚧 planned, documents only. Verified 2026-12-25.

| Area | Status | Evidence |
|---|---|---|
| Voice loop: mic → ElevenLabs agent → speech | ✅ | `tests/voice-session.test.ts`, `tests/elevenlabs-backend.test.ts`, `tests/call-paths.test.ts`. A live round trip needs a reachable agent and is not part of the automated suite. |
| English lip-sync (CMUdict phonemes → ARKit visemes) | ✅ | `tests/g2p-en.test.ts`, `tests/viseme-mappings.test.ts` |
| Polish lip-sync (digraphs sz, cz, rz, dz; nasal vowels) | ✅ | `tests/g2p-pl.test.ts`, `tests/viseme-mappings.test.ts` |
| Barge-in (epoch-tagged audio, stale chunks dropped) | ✅ | `tests/barge-in-pipeline.test.ts`, `tests/race-condition-epoch.test.ts` |
| Gaze, blinks, head micro-movements | ✅ | `tests/gaze-saccades.test.ts`, `tests/procedural-blink.test.ts`, `tests/head-micro-movements.test.ts` |
| Dual UI: user layer and studio (`?studio=1`) | ✅ | `tests/ui-mode.test.ts` |
| A/B comparison of animation algorithms on the last turn | ✅ | `tests/compare-controller.test.ts`, `tests/compare-ui.test.ts`. Works with `npm run dev` and a local Audio2Face server; the security policy of the production build blocks that address. |
| Audio2Face, local (neural frames) | 🧪 | `a2f/` proof of concept and `src/lipsync/a2f-parser.ts`. The frame path plays, but no Audio2Face backend is wired end to end. |
| Audio2Face, cloud (Cloud Run) | 🚧 | Design only: `docs/7-audio2face-cloudrun.md` |

## Key decisions (and what was rejected)

| Decision | Rejected alternative | Why |
|---|---|---|
| **ElevenAgents** for the whole conversation loop (speech-to-text, LLM, text-to-speech and turn-taking on the server) | Own STT / VAD / LLM / TTS pipeline | Turn-taking is the hardest part; the server does it, and the client owns the time-critical scheduling. Docs: [docs/2](docs/2-elevenlabs-wss-integration.md) |
| **Raw WebSocket** to the agent | `@elevenlabs/client` audio playback | The SDK plays audio itself, so there is no shared time axis and lip-sync drifts. The raw socket delivers PCM and character alignment on our clock. Docs: [docs/2](docs/2-elevenlabs-wss-integration.md) |
| **Character alignment → visemes**, with a phoneme layer (CMUdict) between text and face | Acoustic viseme extraction (Rhubarb / MFCC WASM) | Alignment arrives with the audio at no CPU cost. Acoustic analysis is deferred as a fallback. Docs: [docs/3](docs/3-lip-sync-and-coarticulation.md) |
| **MetaPerson GLB + ARKit-52** blendshapes | Ready Player Me (closed), MetaHuman (needs Unreal / Pixel Streaming) | A realistic, web-optimized model with a standard morph rig. Docs: [docs/1](docs/1-architecture-and-3d-models.md) |
| **Single writer:** `FaceController` is the only caller that applies face weights | Letting each feature write shapes | One state machine and one barge-in epoch, with no competing writers. Docs: [docs/4](docs/4-audio-and-barge-in.md) |
| **Epoch-based barge-in** | Hard reset or a frozen face | Audio that is already queued stops at once, and audio of the interrupted answer that arrives later is dropped. Docs: [docs/4](docs/4-audio-and-barge-in.md) |

## Architecture in one paragraph

The server (ElevenAgents) does the AI; the client does the timing. Audio playback and facial animation are scheduled on one audible clock, and every audio chunk carries an epoch, so an interruption invalidates everything that is already queued. Two animation sources, algorithmic visemes and neural frames, drive the same face controller. The code is split into `src/app` (composition root in `container.ts`, typed event bus, settings), `src/audio` (WebSocket client, microphone capture, audio engine), `src/lipsync` (phonemes, visemes, face controller), `src/avatar` (GLB loader, ARKit driver), `src/features` (controllers) and `src/ui` (user and studio layers). Design details: [docs/1-architecture-and-3d-models.md](docs/1-architecture-and-3d-models.md) and [docs/4-audio-and-barge-in.md](docs/4-audio-and-barge-in.md).

## Documentation

| Doc | What's inside |
|---|---|
| [docs/0-roadmap-poc-mvp.md](docs/0-roadmap-poc-mvp.md) | PoC → MVP plan, risk register, engineering principles |
| [docs/1-architecture-and-3d-models.md](docs/1-architecture-and-3d-models.md) | 3D model decision, abstraction layers, GLB loading, ARKit-52 |
| [docs/2-elevenlabs-wss-integration.md](docs/2-elevenlabs-wss-integration.md) | WebSocket protocol, auth, events, character alignment |
| [docs/3-lip-sync-and-coarticulation.md](docs/3-lip-sync-and-coarticulation.md) | Character and phoneme → ARKit tables (EN and PL), coarticulation, smoothing |
| [docs/4-audio-and-barge-in.md](docs/4-audio-and-barge-in.md) | PCM playback, gapless scheduling, interruption handling |
| [docs/5-shaders-and-realism.md](docs/5-shaders-and-realism.md) | Skin materials, lighting, tone mapping |
| [docs/6-opensource-analysis-and-future.md](docs/6-opensource-analysis-and-future.md) | Open-source landscape, agent-driven emotions, later phases |
| [docs/7-audio2face-cloudrun.md](docs/7-audio2face-cloudrun.md) | Neural track: local PoC to a Cloud Run deployment plan |
| [docs/8-embedding.md](docs/8-embedding.md) | The avatar on your own page: a page to copy, commands, events, limits, data |
| [docs/9-directions.md](docs/9-directions.md) | Where the app can go next: showcase, component, one use; cost, models, law, order |
| [docs/a2f-local-setup.md](docs/a2f-local-setup.md) | Local Audio2Face environment setup |
| [docs/en-visemes.md](docs/en-visemes.md) | Working notes: English articulation → ARKit parameters |

How the code is layered, how events flow and how to extend it: [ARCHITECTURE.md](ARCHITECTURE.md). The animation runtime and the lip-sync pipeline are covered in [docs/4](docs/4-audio-and-barge-in.md) and [docs/3](docs/3-lip-sync-and-coarticulation.md).

## How this repo is run

The project uses GSD (Get Shit Done), a spec-driven planning workflow: every phase has a context document, plans with acceptance criteria, and a verification record. Phases 1 to 11 are kept in Polish as a historical record; from phase 12 onward the project is in English. Decision log and phase map: [`.planning/README.md`](.planning/README.md).

## Verification

```bash
npm run verify
```

One chain, stops at the first failing step (the failing step is the last one named in the output). It is `typecheck && test && build && lint && format:check`; the steps also run on their own:

```bash
npm run typecheck     # tsc over src AND tests (tsconfig.test.json), noUncheckedIndexedAccess on
npm test              # vitest: unit tests, the language gate, the import-layer gate
npm run build         # tsc (strict, src only) + vite production build
npm run build:public  # the page for visitors: no agent ID inside, address /Avatar/, checks its own result
npm run lint          # ESLint (typescript-eslint, type-checked), zero warnings, layering rule
npm run format:check  # Prettier over src, tests, scripts and the TS config files
```

A build reads three optional variables. `VITE_PRIVACY_URL` puts a link "Privacy" behind the AI notice of the first screen. `VITE_NEXT_URL` together with `VITE_NEXT_LABEL` puts a link there after the demo has been heard. Both addresses must begin with `https://`. A fourth one, `VITE_EMBED_ORIGINS`, fixes the pages that may talk to the avatar in a frame ([docs/8](docs/8-embedding.md)).

Two more checks run the app itself. They open the production build in Google Chrome and talk to a scripted voice agent, so they need a build and an installed Chrome:

```bash
npm run smoke         # does the avatar load, speak and stop? never calls the real voice agent
npm run acceptance    # the browser probes: what a visitor should experience, also with a scripted agent
```

The workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs `npm ci`, `typecheck`, `lint`, `format:check`, `test`, `build` and `smoke` on Node 22 for every push to `master` and every pull request. A second job builds the public page, checks its size and runs the probes that fit it. Its status:

[![CI](https://github.com/kpulka/Avatar/actions/workflows/ci.yml/badge.svg)](https://github.com/kpulka/Avatar/actions/workflows/ci.yml)

## License

Copyright (c) 2026 kpulka. All rights reserved. This project is **All Rights Reserved**: no license is granted to use, copy, modify or distribute it. See [LICENSE](LICENSE) for the terms. Commercial use requires written permission from the owner, requested through [github.com/kpulka](https://github.com/kpulka).

Third-party dependencies keep their own licenses. All lock-file entries declare permissive licenses (MIT, Apache-2.0, BSD, ISC and similar), except the build tool `lightningcss` and the test tool `axe-core` (both MPL-2.0, none of their code is in the bundle), as recorded in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
