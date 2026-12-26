---
phase: 22-user-layer-and-demo
plan: 05
status: complete
type: execute
requirements: [USER-09, USER-10]
commits: 1
plan_head_before: 46a2ebd
plan_head_after: 175335c
created: "2026-12-25"
human_pending: ["read the text of the own-agent field in a build without an agent (22-07)"]
---

# Plan 22-05 summary: Studio polish and own agent in Settings

**The Studio has drawn icons, readable names and one left drawer at a time, and the accessibility check finds nothing in it. A build without an agent accepts the visitor's own one in Settings.**

## What changed for the user

- Drawn icons replace the emoji in tabs, drawer titles and button texts.
- Opening a left drawer closes the other one; the two buttons stand beside the open drawer. The X returns the focus to its button.
- Buttons without a colour of their own look like Studio buttons; "Reset ALL viseme keys" is red. Sections have space between them.
- Locks have names instead of setting keys. "A2F demo (frames)" stands only in the tab A2F. The viseme list uses the free height and keeps the chosen viseme in view.
- A Studio sample no longer writes a calibration line into the captions as if the visitor had said it.
- Without a built-in agent, Settings has a field for the agent ID; an empty field removes it.

## What changed in the code

- `PanelDefinition.icon` is an icon name (`''` in the user layer); seven new shapes in `src/ui/shared/icons.ts`.
- The drawers are named `section` elements; drawer and dialog titles are `h2`.
- Slots removed: `animation.demoA2f`, `animation.calibrationLabelPrefix`, `session.lockLabel`, `studio.leftOpenAria`, `toast.agentChanged`.

## Deviations

- The chosen viseme is brought into view also after its sliders are built, not only at the end of `renderChips()`: on the first choice the list is still tall there and cannot scroll.
- Not in the plan: in the Inspector toolbar "Reset all" keeps one line (`.drawer-toolbar .btn-tiny`, `min-width: 0` on the search field).
- "PoC Stress" still writes "PoC stress test" as a line of the visitor; the plan names only the test phrases.
- The disabled "Compare A/B" got its colours from the new `.btn` rule; the disabled opacity is unchanged.

## Changed tests

| Test | Reason |
|---|---|
| `a11y-dom` helper, `panel-registry` helper | `'P'` and `'🧩'` are no icon names |
| `shared-ui`, `ui-a11y-static` | the dialog title is `h2` |
| `ui-contrast` | one more pair, `--danger-text` on `ctrl-on-glass` |
| `copy` | removed slots also left `PHASE15_SLOTS` |
| `studio-samples` "phrase: ..." (not named by the plan) | it pinned the calibration line that the plan removes |

New cases in `copy`, `a11y-dom`, `ui-discoverability`. Red before the code: 8 cases in 5 files.

## Checks

| Check | Result |
|---|---|
| Full gate | PASS, 97 files, 1460 tests |
| Probes | 43/43, `studio-clean` among them; `sub-path-build` skipped (no such build given) |
| Smoke | as expected |
| Visual lock against `w1` | identical |
| Built app, sample speech (EN) at rest | captions show only the line "Avatar" |
| Built app with the agent ID cut out of the bundle | entering an ID shows "Start conversation", removing it hides the button |
| Screenshots of the tabs, both left drawers and Settings, 1440x900 and 1152x720, dark and light | looked at |

## Not verified

- Sample speech during a real call; a real screen reader; a real 22-07 build.
