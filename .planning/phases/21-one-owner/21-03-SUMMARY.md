---
phase: 21-one-owner
plan: 03
status: complete
type: execute
requirements: [SIG-04, SIG-08, SIG-09]
commits: 4
plan_head_before: 1f5bc01
plan_head_after: 83c1ef7
created: "2026-12-25"
human_pending: []
---

# Plan 21-03 summary: defects found by the code review of phase 21

**Nothing recorded without a connection reaches the server, and an ended comparison, sample or call leaves no work behind (R01 to R07).**

## What changed for the user

- A word begun before the greeting or during a reconnect is not sent.
- A cancelled comparison stops its upload at once; the same for the A2F sample.
- When the browser refuses sound, a sample or a comparison ends with one message.
- The stress sequence ends when the application closes or somebody else speaks in a pause.
- An imported file with keys only in the wrong group is refused.

## What changed in the code

- `VoiceSession`: at `ready` it calls `muteMic(state.muted)`; after `connecting` it looks at the abort signal.
- `CompareController`: looks at `playback.active` after each published state; one `AbortController` per run.
- `StudioSamples`: the stress sequence holds a claim of `SpeechOutput` in its pauses instead of a token, so a claim that was already released is seen too. `SpeechOutput` is unchanged.
- One new text, `toast.soundBlocked`. `ARCHITECTURE.md` describes the behaviour.

## Deviations

- R04: a group is refused when it has keys and none of them belongs to it, also if the other group is fine.
- `speech-output.ts`, `a2f-backend.ts` and `container.ts` did not need a change.
- One extra commit for formatting.

## Changed tests

Only additions and fixture extensions: `FakeWorklet.begin` (call-paths), `onPhase` (voice-session), `predict` receives its arguments (compare, samples). No assertion was changed.

## Checks

- Red before the fixes: 18 new tests failed, 171 passed.
- Full gate: pass, 88 files, 1281 tests.
- Probes 4/4, smoke as expected, visual lock identical to `w1`, UI lock identical (36 states).

## Not verified

- A real browser that refuses sound, a real A2F server, a real microphone and agent.
- The owner `demo` has no caller in this branch: whoever adds one has to handle a rejected `unlocked`.
