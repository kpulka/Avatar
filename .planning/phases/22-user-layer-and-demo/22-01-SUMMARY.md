---
phase: 22-user-layer-and-demo
plan: 01
status: complete
type: execute
requirements: [USER-01]
commits: 1
plan_head_before: c6f5385
plan_head_after: f57e660
created: "2026-12-25"
human_pending: ["confirm that the comparison belongs to the Studio (audit D-05)"]
---

# Plan 22-01 summary: Compare and engine switch in the Studio

**The visitor no longer sees a developer panel that cannot work. A developer finds it as the fifth tab, "Compare", in the Studio.**

## What changed for the user

- The box "LIVE / A2F, Compare A/B" is gone from the first screen. In the Studio it works as before.
- When the Audio2Face server does not answer, the message names its address; the technical reason is in the console.
- Leaving the Studio, or its tab, ends a running comparison.

## What changed in the code

- `src/ui/user/algorithm-switcher.ts` is now `src/ui/studio/panels/compare-panel.ts#createComparePanel`.
- `UiModeService.onChange` reports every change of the mode, also with the lock on `uiMode`.
- A check of the server that ends after a newer comparison is ignored.
- All rules for `.user-algo` are gone from `src/style.css`; `ARCHITECTURE.md` names the new file.

## Deviations

- `container.ts` opens and closes the Studio shell through `onChange` instead of the settings store. Before, the shell did not hear a change while `uiMode` was locked.
- `.algo-segment` got `align-self: flex-start`: in the column of the drawer it would become as wide as the drawer.

## Changed tests

| Test | Reason |
|---|---|
| `container` "registers 6 panels" | seven panels, five tabs |
| `compare-ui`, `a11y-dom`, `ui-a11y-static`, `ui-typography-targets` | import, factory name, selector |
| `helpers/ui-fixtures`, `ui-discoverability` | the stand-in for `uiMode` has `onChange` |

New cases in `container`, `compare-controller`, `compare-ui`, `ui-mode`. Red before the code: both `onChange` cases and the toast case; `container` did not load without the old file. The cases of `compare-ui` have no red run, because the new file did not exist.

## Checks

| Check | Result |
|---|---|
| Quick gate: typecheck, lint, format, 15 test files | pass, 297 tests |
| The tab in Chrome at 1440x900 and 1152x720 | everything on the left, nothing cut off |
| Probes, smoke, visual lock | run once after plan 22-06, see `22-06-SUMMARY.md` |

## Not verified

- A comparison with a real Audio2Face server.
