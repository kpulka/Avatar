---
phase: 22-user-layer-and-demo
plan: 04
status: complete
type: execute
requirements: [USER-07]
commits: 1
plan_head_before: 2fe0b13
plan_head_after: 4d92214
created: "2026-12-25"
human_pending: ["watch one long answer of the real agent with Bluetooth headphones: the bright word is the one you hear"]
---

# Plan 22-04 summary: Captions that follow the voice

**The words that are being spoken are always visible, also at the end of a long answer and on a phone.**

## What changed for the user

- The caption is a window of three lines. Heard words are bright, the coming ones are dimmed, and the window moves with the voice.
- The box shows either the question ("You") or the answer ("Avatar"), and does not exist without text. A new question removes the old answer at once; an answer goes 3 s after its last word.
- After "Skip" or an interruption only the words that were heard stay. A hang-up or a lost connection cuts nothing.
- Screen readers get each sentence once, when it has been heard.

## What changed in the code

- New: `src/features/caption-timeline.ts#CaptionTimeline` and the event `caption:line`; `captions.ts` only shows what it is told.
- The line clamp and the fading mask are gone from `src/style.css`. New tokens: `--text-caption`, `--text-pending`.
- `docs/3`, `docs/4` and `ARCHITECTURE.md` describe the present behaviour.

## Deviations and decisions

- After `voice:error` the rest of the answer that was visible then stays hidden, although its sound can still be heard. On a phone on its side the banner has the same place. The next answer is shown again.
- A text that waits for its first chunk is forgotten at an interruption, a question or a new call, but not when an older caption goes after its 3 s: it belongs to the next answer.

## Changed tests

The four that the plan names (`a11y-dom`, `ui-a11y-static`, `states-recovery` "captions flash on interruption", `copy`: slot removed). `ui-contrast` has one more colour pair.

New: `caption-timeline`, `captions`. With the old panel all but one of the `captions` cases failed, and the changed flash case too. `caption-timeline` tests a new file and has no red run.

## Checks (one run for plans 22-03 and 22-04)

| Check | Result |
|---|---|
| Full gate | PASS; 97 test files, 1428 tests |
| Probes | 42 of 43 pass, all that the two plans name included; `studio-clean` fails (plan 22-05), `sub-path-build` was skipped (needs a build for a sub-path) |
| Smoke | as expected, no known failures |
| Visual lock against `w1` | identical, 10 frames |
| Pictures of the first screen, loading, missing avatar, error, demo, long answer, question, cut, presentation mode, at 1440x900, 1152x720, 390x844, 844x390, dark and light | nothing overlaps, leaves the screen or covers the face (measured in all); a selection looked at |

## Not verified

- Answers without letters and the reconnect in the middle of an answer: only in unit tests.
- A real voice agent, a real screen reader, Bluetooth headphones.

## For the next plans

- `studio-clean` now also reports `heading-order`: the page has an `h1`, the drawers of the Studio still have `h3`. Plan 22-05 makes them `h2`.
