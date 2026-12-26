---
phase: 27-easier-to-change
plan: 02
status: complete
type: execute
requirements: [EASY-02, EASY-03]
commits: [c26445f]
plan_head_before: 16167fc
plan_head_after: c26445f
created: 2026-12-25
human_pending: []
---

# Summary 27-02: Settings from one table

## For the visitor and the owner

- The list of backgrounds, in Settings and in the Studio, begins with "Follow the theme". It is chosen until somebody takes a scene, and it gives the choice back to the theme.
- A locked background keeps the scene that is seen when the lock comes. The theme no longer changes it, also after a reload.
- With an agent in the address the field for an own agent shows that agent, is read-only and says "The address of this page chooses the agent." The saved id stays saved.
- Stored settings stay valid. Nothing is written into the keys of v1.0 any more, and they are not removed.

## In the code

- `settings-schema.ts#SETTINGS`: group, default and check of each setting. Types, defaults and lists of keys come from it. A wrong key, group or type does not compile.
- `SettingsStore.setUser`, `setStudio` and `chooseScene` return false for a locked value, and all callers stop. `chooseScene` changes the scene and "chosen by hand" in one step.
- `seenScene` says which scene belongs to the settings. The stage follows the store; `AppServices.scenePresets.apply` is gone, because it went past the lock.
- `legacy-bridge.ts` and the storage functions of `viseme-overrides.ts` are deleted. `AnimationController` hands the overrides to each new face.
- `ConversationService.getAgent` gives the agent and its source (`resolveAgentId`).
- New: `ui/shared/setting-controls.ts` (a locked control, the chosen scene). Volume, animation source and background in the Studio close at once when they are locked.

## Deviations

- An entry of today with a locked background, the light theme and no choice by hand showed the light scene, although "studio-dark" was stored. Reading it now takes the scene that was seen as the chosen one. This is the only entry that is read differently, and the picture is the same as before.
- After unlocking, the background stays "chosen by hand" (it follows from R15). "Follow the theme" undoes it.
- `setStudio` obeys a lock too. Before, it ignored one. The Studio offers no lock for such a setting; only an edited profile can contain one.
- In a framed Studio the agent field of the Session panel is read-only too (26-01 had left it open). `docs/8-embedding.md` says so.
- `onThemeChange` in the dark theme goes back to the stored scene, not always to "studio-dark". The interface cannot store such an entry.

## Changed tests

- Removed with their code: two tests of the bridge, three of `load/save/clearVisemeOverrides`. The broken old overrides are now checked through the migration in `settings-store.test.ts`.
- `agent-id`, `e2e-self-test`: no bridge; they now check that only the present entry is written.
- `container`: `store.chooseScene('cinema')` instead of `scenePresets.apply`.
- `settings-store`, `a11y-dom`, `agent-id`: types only (no type written by hand; casts for a wrong name and for loops over keys).
- Doubles only (`getAgent`): `call-paths`, `caption-answers`, `demo-start`, `states-recovery`, `conversation-controller`, `helpers/ui-fixtures`. `layering-rules`: the entry of the bridge is gone.

First red run: 15 tests failed, for example "expected 'studio-dark' to be 'light'" (a locked scene after a change of the theme).

## Checks

- Full gate: PASS, 1783 tests. Probes: 48 of 48 (`sub-path-build` skipped, no `--pages`). Smoke as expected. Visual lock: identical to w6.
- Old and new code read 20000 random entries and 20000 random sets of v1.0 keys: the same state each time (without locks of the background, see above).
- Real browser, base build against new build. An entry that the base build wrote through its own interface, one with v1.0 keys only, and the first one with contradicting old keys: every shown value and the jaw of the changed viseme are equal, also after a reload; the old keys are untouched. The one shown difference is "Follow the theme".
- Real browser: background locked, reload, other theme: the light scene stays. Public build with an agent in the address: field read-only, saved id kept.

## Not verified

- A stored microphone in a real browser (only in the unit tests). Safari and Firefox.
- `ui-lock` was not run: the lists of backgrounds differ on purpose.
