---
phase: 23-no-dead-ends
plan: 04
status: complete
type: execute
requirements: [CALL-05, PROOF-01]
commits: [fb69231, ca74c3b, 4758795, 1f6d28d, 0dab7d6]
plan_head_before: 67d3c9b
plan_head_after: 0dab7d6
created: "2026-12-25"
human_pending:
  - "Question 7 for the first recording of the real agent (docs/2): when do the texts of cut answers come"
---

# Plan 23-04: Doubt that ends, and the last gaps of the recording

## The rows of the review (all were right)
- F01: a quoted value ends at its quote, and a name inside or after any value is found too, also after a value without quotes.
- F02: the letters are read once for each field and once for all fields together, in the order of the messages.
- F03: the console gets `code 1008, limit`. Also gone: the browser's error event and error of the address (both can name the agent id) and the JSON error (it quotes the message).
- F04: an interruption of a due answer, also of the greeting, before any sound or text leaves a doubt.
- F05: a doubt ends with the end of the next answer; skipped A without a text costs B its caption, C and D have theirs.
- F06: every id of the service is learned; one with fewer than 8 characters goes only as a whole word.
- F07: an end marker after a dropped text sends `answer:unheard` too.
- F08: in landscape frames up to 240 px high the title is there only for screen readers, and dock, button and card stand closer to the edge; up to 400 px wide the dock has no icons.
- F09: in the presentation mode the sign stands in the place of the chip.
- F10: after 5 s the release goes on; `compile()` ends then too, so the avatar that waits is released first.
- F11: not here, it belongs to 27-03.
- F12: the guide says in three places that without `parent_origin` the whole list of the build counts.

## The rule for the texts
The comment is at `VoiceSession.doubt`, the long form in docs/2. `tests/answer-texts.test.ts` plays all 84 orders of three answers, with a cut at each point, by the server and by Skip, with and without a question, the late text coming or not. It checks (1), (2) and (3), and that the second usual answer after that is right.

## Limits and deviations
- (2) means "has a caption". When texts come later than the whole next answer, the caption can be that of a neighbour until the visitor speaks.
- Not in the table: a text or an end marker of an earlier answer that comes after a question which has ended that answer.
- A late text and end of a cut answer drop the choice of expression that waits for the next one (the price of F07).
- `kindOfReason` moved to `raw-wss-client.ts`, so that the socket client does not need the recorder.
- Reading all fields as one text can mask a few usual letters more when each chunk has two kinds of letters.
- At 300x150 the card covers the upper half of the face: there is no other room for the notice.
- `answer-emotions.ts`, `recording-sign.ts` and `state-chip.ts` did not need a change.

## Changed tests
- `caption-answers`, "the text of a skipped answer never comes": the second answer has its caption now (pinned F05).
- `caption-answers`, "a text that comes while the rest of a skipped answer is dropped": the skipped answer had its text, so there is no doubt; the next answer shows its own text instead of nothing.
- `raw-wss-reconnect`, "fails immediately on an agent rejection": expects `code 4001, other` instead of the text of the server (pinned F03).

## Checks
- Red before the change: 7 tests for the texts (the table, before its unreal orders were taken out, counted 1534 failures), one or more for F01, F02, F03, F06 and F10. F08 and F09 are style sheet only: no failing test, pictures after the change.
- Full gate: PASS (typecheck, lint, format, 1787 tests in 106 files, build).
- Probes: 48/48, `sub-path-build` skipped. Smoke: as expected. Visual lock against `w6`: identical.
- Pictures looked at: first screen at 300x150 and 480x200; presentation mode while recording at 1280x800, 390x844 and 480x200, also with the Studio open.

## Not verified
- The real agent. F10 with a real loss of the graphics context. No probe guards F08 and F09 (`scripts/` was not in the allowed paths). The interface lock was not run.
