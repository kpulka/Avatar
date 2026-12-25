---
phase: 22-user-layer-and-demo
plan: 06
status: complete
type: execute
requirements: [USER-08]
commits: 1
plan_head_before: 0702ab0
plan_head_after: e8a8754
created: "2026-12-25"
human_pending: ["listen to the demo once on a real machine and judge the lips"]
---

# Plan 22-06 summary: Offline demo

**"Play demo" makes the avatar speak a recorded clip with one click, without microphone, agent or voice service.**

## What changed for the user

- The dock offers "Play demo" as the main button. Once it was pressed, "Start conversation" is the main one. Without an agent the demo stays the main button; without a clip it is not shown.
- During the demo the chip reads "Demo", and the button reads "Stop demo". "Start conversation" ends the demo, also while its sound is loading.
- A clip that cannot be loaded, or a browser that refuses sound, gives one message, and the demo ends.

## What changed in the code

- New: `src/audio/demo-clip.ts`, `src/features/demo-player.ts`, the event `demo:state`, `prepareDemo/playDemo/stopDemo` in `ConversationController`, `public/demo/demo-hello.wav` and `.json`.
- `scripts/make-demo-clip.mjs` has a second way: from a finished fal.ai result, without key and network.
- `LastTurnBuffer` empties when a demo begins, so two demos do not become one answer.

## Deviations

- Refused sound (`playback.unlocked` rejects) was added on request of the coordinator. Key and text `toast.soundBlocked` are the same as in plan 21-03 on `agent/fix2`; expect both branches to add this line to `copy.ts`.
- New test file `tests/demo-start.test.ts`: demo and conversation through the real dock, controller and `SpeechOutput`.

## Changed tests

`a11y-dom` (3 to 4 buttons) and `states-recovery` (the list of buttons begins with `demo`), as the plan says. New cases in `state-chip` and `compare-controller`; `ui-fixtures` has two more spies.

Red run with the old `src/`: 15 of 99 cases in `states-recovery`, `state-chip`, `a11y-dom` and `compare-controller` failed. The three new test files were written before the code but had no red run.

## Checks (one run for plans 22-01, 22-02 and 22-06)

| Check | Result |
|---|---|
| Full gate | PASS; 94 test files, 1351 tests |
| Clip | committed files have the hashes of the source; the script with `--result` makes the same bytes; an MP3 is refused |
| Probes | 34 of 43 pass; all that the three plans name pass |
| Probes that fail, all left to plans 22-03, 22-04 and 22-05 | `caption-follows-the-voice`, `caption-not-stale`, `no-empty-caption-box`, `esc-keeps-ui`, `presentation-focus`, `idle-explains`, `idle-explains-in-iframe`, `axe-clean`, `studio-clean` |
| `silent-server-fails-fast` | failed once ("Connecting…" after 11 s) while smoke and visual lock were started alongside; passed on the second run and three times alone (8.2 s). Cause not proven, load is likely |
| Smoke | as expected, no known failures |
| Visual lock against `w1` | identical |
| Level bar with the fake microphone of the browser | moves between 0 and 1 |
| Build without the two clip files | no "Play demo", "Start conversation" is the main button; the browser logs one 404 |
| Pictures at 1440x900, 1152x720, 390x844, some at 844x390 and light | a selection looked at: nothing overlaps or covers the face |

## Not verified

- The sound was not listened to. The refusal of sound is tested with a fake output, not in a real browser.
- `sub-path-build` was skipped: it needs a build for a sub-path.

## For the next plans

- The disabled button "Compare A/B" is almost unreadable (dark on dark): the button has no style of the Studio yet (22-05).
- On phones the caption cuts the text of the demo after three lines (22-04).
- After a call the main button is "Play demo" again if the demo was never pressed. This follows the rule of the plan.
