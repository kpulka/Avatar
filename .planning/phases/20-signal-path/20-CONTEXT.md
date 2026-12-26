---
phase: 20-signal-path
type: context
milestone: v1.3
created: "2026-12-25"
base_commit: e0075ce
---

# Phase 20 context: correct signal path

Source: `.planning/research/v1.3/01-architecture-analysis.md` (findings A-xx), `02-functional-analysis.md` (F-xx, U-xx) and `03-lead-audit.md` (decisions D-01 to D-15). Where they differ, the audit counts.

This phase corrects wrong behaviour inside the present structure. It moves no responsibility from one module to another; that is Phase 21. So most plans touch few files, do not depend on each other and run at the same time.

## Plans

| Plan | What the visitor or the developer notices | Written by |
|---|---|---|
| 20-01 Protocol truth | "Interrupt" really stops the answer, a hang-up is final, every call starts with the microphone on | architecture lead |
| 20-02 Mouth and playback timing | lips on time, no gap between chunks, blinking from the first second | architecture lead |
| 20-03 Spoken form for the mouth | the mouth speaks numbers and skips stage directions such as `[laughs]` | functional lead |
| 20-04 Truthful comparison | labels name the version that plays now, no request without a click | architecture lead |
| 20-05 Safe settings | a wrong file is refused, a valid one works at once, new defaults reach old visitors | architecture lead |
| 20-06 Shell fixes | a broken panel removes only itself, leaving the Studio works, a locked page stays locked | architecture lead |
| 20-07 Microphone that lets go and sounds clean | no recording light after an error, no aliasing, a lost headset is noticed | architecture lead |
| 20-08 Avatar rig and honest loader | true percentage, honest error, works under `/Avatar/` | architecture lead |
| 20-09 Emotion words and even easing | no smile at "I am not happy", same speed on every screen | functional lead |
| 20-10 Renderer details | three small mistakes | architecture lead |

20-02 starts after 20-01, in the same worktree, because both edit `src/audio/speech-backend.ts`. All others start from the code after wave 0 (plans 19-01 and 19-04).

## Decisions

| ID | Decision | Reason |
|---|---|---|
| 20-D1 | **End of an answer** (audit D-03): the queue has been heard **and** the last chunk is known (`is_final` or `agent_response_complete`) or no chunk came for 300 ms. | Not every agent sends the flag. Phase 20 uses the flag only where audio is dropped; the full rule arrives with `VoiceSession` in 21-02. |
| 20-D2 | **Skip by the button** (audit D-02): drop audio until the first of `is_final`, `user_transcript`, `agent_response_complete`, an interruption by the server (20-D3 decides from there), or 2 s without a chunk. No comparison of ids, and `agent_response` does not end it. | No document says which ids belong to one answer, and the text of a skipped answer can arrive late. |
| 20-D3 | **Interruption by the server:** audio with an `event_id` lower than the one in the message is dropped. An equal id is live. | The rule of the vendor SDK. |
| 20-D4 | **Close code 1000 after the metadata** means that the agent ended the call. No reconnect. | A reconnect is a new conversation that the owner pays for. |
| 20-D5 | **Letter times** are kept when the text covers 90 to 110 % of the chunk, otherwise the whole chunk is scaled (audit D-01, rule A). | Measured on 40 chunks of 7 real clips: 0 ms error instead of 98 ms. |
| 20-D6 | An import needs its own field `schemaVersion`. The rule lives in `importProfile`, not in `validateSettings`. | `validateSettings` also reads old stored entries, which must stay valid. |
| 20-D7 | The store writes only values that differ from the defaults, and values of locked keys. | Today every first visit freezes all defaults of that day. |
| 20-D8 | A locked `uiMode` means: the page starts in the user layer and only `?studio=1` opens the Studio. Leaving it always works. | A page that embeds the avatar can hide the Studio, and the owner still has one documented way in. This closes the open point about `?studio=1` in `STATE.md`. |
| 20-D9 | A missing avatar file is an error, not a reason to show the generated head. The head stays a tool of the Studio. | A visitor cannot know that the head is a stand-in. |
| 20-D10 | There is no fallback from the audio worklet to `ScriptProcessorNode`. | Every browser that runs the WebGL2 scene has the worklet. A second path would never be tested. |

20-D1 to 20-D4 are written down for developers in `docs/2-elevenlabs-wss-integration.md` (plan 20-01). Phase 21 moves the code and keeps the rules.

## Two easings, on purpose

Plans 20-02 (the mouth goes back to neutral) and 20-09 (a change of emotion) solve the same problem in two ways. The first curve is applied to the present weight in every frame, so an exponent of the frame time is enough. The second is a finished curve over 0.4 s, so a table over time is exact. Do not merge them.

## Rules for every plan of this phase

1. **No event gains or loses a file that emits it or listens to it.** `tests/architecture-doc.test.ts` compares the event catalogue in `ARCHITECTURE.md` with the code, and only 19-03 edits that document in this wave.
2. If a plan adds a module or changes something that `ARCHITECTURE.md` describes, the sentence goes into its summary under `## For ARCHITECTURE.md`. The integrator adds it when 19-03 is merged as the last plan of the wave.
3. Each document has one owner. The table is in `19-CONTEXT.md`.
4. The 3D picture of the shipped avatar does not change. Plans that touch `src/scene`, `src/realism`, `src/avatar`, `src/core` or `src/lipsync` prove it with the visual lock (10 frames, `identical`).
5. A test that pins a wrong behaviour is changed only when the plan names it.

## For the integrator

- When 20-01 is merged, remove `interrupt-stops-speech` and `hang-up-is-final` from `KNOWN_FAILURES` in `scripts/smoke/run.mjs`; when 20-04 is merged, remove `loads-clean`. The script fails until this is done, by design.
- `container.ts`, `copy.ts`, `style.css` and `vite.config.ts` belong to 20-08. If another plan of this wave needs a line there, that is a mistake in the plan: stop and report it.
- The probe `sub-path-build` needs 20-04 **and** 20-08.

## Traps

- `tests/copy.test.ts` compares a list of slot names and texts. New slots belong to Phases 21 and 22.
- `tests/helpers/ui-fixtures.ts` is used by most UI tests and is not in any list of this phase. If a plan seems to need a change there, look again: the plans were written so that it is not needed.
- Vitest runs with fake timers in many files. `performance.now()` follows them, `AudioContext.currentTime` of a double does not.
- `tests/language.test.ts` also reads test files. Write a Polish letter there only as an escape (`\u0142`).

## Out of scope

- One owner for the voice, the session state and the demo (Phase 21).
- New texts, new places for controls, the demo conversation (Phase 22).
- Every change of the look: skin, breathing, posture, colours. They are variants on the branch `agent/v1.3-visual-options` and the owner chooses (audit D-09).
