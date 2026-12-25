---
phase: 20-signal-path
plan: 10
status: complete
type: execute
requirements: [SIG-17]
commits: 1
plan_head_before: 5000ae7
plan_head_after: fa3edb0
created: "2026-12-25"
human_pending: []
---

# Plan 20-10 summary: renderer details

**Three small mistakes in the renderer are gone. The shipped avatar looks exactly the same.**

## What changed for the user

- With a browser zoom below 100 % a slow page is no longer made slower. Before, the controller went up from a ratio of 0.8 to 1.
- In a file opened in the Studio, a mesh named `Eyebrows` looks like hair and not like a wet eye.
- Closing the app frees the frame buffer of the environment map on the graphics card, not only its texture.

## What changed in the code

- `src/core/adaptive-resolution.ts`, `create`: `min` is `Math.min(1, max)`.
- `src/scene/materials.ts`: the eyeball branch leaves names with "brow" to the branch for hair and brows.
- `src/scene/environment.ts`: `EnvironmentManager` keeps the render target instead of the texture and disposes it.

## Deviations

None.

## Changed tests

None. Three tests are new. Each one failed before the fix:

| New test | Failure before the fix |
|---|---|
| `adaptive-resolution`: "leaves a screen ratio below 1 alone, whether the page is slow or fast" | `20 FPS: expected [ [ 2000, 1 ] ] to deeply equal []` |
| `lighting-materials`: "renders a mesh named "Eyebrows" as hair, not as a wet eyeball" | `expected true to be undefined` (`userData.isEyeMaterial`) |
| `scene-dispose`: "frees the render target of the environment map when it is replaced and at the end" | `expected [ +0, +0 ] to deeply equal [ 1, +0 ]` (calls of `dispose` for each target) |

## Checks

| Check | Result |
|---|---|
| Verify command of the plan | 3 files, 22 tests, green |
| Full gate on `fa3edb0` | green, 78 files, 866 tests |
| Visual lock against `base-a` | `identical`, 10 frames, largest difference 0 |

## Not verified

- The behaviour at 80 % zoom in a real browser. The test covers the controller, not the zoom.

## For ARCHITECTURE.md

Nothing. The document describes none of the three details.
