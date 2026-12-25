---
phase: 20-signal-path
plan: 06
status: complete
type: execute
requirements: [SIG-11]
commits: 2
plan_head_before: abbda3c
plan_head_after: 11fe3c9
created: "2026-12-25"
human_pending: []
---

# Plan 20-06 summary: shell fixes

**A panel that fails takes only itself down, the X really leaves the Studio, a locked page stays in the user layer, and the settings dialog shows the values of this moment. No pixel of the interface moved.**

## What changed for the user

- When a panel cannot start, the other panels stay and an error box with a retry stands in its place. A retry puts the panel back between its neighbours.
- The X of the Studio leaves the Studio. After a reload the page starts in the user layer, and one press of Ctrl+Shift+D opens the Studio again.
- A locked `uiMode` keeps visitors in the user layer. Only `?studio=1` opens the Studio; leaving it always works.
- The settings dialog shows the volume, theme, scene and locks of this moment. The page no longer reads the list of microphones when it loads.

## What changed in the code

- `src/ui/studio/panel-registry.ts#PanelRegistry`: one slot (`div`, `display: contents`) per mounted panel. A slot that stands in the wanted container is used again, any other one is replaced. `destroyAll()` goes over the slots, so an error box goes too.
- `src/ui/studio/studio-shell.ts`: the X calls `uiMode.set('user')` and then `close()`. `toggleLeft` had no caller and is gone, and with it the map that only it read.
- `src/app/ui-mode.ts#createUiMode`: the new meaning of the lock, also in the comment at the top.
- `src/ui/user/user-settings.ts`: controls and form are built in `buildForm(devices)` when the gear is clicked. Order, labels, texts and id prefixes are the same.

## Interface lock: every difference explained

The interface lock reports "identical (36 states)" in pixels and exits 1 for computed styles only, for two reasons:

- "element only in A / B": the slot `div` shifts the element paths of every panel. The own comparison below looks through the slots.
- `background-position: 0% 0% => 0px 0px` on buttons (114 elements): not from this plan. The base build in `work/Avatar` is older than the Vite 8 build of this branch, which writes `background: transparent` as `background: 0 0`.

One earlier run showed 349 different pixels in one state; the next run of the same builds did not.

## Deviations

None in the behaviour. The helper `fakeContext` has four callers, not five.

## Changed tests

| Test | Reason |
|---|---|
| `tests/panel-registry.test.ts`, helper `fakeContext` and its callers | named by the plan: a slot needs a real container. No assertion changed |
| `tests/a11y-dom.test.ts`, helper `mountShell` | returns the fixture as well |
| `tests/ui-discoverability.test.ts`, helper `openSettings` | the click on the gear is a helper of its own; no assertion changed |

New: 3 cases for the registry, 1 for the X, 2 for the lock, 1 for the dialog. Before the change 6 of them failed (the seventh guards the trap with the emptied tab body), for example `expected [ 'third' ] to deeply equal [ 'first', 'third' ]` and `expected 'studio' to be 'user'`.

## Checks

| Check | Result |
|---|---|
| Verify command, with typecheck, lint, format and build | green |
| Interface lock against the build before this wave | pixels identical in 36 states; style lines as explained above |
| Own comparison, 54 states | against the build of 20-05: styles, places, attributes and texts of 14,418 elements equal; 8 pixels differ by 1 colour level at the X of the drawer in 4 states (in an earlier run in 3 other states, so it is rendering noise) |
| Chrome on the production build: X, reload, shortcut, lock, `?studio=1`, dialog, failing dock with retry | 13 of 13 as expected |

The full gate and the visual lock ran on the last commit of this group and are in `20-04-SUMMARY.md`.

## Not verified

- `npm run smoke` (the script arrives with plan 19-02 and is not in this worktree).

## For ARCHITECTURE.md

Every panel stands in its own slot (`display: contents`); a panel that throws while mounting shows an error box with a retry in its slot. A locked `uiMode` keeps visitors in the user layer; only `?studio=1` opens the Studio. (`src/ui/studio/panel-registry.ts#PanelRegistry`, `src/app/ui-mode.ts#createUiMode`)
