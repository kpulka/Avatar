---
phase: 24-first-view
plan: 01
status: complete
type: execute
requirements: [VIEW-01, VIEW-02]
commits: 2
plan_head_before: 5b33fe2
plan_head_after: aa8cf07
created: "2026-12-25"
human_pending: []
---

# Plan 24-01 summary: The page does not freeze when the avatar appears

**The freeze of about 3 s when the avatar appears is now 0.93 to 0.97 s. The limit of 1.5 s held in four of five first loads; in the fifth the browser took 2.1 s to open the sound (see below).**

## Measured

Five first loads each, empty browser profile, alternating between the old build (`w6`) and the new one, computer fully loaded by other work.

| Longest block of the main thread (ms) | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| before | 3153 | 2828 | 2922 | 2872 | 3063 |
| after | 969 | **3073** | 931 | 958 | 960 |
| after, only the block when the avatar appears | 969 | 943 | 931 | 958 | 960 |

- The 3073 ms are at the start, before anything is loaded: the profile shows 2.1 s in the constructor of `AudioEngine` (`new AudioContext()`). The old build has the same call; there it took 0.2 to 1.2 s in the runs. A single browser call cannot be split; only a later creation would help, and `src/audio/` is outside this plan.
- An earlier series, before the renderer got its own task: 1316, 1183, 1151, 1007, 1715 ms. The 1715 ms were the start block; this is why the renderer was split off.
- Programs (counted at `linkProgram`): 15 before, 16 after. After the avatar is shown 10 were linked before, 3 now, and those are the shadow programs. No shader is compiled twice. The extra one is the cornea, which is invisible; `compileAsync` includes it.

## What changed in the code

- `SceneController`: the default avatar and a picked file get their final materials, then `compileAsync`, then the stage. After the wait the load number decides again (R19). A failure of the compiler is a warning. The generated demo head is shown at once, as before.
- `main.ts` builds the renderer in one task and the rest in the next. When the renderer cannot be built, the fallback card comes. `isWebGLAvailable()` is gone. An error elsewhere in the start is not reported as missing WebGL.
- `docs/5` no longer recommends KTX2; `ARCHITECTURE.md` describes the new order.

## Deviations

- `src/core/renderer.ts` did not have to change. `container.ts` exports `AppRenderer`, because `main.ts` may not import from `core`; `createApp` takes the renderer as an optional second argument.
- The split of the start into two tasks is not in the plan. It serves its goal.
- The test for the height of the avatar is in `tests/meta-person-loader.test.ts`, where the code is, not in `tests/avatars.test.ts`.

## Tests

- Red first: 4 tests for compiling, 2 for the start of the page. The gap tests cover behaviour that was already right, so they were proved by planting the faults again: feet on the ground, camera height, camera distance, caption, scene change and resolution. All six are found now; without a fault the same tests pass.
- Changed: the stand-ins for the renderer in `scene-controller-loading.test.ts` and `container.test.ts` know `compileAsync` and `render`. No assertion was changed.

## Checks

- Full gate: pass, 1502 tests in 100 files.
- Probes: 43 of 43, and `sub-path-build` with a build for `/Avatar/`. Smoke test: as expected.
- Visual lock against `w6`: identical.
- Interface lock: the first run showed 345 different pixels in one of 42 states (`studio-tab2-laptop-dark`), a second run of the same builds was identical. Computed styles were identical both times. The cause of the first difference was not examined.

## Not verified

- Other browsers, graphics cards and phones. What fills the remaining 0.95 s when the avatar appears was not examined.
- When the application is closed while shaders compile, three.js keeps polling a renderer that is gone. By reading, this can log one error. The page itself never closes the application.
