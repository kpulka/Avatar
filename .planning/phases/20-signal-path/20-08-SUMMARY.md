---
phase: 20-signal-path
plan: 08
status: complete
type: execute
requirements: [SIG-14, SIG-15, SIG-16]
commits: 3
plan_head_before: dd6f0e0
plan_head_after: c43cf1b
created: "2026-12-25"
human_pending: []
---

# Plan 20-08 summary: avatar rig and honest loader

**The page shows the real avatar at every address, the loading percentage is true, and a missing avatar is said openly.**

## What changed for the user

- Under a sub-path such as `/Avatar/` on GitHub Pages the avatar and the demo voice are found.
- The percentage is measured against the size of the file. It ends at 100 and no longer at 272.
- When the avatar cannot be loaded, the page says "The 3D avatar could not be loaded." with the button "Try again", and the dock is gone until an avatar is there. Nobody talks to a head without a face any more.
- A file or the demo head chosen in the Studio stays, also when the default avatar arrives later. A broken file does not keep the default avatar away.
- A model with other known spellings (`jaw_open`), or with its shapes spread over several meshes, moves completely.
- An embedding page gets `avatar:ready` when the first avatar is on the stage, and `avatar:error` when it is missing. Before, "ready" was sent before the first byte had arrived.
- A stored light theme starts with the light scene. A scene chosen by hand stays.

## What changed in the code

- New `src/avatar/avatars.ts`: address, name and size of the shipped avatar, and `findAvatarParts`, which looks for eyes and torso once after loading instead of in every frame.
- `src/avatar/meta-person-loader.ts` reports loaded bytes. The Draco decoder and `dispose()` are gone.
- `src/avatar/face-driver.ts` lists every shape once by its standard name. `src/avatar/shape-normalizer.ts` remembers its results: the 51 names of a frame take 0.9 µs instead of 30 µs.
- `src/features/scene-controller.ts` numbers the loads in the order in which they start. An older load never replaces a newer one, and what is thrown away is released. New: `dispose()`.
- `src/app/container.ts`: one function starts the first load and every further try. It sets the class `avatar-missing`, tells the embedding page and applies the stored theme.
- `vite.config.ts`: `base` comes from `BASE_PATH`. The chunk sizes in the comments are those of today.

## Order of loads

A test plays all 330 orders of "default avatar" (arrives; fails; fails and is tried again), "file" (arrives; fails) and "demo head". In each of them the stage shows the load that was started last among those that arrived, and all others are released. Closing the application has its own test: a load that ends later changes nothing and reports nothing.

## Deviations

1. Rule 4 of `docs/1-architecture-and-3d-models.md` recommended KTX2 and meshopt. That contradicted the new sentence, so the rule changed too.
2. The throwing double of `createTestAvatar` is gone, as planned. In its place the test of the loading order uses a head of one box: the real demo head takes about 45 ms, which is 15 s for 330 orders.
3. The loader has no special case for progress of a picked file any more. No caller passes a callback for one, so nothing changes.

## Changed tests

| Test | Reason |
|---|---|
| `scene-controller-loading` "emits progress and an error when both the model and fallback fail", now "a missing avatar file is reported and not replaced" | Named by the plan: it pinned the silent demo head. The byte order mark is gone |
| `container` "double avatar load failure: loader shows an error with retry (demo), no dead end (15-05, S1)", now "missing avatar: the loader says so, the dock is gone and "Try again" loads the real avatar, no dead end (15-05, S1)" | Named by the plan: same reason |
| Doubles in `container.test.ts` | The double of `EmbedBridge` knows `notifyError`, the double of the loader has no `dispose` any more |

New tests and how they failed before the fix:

| New test | Failure before the fix |
|---|---|
| `avatars`: address for `/Avatar/` | `expected '/models/avatar.glb' to be '/Avatar/models/avatar.glb'` |
| `avatars`: no address begins at the root of the server | the two addresses in `animation-controller.ts` and `scene-controller.ts` |
| `meta-person-loader`: reports bytes | `expected [ 2.6666666666666665, null ] to deeply equal [ 4000000, 8000000 ]` |
| `meta-person-loader`: other spellings; shape of a smaller mesh | list held `jaw_open`; `jawOpen` was missing |
| `face-driver`: every shape once by its standard name | list held `jaw_open` and `jawOpen`, `tongueOut` was missing |
| `scene-controller-loading`: demo head, then late default avatar | stage showed `default`, `demo` was released |
| `scene-controller-loading`: closed application | `controller.dispose is not a function` |
| `scene-controller-loading`: every order | first wrong order: start default, default arrives, start file, start demo, file arrives |
| `container`: stored light theme | `expected 'studio-dark' to be 'light'` |
| `container`: "ready" for the embedding page | was sent before the avatar was there |
| `container`: avatar after `dispose()` | the avatar was put on the stage |

Cross-check: 17 rules of this plan were broken one at a time, and a test failed each time.

## Checks

| Check | Result |
|---|---|
| Verify command of the plan | all its test files are part of the full gate run, green |
| Full gate on `c43cf1b`, with the step `pages` | green, 80 files, 888 tests; both builds succeed |
| Visual lock against `base-a`| `identical`, 10 frames, largest difference 0 |
| Probe `progress-is-true` | pass (20 percentages seen, max 100, rising) |
| Probe `avatar-missing-is-honest` | pass (error shown, Start not available) |
| Probe `sub-path-build` | fails as the plan expects without plan 20-04: "missing files: none", but the comparison panel asks `127.0.0.1:8000` and the content policy blocks it. The 404 in its log is `/favicon.ico` |
| Probe `embed-conversation-works` | pass |
| Probe `embed-without-avatar-starts-nothing` | fails: no "ready" is sent, but `avatar:connect` still opens the microphone and one conversation. The plan leaves this to plan 21-02 |
| UI lock against the build of the integrator | pixels identical in 36 states. One computed style differs: `background-position` `0% 0%` to `0px 0px` on 114 elements. The build of the integrator is from `31a301e`, before the Vite upgrade, whose minifier writes `background: transparent` as `background: 0 0`. Not caused by this plan |
| `rg -n "gstatic\|DRACO\|avatarRetry\|retryLabel" src docs/1-architecture-and-3d-models.md` | nothing found |

## Not verified

- GitHub Pages itself. The sub-path was tested with a local server.
- Real model files with other spellings. The tests build such models themselves.

## For the next plans

- With a stored light theme the scene select in the settings dialog says "Studio Dark" while the light scene is on the stage, because the dialog takes its values when the page is built. Plan 20-06 builds the dialog with the current values, which also solves this.
- Nobody sends `avatar:progress` with `null` any more. The type in `src/app/app-types.ts` and the branch in `container.ts` can lose it together.
- `docs/5-shaders-and-realism.md` still recommends KTX2 textures and points to `docs/1` for the loader (lines 103 and 116).

## For ARCHITECTURE.md

"`src/avatar/avatars.ts` describes the shipped avatar (address, size) and finds its moving parts once after loading. A load that was started earlier never replaces a later one. When the file cannot be loaded, the page says so and hides the dock."

Statements that are no longer true:

- `src/avatar/` has 5 files, not 4.
- `start()`: there is no procedural avatar as a fallback, and the embedding page is told after the first `avatar:loaded`, not at the end of `start()`. `start()` also applies the scene of the stored theme.
- Table of `dispose()`: the GLB loader is no longer released. `sceneController.dispose()` is new, before the environment.
- Line numbers of `scene-controller.ts` and `container.ts` in the event table.
