---
phase: 23-no-dead-ends
plan: 03
status: complete
type: execute
requirements: [CALL-05]
commits: [c35a5e6]
plan_head_before: a600247
plan_head_after: c35a5e6
created: "2026-12-25"
human_pending:
  - "Questions 7 and 8 for the first recording of the real agent (docs/2)"
---

# Plan 23-03: Texts and emotions of cut answers

## The rows of the review
- R03, confirmed: a cut, skipped or passed answer keeps its place in the order of the texts until its text has come, a correction has replaced it, or the connection is left. A late text in such a place is no sign of the answer that is due, so a late completion no longer ends the wait.
- R04, confirmed: after a text went to such a place, a text that comes after the first sound of its answer is not trusted and not shown. The order counts again after a text that came before its sound, or after a question that finds every answer with its text.
- R06, confirmed: every interruption by the server sends the new event `answer:unheard`, also when no sound was cut. It drops the choice that waits.
- R07, confirmed: an answer that was only text sends the same event at its end.
- R08, confirmed: the end of the call drops only the choice that waits. A choice that was heard holds for the queued answers; the next call begins without it.
- R09, confirmed: both timers of `watchSound` look at `isRunning` again.
- R10, confirmed: without an avatar `avatar:say` is refused like `avatar:connect`, with the same warning in the console.

## Decisions and deviations
- Ids are not used: docs/2 does not say that the id of a text is reliable. The backend did not change.
- R03 with the texts after the sound and R04 look the same to the client. Both now give a missing caption, not a wrong one.
- The price: if the text of a cut answer never comes and no correction comes, an agent without letters that sends its texts after the sound has no captions until the call ends or reconnects. This is question 7 in docs/2.
- An answer that was interrupted before any sound and any text leaves no place, because the client does not know that it existed. Its late text could still go to the next answer (also question 7).
- An end marker without text and without sound keeps the choice: it may only end a tool call (question 8).
- R10: an embedding page gets no message by `postMessage` for "no avatar yet"; `avatar:connect` never had one. It waits for `avatar:ready`.

## Changed tests
- No assertion was changed or removed. `voice-session`, `elevenlabs-backend` and `session-replay`: their doubles got the new hook `onUnheard`.

## Checks
- Red before the change: 14 failing tests, at least one per row.
- Full gate: PASS (typecheck, lint, format, 1641 tests in 104 files, build).
- Probes: 45/45, `sub-path-build` skipped (needs a pages build). Smoke: as expected. Visual lock against `w6`: identical.

## Not verified
- The real agent: every order of texts here is from tests and the scripted server.
