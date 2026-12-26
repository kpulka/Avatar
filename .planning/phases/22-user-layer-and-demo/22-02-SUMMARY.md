---
phase: 22-user-layer-and-demo
plan: 02
status: complete
type: execute
requirements: [USER-02, USER-03, USER-04]
commits: 1
plan_head_before: 5a06d42
plan_head_after: 88abaef
created: "2026-12-25"
human_pending: ["look at the level bar with a real microphone"]
---

# Plan 22-02 summary: State, dock and errors

**A chip above the buttons says whose turn it is. The dock shows only buttons that do something now. Every error appears once, with the next step.**

## What changed for the user

- The chip reads "Allow the microphone to start", "Connecting…", "Your turn", "Thinking…", "Speaking", "Microphone off", "Reconnecting…" and, for 3 s, "Conversation ended". In "Your turn" a bar follows the microphone.
- At rest there is one button. In a call there are End, Mute and Skip; Skip keeps its place and is grey while the avatar is silent. All buttons keep their text on small screens. The red button no longer blinks.
- A double click on "Start conversation" no longer ends the call it has started.
- The banner says "The conversation stopped" and offers "Start again" when a running call broke off.
- On phones, also in landscape, chip, captions, messages and dock have their own places.

## What changed in the code

- New: `src/ui/user/state-chip.ts`, `src/audio/mic-level.ts`, `src/ui/shared/focus.ts#placeFocus`, the event `mic:level`, `ConversationService.hasAgent()`.
- `start()` without an agent id reports `rejected` and opens nothing, also for an embedding page.

## Deviations

- 21-02 had already removed `voice:muted`, `toggle()` and the toasts of the conversation file, and had named most states. Only the rest was left to do.
- The meter gets a fixed rate of 16 kHz: `openMic` has no parameter for the rate, the microphone always records at this one.
- `docs/2` and `docs/4` call the button "Skip" now (not in `allowed_paths`; words only).
- `status-pill` has the title of the brand, because its old title "Status" belongs to the chip.

## Changed tests

| Test | Reason |
|---|---|
| all that the plan names, except `conversation-controller-start` (removed by 21-02) and `responsive-layout` (its trigger was right already) | see the plan |
| `states-recovery` "status pill: … reads …" (8 cases of 21-02) | the word in the corner; moved to `state-chip`, with more rows |
| `states-recovery` "start/stop/mute/skip produce no toasts" | already right after 21-02, unchanged |
| `conversation-controller`, `call-paths` | the new dependency `hasAgent`; new cases for it and for `mic:level` |

Red run with the old `src/`: 22 of 65 cases in `states-recovery`, `conversation-controller`, `a11y-dom` and `copy` failed. `state-chip`, `mic-level` and `focus` test new files and have no red run.

## Checks

| Check | Result |
|---|---|
| Quick gate: typecheck, lint, format, build, 21 test files | pass, 371 tests |
| Pictures of 8 states at 1440x900, 1152x720 and 390x844, some light and at 844x390 | looked at: no overlap, nothing over the face |
| `rg` for the old names in `src` | nothing |
| Probes, smoke, visual lock | run once after plan 22-06, see `22-06-SUMMARY.md` |

## Not verified

- The level bar with a real voice. Screen readers: only roles and texts are tested.
- The caption box is still empty at rest: plan 22-04.
