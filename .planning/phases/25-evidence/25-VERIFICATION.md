---
phase: 25-evidence
type: verification
status: passed, with open points for a person
created: "2026-12-25"
---

# Phase 25 verification: evidence

Goal: the proof lives in the repository, and one real call can become a test.

Checked by the lead on 2026-12-25 at `cb6f132`, not by the agents who wrote the code. Common proof for all phases of v1.4: typecheck, lint, format, 1816 tests in 107 files, build; `npm run acceptance` 49 of 49 in the first run; on the public build the 18 probes of the CI list; `npm run smoke` as expected; `npm run check:size` ok; ten pictures of the avatar identical to v1.3 pixel by pixel. `PROBE` stands for `npm run acceptance -- --only`.

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | `npm run acceptance` runs all browser probes | PROOF-01 | 49 of 49, with `--pages` also `sub-path-build` | pass |
| 2 | CI checks the public build and the size | PROOF-02 | the commands of the workflow run here: 18 of 18, size ok | **pending**: the workflow itself has not run yet, because nothing was pushed |
| 3 | A real call can be recorded without the voice of the visitor and played again | PROOF-03 | `tests/session-recorder.test.ts`, `tests/session-replay.test.ts`; a recording in Chrome with the scripted agent (25-02) | **ready, pending**: no real call was made |
| 4 | Nothing private in a recording or in the console | PROOF-03 | three reviews by another model family, each repaired with tests | pass; the filter knows patterns, not meaning. Read the file before you give it away |

## Not verified, or only a person can judge

- The first run of the CI. One recorded call of the owner: it also answers the open questions in `docs/2`.
