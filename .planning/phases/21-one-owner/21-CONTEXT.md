---
phase: 21-one-owner
type: context
milestone: v1.3
created: "2026-12-25"
base_commit: e0075ce
---

# Phase 21 context: one owner each

Source: `.planning/research/v1.3/01-architecture-analysis.md` (section 6, findings A-xx), `03-lead-audit.md` (decisions D-01 to D-15, contract rules C1 to C6) and `04-plan-review.md`. Where they differ, the audit counts. The plans contain everything an implementer needs.

## Why this phase exists

Phase 20 corrected single mistakes. Most of them had one cause: **nobody owns the sound, and nobody owns the state of the conversation.** Six places start sound, ten stop it, twelve write the state. After this phase one object owns the sound (`SpeechOutput`), one owns the conversation (`VoiceSession`), and one interface describes a voice provider (`VoiceBackend`).

## What is true after Phase 20

| Fact | Where | Plan |
|---|---|---|
| Live answers, samples, the Audio2Face demo (A2F: a program that computes the face from sound) and Compare each call `playChunk` and `hardStop` themselves. The first live chunk during a comparison is stopped by the comparison that it cancels | `src/audio/speech-backend.ts`, `src/features/compare-controller.ts`, `animation-controller.ts`, `conversation-controller.ts` | 21-01 |
| Only a call unlocks the sound. A sample or a comparison before the first call is silent, while the mouth moves | `speech-backend.ts`, `startSession` | 21-01 |
| Compare measures the end of a track with timers and cuts it on headphones with high latency | `compare-controller.ts`, `run` (loop over `hasPendingAudio`) | 21-01 |
| `voice:state` says `speaking` long after a short answer, `listening` while no connection stands, and changes with a sample phrase. The dock then offers "End conversation" without a call | `speech-backend.ts`, `conversation-dock.ts` | 21-02 |
| A server that never answers gives no error. Start, cancel, Start during the microphone question ends with nothing | `speech-backend.ts`, `start`; `conversation-controller.ts`, `startPromise` | 21-02 |
| An embedding page can start a conversation without an avatar, and never hears why one failed | `conversation-controller.ts`, `setupEmbedBridge` | 21-02 |
| `MicCapture.onLost` exists and nobody uses it | `src/audio/mic-capture.ts` | 21-02 |
| The agent cannot change the expression of the avatar; every tool call gets an error | `src/audio/raw-wss-client.ts` | 21-02 |

## Decisions

| ID | Decision | Reason |
|---|---|---|
| 21-D1 | Whoever wants to speak calls `SpeechOutput.claim(owner)`. A new claim ends the old one. No queue, no priorities, no mixing | Every present case is "the newest one speaks" |
| 21-D2 | `claim()` unlocks the sound and is called in the click, before the first `await` | Browsers allow sound only then |
| 21-D3 | The data chooses the track of the face (letters or frames). `src/lipsync/animation-router.ts` goes | Nobody has to restore a mode afterwards |
| 21-D4 | "Heard" is measured on the audible clock (`src/audio/audible-clock.ts`: audio time minus output latency) | Headphones can be 300 ms late |
| 21-D5 | **End of an answer** (audit D-03): everything was heard, and the end marker was seen (`is_final` or `agent_response_complete`) or 300 ms passed without a chunk | Not every agent sends the marker |
| 21-D6 | Limits: 8 s from the open microphone to the greeting of the agent, 35 s for a reconnect. No limit while the browser asks for the microphone | The probes allow 11 s. Five attempts with pauses take 31 s. A visitor may think about the question |
| 21-D7 | One `AbortController` per call. Aborting it releases microphone and connection; nothing of an old call reaches a new one | Replaces `startPromise`, `startGeneration` and `isRunning` |
| 21-D8 | The backend reports facts. It does not play, does not know whose turn it is and has no text for the visitor | A whole conversation runs in a test, and a second provider is one file |
| 21-D9 | `voice:session` carries the state for the page. `voice:state` keeps its four values for embedding pages and is derived. `voice:muted` goes | audit D-06 |
| 21-D10 | When the agent has called `set_emotion`, the words of the answer do not change the expression until the visitor has spoken again or the call is over | The agent knows better than a list of words (20-09) |
| 21-D11 | The 3D picture does not change | audit D-09 |

## Contract with Phase 22

The names are in the audit, section "Interface contract between Phase 21 and Phase 22". Who delivers what:

| Rule | Meaning | Plan |
|---|---|---|
| C1 | `speech:interruption`: queued sound was cut before it was heard. Only `SpeechOutput` emits it, once per cut. Never when everything was heard | 21-01 |
| C2 | `audio:chunk` comes from `SpeechOutput` for the owners `live`, `demo`, `studio`, not for `compare`. A chunk with frames instead of letters (the A2F demo) sends none, as today: the event requires letters | 21-01 |
| C3 | A correction by the server goes only to the embedding page | 21-02 |
| C4 | Connection lost: what has arrived is heard to its end, phase `reconnecting`, mute stays, the microphone sends nothing before the new greeting | 21-02 |
| C5 | The agent hangs up: `off` at once, the last sentence is heard to its end | 21-02 |
| C6 | `services.compare.cancel()` is safe at any time | 21-01 |

Order when a conversation fails: `voice:session` with `off`, then `voice:error` with a code, in the same task. `voice:session` is emitted only when `phase`, `turn` or `muted` changes.

## Order

21-01 is wave 2 and runs alone, 21-02 is wave 3 and runs alone. Both edit `conversation-controller.ts`, `container.ts`, `app-types.ts` and `ARCHITECTURE.md`. Between them the app must work: after 21-01 the old backend class still exists, but it hands its chunks over instead of playing them.

## Prototype

`L:\tmp\claude\s\484526048109\scratchpad\tmp-arch\phase21\`: `app1\` is a complete app with 21-01, `app\` one with both plans. Copy from there, not from `overlay\`, which is slightly older. The code compiles; the state of its checks is in each plan. Nobody has reviewed it, it stands on an early state of Phase 20, and it lacks what the plans list under "Not in the prototype". The scratch folder will be deleted; the plans are complete without it.

## Traps

- `ARCHITECTURE.md` has a catalogue of the events with the files that emit and hear them. `tests/architecture-doc.test.ts` compares it with the code. Change both in the same commit. Cite `path#name`, never a line.
- The live claim stays open over several answers of a call. Only a cut, another claim or the end of the call ends it.
- A hidden tab runs timers late. The end of an answer may then be reported late; nothing may depend on the exact moment.
- `src/lipsync/` and `src/audio/` must not import `src/features/` (`tests/layering.test.ts`).
- Vitest fake timers move `performance.now()`, not the clock of an `AudioContext` double. `tests/helpers/speech-fixture.ts` (21-01) couples both.
- `tests/copy.test.ts` rejects literals with letters after `text`, `title`, `textContent`. Call `t('…')` at the place of use.

## Out of scope

- The look of the chip, the dock and the messages, the level bar, Play demo (Phase 22).
- Splitting `FaceController`, a table of settings, a lazy Studio, agent configuration in the repo (second iteration).
- A second voice provider, a list of providers, signed URLs (audit D-13).
