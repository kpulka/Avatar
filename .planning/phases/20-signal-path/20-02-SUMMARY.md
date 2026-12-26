---
phase: 20-signal-path
plan: 02
status: complete
type: execute
requirements: [SIG-05, SIG-06, SIG-07]
commits: 1
plan_head_before: 5b0ad71
plan_head_after: 6958016
created: "2026-12-25"
human_pending: []
---

# Plan 20-02 summary: mouth and playback timing

**The lips use the letter times of the server as they are, chunks follow each other without a gap, the mouth closes after the last sound that is heard, and the avatar blinks from the first second.**

## What changed

- `src/audio/alignment-rescale.ts`: text that covers 90 to 110 % of its chunk keeps its times (the same object comes back). Everything else is scaled around 0 with a factor from 0.5 to 2.5, as before. The stretching to the loud parts and `detectSpeechBounds` are gone.
- `src/audio/audio-engine.ts`: the 80 ms prebuffer is only for a queue that has run empty; a queue with more than 5 ms left is continued at its end. `hasPendingAudio(atSec)` takes a time; without one it answers for the clock of the context, as before.
- `src/lipsync/face-controller.ts`: the end of an answer is measured on the heard clock in both modes; blinking runs on the wall clock; the way back to neutral has the same speed at every frame rate.
- `src/lipsync/viseme-overrides.ts`: broken entries in the old storage key are left out. One `null` stopped the face on every page load.
- `docs/3`, `docs/4`: rescale line, `playChunk` sample, prebuffering, clock table.

## Deviations from the plan

None in the code. Three guard tests in addition: scaling happens around 0 and not around the first letter, a last frame with `dt = 0` ends in the neutral pose, and a stored value that is no map gives no overrides.

## Changed tests

- `alignment-rescale`, block "speech-bounds anchoring (17-03 task 3a)", 5 tests removed: they pinned the stretching.
- `energy-fallback`, block "detectSpeechBounds (17-03 task 3a)", 5 tests removed: the function is gone. Its helper `constantPcm` lost a parameter that only this block used.
- `speech-backend` "anchors the alignment on the detected speech …": new name and content, a chunk of 1000 ms with text of 1000 ms keeps its times although the first 300 ms are silent.
- `face-controller-clock`: the body of `beforeEach` is now the function `setup`, because one new test needs three fresh controllers. No expectation changed.

`tests/hot-path-allocations.test.ts` is untouched and green.

## Checks

| Check | Result |
|---|---|
| Tests first | red before the code: 15 of 95 in the 7 changed test files (for example: end of an answer at 0.8 s instead of 1 s, highest blink weight 0, frame-rate difference 0.138) |
| Verify command of the plan | green, 11 files, 131 tests |
| `rg -n "detectSpeechBounds\|SpeechBounds" src tests docs` | nothing |
| Full gate on the code of 20-01 and 20-02 | PASS: typecheck, lint, format, test (928: 919 in the first run, 9 in the second), build. The worker for `tests/lipsync-degradation-chip.test.ts` did not start in time on the fully loaded computer; the gate ran that file again, 9 of 9 green |
| Probes of 20-02 | `no-gap-on-tight-delivery` (arrived 31 ms before the end, gap 0.0 ms) and `no-flicker-inside-an-answer` pass |
| Probes of 20-01 | all 10 pass: `init-message`, `pong-at-once` (21 ms), `unknown-tool-answered`, `server-barge-in`, `agent-hangup` (1 conversation, 0 open microphones), `mute-reset`, `interrupt-button`, `interrupt-then-late-text`, `no-flicker-inside-an-answer`, `mute-stops-the-voice` |
| Visual lock against `base-a` | identical, 10 frames |

## Not verified

- Real loudspeakers with latency (Bluetooth) and a real agent: the end of an answer and the 90 to 110 % limits were tested with doubles only. Times that are wrong by less than 10 % stay wrong, as the plan accepts.

## For ARCHITECTURE.md

- Section 5, "Clocks, one per concern": "Speech, frames and the end of an answer (`src/audio/audio-engine.ts#hasPendingAudio` with the heard time) use the audible audio clock. The 150 ms ease back to neutral and blinking use the wall clock: neither may stand still while the audio context is suspended, as it is before the first click." The part of the ease that one frame applies depends on `dt`, so it is frame-rate independent too.

## For other documents

- `docs/0-roadmap-poc-mvp.md`, risk "Gaps/crackles between audio chunks", names a "start buffer of 2–3 chunks". There is none: 80 ms before the first chunk of a queue.
