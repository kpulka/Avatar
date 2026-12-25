---
phase: 20-signal-path
plan: 11
status: complete
type: execute
requirements: [SIG-01, SIG-05]
commits: 4
plan_head_before: c75ea71
plan_head_after: 8335bdd
created: "2026-12-25"
human_pending:
  - "Mute and unmute with a real microphone and a live agent."
---

# Plan 20-11 summary: defects found by the code review of wave 1

**Nothing said while muted leaves the computer, no replaced socket or cancelled retry stays alive, a foreign file no longer resets the settings, and "Try again" survives a broken avatar file.**

## What changed

- Mute (R01): `MicCapture.setMuted` sends `{ muted, generation }` to the worklet; the worklet records nothing while muted and resets the resampler (`MicResampler.reset`, new); chunks of another generation are dropped. A new worklet gets the state as `processorOptions`. `'stop'` now ends the worklet.
- Socket (R02, R03, R10): `connect()` closes a socket that is still there; the retry timer is set before `reconnecting` is reported; a handler exception is logged with `console.error`, apart from parse errors.
- Settings (R04): a file whose groups have keys, none of them known, is refused.
- Avatar (R05, R07, R11): `dispose()` clears the stage; old loads report no progress; after a failed file or demo load the error with "Try again" comes back while the avatar is missing.
- Smoke check (R06, R14): `stays-clean` at the end of each visit (console, failed requests, 404); a sound must play before "Interrupt".

## Deviations

- R07: the panel decides by the class `avatar-missing` (the default load has failed), not only by "no avatar on the stage". Otherwise a file that fails while the default avatar is still loading would show a false error.
- R01: the backend passes a mute on again after `micCapture.start`, for a mute set while the sound was being unlocked.

## Changed tests

- `mic-worklet.test.ts`, `mic-capture-device.test.ts`: the new messages of the worklet port.
- `speech-backend.test.ts`, `call-paths.test.ts`: the `MicCapture` doubles have `setMuted`.
- `container.test.ts`: the `AppScene` double has `clearAvatar`.

## Checks

- Red before the fix: 35 failing tests in 7 files.
- Full gate: PASS (typecheck, lint, format, 1143 tests in 86 files, build).
- Smoke: as expected, only `demo-is-not-a-call` known (21-02).
- R06: a build whose Studio page makes a late request for a missing file. Old check: "as expected". New: `stays-clean` FAILED, 404 for `/missing.json`.
- R14: a build that never plays the first sound. Old check: `interrupt-stops-speech` ok. New: FAILED, "no sound was playing before the click".
- Probes: 4/5 pass. `reconnect-visible` fails on this build and on `w1` with the same status text; plan 21-02 lists it.
- Visual lock against `w1`: identical.
- UI lock against `w1`: 35 of 36 states the same, in two runs. `settings-wide-dark` differed both times because the settings dialog was missing in the `w1` picture. A third run with the builds swapped shows the dialog missing in this build and present in `w1`: the tool fails to open it in the build it shoots first. That third run also had small differences in `studio-tab2-laptop-dark` and `studio-tab2-wide-light` (about 350 pixels each), which the two runs before did not have.

## Not verified

Real microphone, live agent, GPU memory after `dispose()`.
