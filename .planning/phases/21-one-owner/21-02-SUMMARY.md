---
phase: 21-one-owner
plan: 02
status: complete
type: execute
requirements: [OWN-05, OWN-06, OWN-07, OWN-08, OWN-09, OWN-10, OWN-11]
commits: 3
plan_head_before: ee76d45
plan_head_after: ba24f30
created: "2026-12-25"
human_pending: ["register the client tool set_emotion in the ElevenLabs dashboard (docs/2)", "one call with the real agent"]
---

# Plan 21-02 summary: one owner of the conversation

**One object, `VoiceSession`, writes the state of a call. The page shows what is true, and a failed call ends with a reason and a way to start again.**

## What changed for the user

- The status names the question for the microphone, connecting, reconnecting and "muted". It says "listening" only after the agent has greeted.
- A silent server ends the call after 8 s, a lost connection after 35 s, each with one message.
- After an answer the status returns to the visitor, also when the agent sends no end flag. After a hang-up the last sentence is heard to its end.
- A sample phrase no longer looks like a call. During a call it does not end the call.
- Without an avatar on the stage no call begins, also not from an embedding page.
- The agent can choose the expression (`set_emotion`), once the owner has registered the tool.

## What changed in the code

- New: `src/types/voice.ts`, `src/features/voice-session.ts`, `src/features/client-tools.ts`, `src/audio/elevenlabs-backend.ts`. `speech-backend.ts` is gone. `ConversationController` only translates.
- New event `voice:session`; `voice:error` carries a code; `voice:muted` is gone. `ARCHITECTURE.md`, `README.md` and `docs/` describe it.
- The fixes of 20-11 (mute with a generation, old socket closed, order of the retry timer, errors of handlers) are kept with their tests.

## Deviations

- The code, its tests and the documents are one commit: the removed class is used in all of them, and no smaller step passes the gate.
- During a skip an empty chunk does not restart the 2 s, as in the old tests. A second click on "Interrupt" during a skip does nothing.
- A sample phrase that is playing when a call starts gives an embedding page a short `idle` before `thinking`.

## Changed tests

| Test | Reason |
|---|---|
| `speech-backend`, `conversation-controller-start`, `conversation-dispose` | removed by the plan with their class; replaced by `voice-session`, `elevenlabs-backend`, `conversation-controller`. "A mute set while the sound is being unlocked reaches the microphone" is in `voice-session` |
| `call-paths` | on the new classes, with the real `MicCapture`. The socket and the microphone close at once, `idle` comes after the heard end; new cases for 35 s and for an embedding page |
| `raw-wss-client`, `raw-wss-reconnect` | a reason instead of a sentence; tool calls are reported, not answered by the socket |
| `mic-capture-device` | chunks are samples, not base64; error codes |
| `states-recovery`, `a11y-dom`, `responsive-layout`, `lipsync-degradation-chip`, `helpers/ui-fixtures` | `voice:session` and codes; a correction no longer reaches the page |
| `compare-controller`, `container` | new cases for the last turn; `dispose()` during a call |

Red check, made after the code: with the old versions of seven changed source files 58 of 183 tests failed. Many of them fail because the interface changed, not because they show an old defect. Without the line that repeats the mute, the mute case fails. The tests of the new classes have no red run.

## Checks

| Check | Result |
|---|---|
| Full gate | pass: typecheck, lint, format, 88 files with 1263 tests, build. An earlier run failed on 2 lint errors (fixed) and ran 2 test files again after a time limit |
| Probes of the plan | 13 of 13 |
| Other probes | all of `session`, `protocol` and `playback` pass (26 with those of the plan), also `clean-load`, `avatar-missing-is-honest`, `progress-is-true`. `no-flicker-inside-an-answer` passed 3 more times without a retry |
| Probes that fail | 14 in `shell`, `captions` and `studio`; the same 14 fail with `w1`. `sub-path-build` was skipped (needs a second build) |
| `scripts/smoke/run.mjs` | all pass, the list of known failures is empty |
| Visual lock, interface lock against `w1` | identical: 10 frames, 36 states |
| `rg` for the old names in `src tests README.md ARCHITECTURE.md docs` | nothing |

## Not verified

- A call with the real agent, and whether it calls `set_emotion`: all checks use a scripted server.
- Safari, Firefox, and a microphone that is unplugged on a real computer.
