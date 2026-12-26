---
phase: 27-easier-to-change
plan: 01
status: complete
type: execute
requirements: [EASY-01]
commits: [c8ac63e, dd41177, 3038d35, a1be536, 0351eec, 0e9bb87, 83b52bf]
plan_head_before: 5b33fe2
plan_head_after: 83b52bf
created: "2026-12-25"
human_pending: []
---

# Plan 27-01: The face in three readable parts

## For the user
- Nothing changes. The face moves exactly as before.

## In the code
- `src/lipsync/viseme-track.ts` (letters), `frames-track.ts` (Audio2Face values) and `pose-preview.ts` (poses held in the Studio) give values and do not know the driver. `FaceController` keeps the state machine, the mix with the emotion and every write. It went from 858 to 555 lines.
- Deleted: the track registry with `FaceTrackSource` and `FaceTrackContext`; `setVisemeOverride`, `clearVisemeOverride`, `clearAllVisemeOverrides`, `getTargetEmotion`; `load/save/resetCalibrationProfile`.
- `src/realism/emotion-layer.ts#EMOTIONS` is the one list for the type, the profiles and the agent tool.
- `ARCHITECTURE.md`: new recipe "A lip-sync engine", corrected recipe "An animation source". Read against the code, not tried with a real engine.

## Deviations
- `face-controller.ts` is above the target of 500 lines. The rest is state machine, mixing and driver writes; the plan says not to force it.
- 7 of the 11 dead methods are in forbidden files and stay: `AudioEngine.setVolume`; `getA2fStats` and `recordJitterEvent` in `src/prod/telemetry.ts`; `getDomElement` and `getGlContext` in `src/core/renderer.ts`; `setControlsEnabled` in `src/core/camera.ts`; `getSampleRate` in `src/features/last-turn-buffer.ts`.
- `saveVisemeOverrides`, `clearVisemeOverrides` and `isEditableViseme` are called only by tests, but the report does not name them. They stay for 27-02, which removes that storage.
- The comment in `src/app/store/legacy-bridge.ts` still names `loadCalibrationProfile` (forbidden file; 27-02 deletes it).
- Kept on purpose: a chunk without letters forgets the test poses also in the middle of speech, a chunk with letters does not.

## Changed tests
- `tests/face-relax-eyes.test.ts` is new. It passes on the old code; removing the eyelid guard or the gaze guard makes one test fail each.
- `tests/animation-sources.test.ts`: the four tests of the registry are gone with it.
- `tests/calibration.test.ts`: the four tests of the deleted storage functions are gone; one test of the default values replaces them.
- `tests/client-tools.test.ts`: one new test for the list of emotions (red before the change).
- `tests/anim-config.test.ts`: the three new files are added to the check for a bare 0.85.

## Checks
- Old and new `FaceController` side by side, 150 random sequences of 1500 frames (letters, frames, energies, interruptions, sliders, previews, engines): every driver write and state equal. Run after each of the three moves; the script is not in the repo.
- Full gate: PASS (1487 tests in 100 files).
- Probes: 43/43 pass, `sub-path-build` skipped (needs a `--pages` build). Smoke: as expected. Visual lock against `w6`: identical.

## Not verified
- No real agent and no real Audio2Face server. The UI lock was not run (no change in `src/ui/`, `src/style.css`, `src/app/`).
