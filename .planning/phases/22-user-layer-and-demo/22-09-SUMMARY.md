---
phase: 22-user-layer-and-demo
plan: 09
status: complete
type: execute
requirements: []
commits: 1
plan_head_before: 59e35a9
plan_head_after: 5a359d8
created: "2026-12-25"
human_pending: []
---

# Plan 22-09 summary: Captions know where an answer ends

**Each answer has its own caption, at its own time and with its own text.**

## What changed for the user

- Two answers in a row are shown one after the other (R04), also after a reconnect while the old sound is still heard (R05).
- The late text of an answer never stands under the next one (R03).
- The question goes when the answer is heard, also when the words come late or never; without words there is no box (R08).
- A screen reader hears "It costs 3.50 euros." as one sentence (R09).
- `avatar:say` and the samples: stage directions are not shown, not announced and not formed by the mouth; digits stay (R10).

## What changed in the code

- New type `src/app/app-types.ts#Answer` (`text`, `isOver`): one object per answer. The same object means the same answer.
- `VoiceSession` creates it with the first chunk, closes it at the end marker, a question, an interruption, a reconnect or after the 300 ms without a marker, and gives each text to the oldest answer that has none. It replaces the field `replyOpen`.
- It goes through `Playback.play(…, answer?)` into `audio:chunk`. A chunk without an answer is a whole answer: demo and samples need no change.
- `CaptionTimeline` keeps a queue of answers. The guesses from the turn, the sound and `transcript:agent` are gone.
- `caption:line` has `isOpen` (more text can follow) and can have an empty text (heard, words unknown).

## Deviations and decisions

- `conversation-controller.ts` and `container.ts` did not have to change.
- The service gives the texts no number that reaches `VoiceSession`, so they are matched by order. If the text of an answer never comes and no question or reconnect follows, the next text counts as the missing one: an answer without letters then has no caption, or a textless one that is still heard shows the text of the next. A question starts the order afresh, so a text of the old answer that comes after the question can still reach the next answer when that has no letters. Answers with letters are never affected.
- A second text inside one open answer is ignored, as before.
- A caption now goes 3 s after the last sound, not after the last letter, so that a slow voice does not lose it.

## Changed tests

- New: `tests/caption-answers.test.ts`, 11 cases through `ConversationController`, `VoiceSession`, the samples and the panel. On the old code 9 failed, at least one for each row of the table.
- `tests/caption-timeline.test.ts`: the chunks name their answer and the text comes with it, not with `transcript:agent`. "a blank stands between them" pinned the joined answers (R05) and became the queue; "Skip, a late text" pinned that nothing says an answer without words is heard (R08). The two cases about a waiting text went, because `VoiceSession` keeps it now; "the same with `voice:session` before and after" became one case.

## Checks

| Check | Result |
|---|---|
| Full gate | PASS; 98 test files, 1463 tests |
| Probes | groups session, protocol, playback, captions: 29 of 29; play-demo passes |
| Smoke | as expected |
| Visual lock against `w1` | identical |

## Not verified

- The real voice agent and a real screen reader. R03 to R10 ran in unit tests with the real classes, not in a browser.
