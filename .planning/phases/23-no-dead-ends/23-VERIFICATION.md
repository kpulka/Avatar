---
phase: 23-no-dead-ends
type: verification
status: passed, with open points for a person
created: "2026-12-25"
---

# Phase 23 verification: no dead ends

Goal: a call and an answer never stand still without a word, and everybody means the same answer.

Checked by the lead on 2026-12-25 at `cb6f132`, not by the agents who wrote the code. Common proof for all phases of v1.4: typecheck, lint, format, 1816 tests in 107 files, build; `npm run acceptance` 49 of 49 in the first run; on the public build the 18 probes of the CI list; `npm run smoke` as expected; `npm run check:size` ok; ten pictures of the avatar identical to v1.3 pixel by pixel. `PROBE` stands for `npm run acceptance -- --only`.

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | An answer that does not come is named after 12 s, and the call stays open | CALL-01 | `PROBE no-answer-is-said` | pass |
| 2 | Suspended sound is named, repaired at a click, or ends the call after 20 s | CALL-02 | `PROBE suspended-sound-recovers`; the end after 20.0 to 20.1 s by an own browser script (23-01) | pass |
| 3 | After Skip the next answer is heard, whatever empty packets came before | CALL-03 | `PROBE interrupt-button`; `tests/call-paths.test.ts` | pass |
| 4 | After a reconnect the visitor learns that the conversation has begun again | CALL-04 | `PROBE reconnect-visible`; `tests/state-chip.test.ts` | pass |
| 5 | Compare, captions, latency and emotion refer to the same answer | CALL-05 | `tests/caption-answers.test.ts`; `tests/answer-texts.test.ts` plays 84 orders of three answers with a cut at each point | pass; accepted limits below |
| 6 | Changing the avatar never leaves sound without a moving mouth | CALL-06 | `tests/scene-controller-loading.test.ts` | pass |

## Not verified, or only a person can judge

- A call with the real agent, a phone, Safari and Firefox.
- After a cut answer at most the next one can be without a caption. When the texts of several answers run ahead of their sound after a skip, a caption can be that of a neighbour until the visitor speaks (`research/v1.4/08-code-review-final.md`, R05).
