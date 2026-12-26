---
phase: 22-user-layer-and-demo
plan: 03
status: complete
type: execute
requirements: [USER-05, USER-06, USER-11]
commits: 1
plan_head_before: b98831b
plan_head_after: 4ced1b6
created: "2026-12-25"
human_pending: ["read the three sentences of the first screen once and approve the words"]
---

# Plan 22-03 summary: First screen and presentation mode

**The first screen says what the page is and that the visitor meets an AI. Esc never hides the interface.**

## What changed for the user

- Left of the face (on phones above it) stands a title, one sentence and the notice about the AI. During a conversation, the demo and in the Studio only screen readers find it.
- A page without an agent id has its own words: they promise no conversation.
- While the avatar loads, the page is plain, without the empty pedestal; the loader stands where the avatar will be and ends with "Almost ready…". Both buttons wait for the avatar.
- H hides the controls. H or Esc brings them back, and the focus returns to its place. Captions and the error banner stay visible.
- The page has a new title, a description, a main landmark and one heading; the canvas has a name.

## What changed in the code

- New: `src/ui/user/welcome.ts` (`createWelcome`, `AI_NOTICE_ID`), the class `avatar-ready` on `body`, the token `--text-hero`.
- Presentation mode uses `visibility: hidden` instead of `opacity: 0 !important`; the focus goes through `placeFocus`.

## Deviations

- `.loader-overlay` also got `width: max-content`. With `left: 50%` alone it had only half of a phone, and the error text broke into five lines.

## Changed tests

| Test | Reason |
|---|---|
| `container` "Esc with an open dialog…; h works" | second half, as the plan says: Esc only leaves the mode |
| `states-recovery` (dock cases), `demo-start` (not named by the plan) | they click before the avatar exists; they emit `avatar:loaded` first (`avatarLoaded()` in `ui-fixtures`) |

New cases in `welcome`, `container`, `a11y-dom`, `states-recovery`, `responsive-layout`. Red run with the old `src/`: 6 of 60 cases failed; `welcome` and `a11y-dom` did not load without the new file.

## Checks

| Check | Result |
|---|---|
| Quick gate: typecheck, lint, format, build, 14 test files | pass, 291 tests |
| `idle-explains`, `idle-explains-in-iframe`, `esc-keeps-ui`, `presentation-focus`, `axe-clean`, `progress-is-true`, `avatar-missing-is-honest` | pass |
| Pictures at rest, while loading (5 Mbit/s), without avatar, with a blocked microphone, at 1440x900, 1152x720, 390x844, 844x390 and 932x430 | looked at: nothing covers the face; while loading no part of the stage is visible |
| Full gate, smoke, visual lock | run once after plan 22-04, see `22-04-SUMMARY.md` |

## Not verified

- The words of the page without an agent in a real build: no such build exists before plan 22-07. The tests check them.
- A real screen reader.
