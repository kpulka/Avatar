---
phase: 26-ready-to-embed
type: verification
status: passed, with open points for a person
created: "2026-12-25"
---

# Phase 26 verification: ready to embed

Goal: somebody else can put the avatar on a page with the guide alone.

Checked by the lead on 2026-12-25 at `cb6f132`, not by the agents who wrote the code. Common proof for all phases of v1.4: typecheck, lint, format, 1816 tests in 107 files, build; `npm run acceptance` 49 of 49 in the first run; on the public build the 18 probes of the CI list; `npm run smoke` as expected; `npm run check:size` ok; ten pictures of the avatar identical to v1.3 pixel by pixel. `PROBE` stands for `npm run acceptance -- --only`.

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | A page of another origin can embed the avatar with the guide alone | EMB-01 | `PROBE embed-guide-works`; the guide followed literally on another origin (26-01) | pass |
| 2 | In a frame nobody uses the agent of the owner by accident, and no visitor opens the Studio | EMB-02 | `PROBE embed-needs-an-own-agent,embed-has-no-studio` | pass |
| 3 | The host learns id, end, reason and length of each conversation | EMB-03 | `PROBE embed-conversation-works`; `tests/voice-session.test.ts` | pass; no `ended` when the host removes the frame, and the guide says so |
| 4 | Every error for the host has a code and a sentence | EMB-04 | `tests/embed-bridge.test.ts` | pass |
| 5 | The allowed parents can be fixed at build time | EMB-05 | `tests/embed-bridge.test.ts`; builds with a fixed list (26-01) | pass |

## Not verified, or only a person can judge

- Which words the service uses when it closes a call at the time limit. The pattern is an assumption.
- A real question for the microphone inside a frame, Safari and Firefox.
