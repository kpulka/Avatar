---
phase: 21-one-owner
plan: 01
status: complete
type: execute
requirements: [OWN-01, OWN-02, OWN-03, OWN-04]
commits: 3
plan_head_before: 2d67077
plan_head_after: a63dafc
created: "2026-12-25"
human_pending: []
---

# Plan 21-01 summary: one owner of playback

**One object, `SpeechOutput`, starts and stops all sound. Whoever speaks last is heard completely.**

## What changed for the user

- An answer that begins during a comparison is heard from its first chunk. Before, the comparison cut it.
- Compare plays each track to the end that is heard. With 300 ms of output latency the last 300 ms were cut before.
- A sample phrase and a comparison unlock the sound in the click.
- The caption flashes only when sound was cut that had not been heard yet. It now also flashes when "End" or another speaker cuts an answer (rule C1: every reason).
- The A2F demo no longer changes the stored choice LIVE / A2F; the data chooses the track.
- Studio: closing the panel of the comparison ends a running comparison.

## What changed in the code

- New `src/features/speech-output.ts#SpeechOutput` and `src/features/studio-samples.ts#StudioSamples` (`services.samples`). Compare, the live answers and the samples play through a claim.
- `src/audio/speech-backend.ts` plays nothing and hands its chunks over. `src/lipsync/animation-router.ts` is gone. `a2f-backend.ts` moved to `src/lipsync/`, so the list of layering exceptions is empty.
- A new layering case: only `speech-output.ts` contains `.playChunk(` or `.hardStop(`.
- `ARCHITECTURE.md` and `docs/4` describe the claim, the heard end and the new path of an interruption.

## Deviations

- Compare keeps its error branch from 20-04 (toast "failed", state `error`), which the prototype had dropped. It now also stops the queued rest of the broken track.
- `tests/container.test.ts` and `tests/copy.test.ts` are inside `allowed_paths` but not in `files_modified`: one new case (a sample plays, `dispose()` stops it before the engine is gone), and the exemption for the Polish phrase, which matched nothing any more, is removed.
- `phrase()` no longer calls `clearManualOverrideMap()`: `FaceController.onAudioChunk` does it at the start of every turn.

## Changed tests

| Test | Reason |
|---|---|
| `compare-controller`, block `CompareController` | on the fixture. The cases that pinned the end by the audio clock, `hardStop` on a live chunk, the mode restored by hand and the reason `user` are replaced as the plan says. "predict offline" was there twice and is one case now |
| `speech-backend` | counts `onAudioChunk` and `onInterruption`; the two sample cases moved to `studio-samples` and `conversation-controller-start` |
| `conversation-controller-start`, block "interrupt" | the controller stops the sound itself; nothing is reported when nothing sounds |
| `call-paths` | deps, and `expectOver` lets 10 ms pass before it counts timers: the wait for the heard end is a timer |
| `compare-ui`, `conversation-dispose`, `states-recovery`, `a2f-backend`, `helpers/ui-fixtures` | deps, import path, `services.samples` |
| `layering`, `layering-rules`, `language` | no exception left; the row for the Polish phrase is gone |
| `animation-router` | removed with its function |

Red first: before the code, the new cases of `layering` ("expected [ 'audio/speech-backend.ts', …(3) ] to deeply equal [ 'features/speech-output.ts' ]") and `telemetry` ("expected 2 to be +0") failed. The test files of the new classes and of Compare could not be loaded, because the classes did not exist, so they give no red output of the old behaviour.

## Checks

| Check | Result |
|---|---|
| Full gate | pass: typecheck, lint, format, 87 files with 1165 tests, build |
| Probes | 17 of 17: the four of the plan and the 13 that passed after wave 1 |
| `scripts/smoke/run.mjs` | as expected; `demo-is-not-a-call` is still the one known failure |
| Visual lock against `w1` | identical, 10 frames |
| Interface lock against `w1` | **the tool reports 1 of 36 states different, in every run, and exits 1.** In `settings-wide-dark` the dialog is not open on side A. It is the first click of the run, and it is missed for either build: with the order swapped the dialog is missing in this build instead of `w1`. `w1` against itself gives the same report. The pictures of the dialog from the second position are byte-identical for both builds. The other 35 states are identical |
| First click on "Sample speech (EN)" with `?studio=1`, normal autoplay rules, Chrome | context `suspended` before, `running` after, sound measured at the output |
| `rg` for `playChunk(`, `hardStop(`, `animation-router`, `audio/a2f-backend` | only `audio-engine.ts` and `speech-output.ts`; nothing |

## Not verified

- The defect "a sample before the first call is silent" does not show in Chrome: with the normal autoplay rules the build of wave 1 is heard too, because Chrome resumes the context when a source starts after a click. Whether Safari and Firefox differ was not tested.
- Compare in a real browser: a production build cannot reach an A2F server. Headphones with a real latency were not tried either.
- A sample during an answer is still cut by the next chunk of that answer (21-02).
