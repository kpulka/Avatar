---
phase: 27-easier-to-change
type: verification
status: passed, with open points for a person
created: "2026-12-25"
---

# Phase 27 verification: easier to change

Goal: the next change touches fewer places and cannot forget the obvious.

Checked by the lead on 2026-12-25 at `bbdb748`, not by the agents who wrote the code. Common proof for all phases of v1.4: typecheck, lint, format, 1816 tests in 107 files, build; `npm run acceptance` 49 of 49 in the first run; on the public build the 18 probes of the CI list; `npm run smoke` as expected; `npm run check:size` ok; ten pictures of the avatar identical to v1.3 pixel by pixel. `PROBE` stands for `npm run acceptance -- --only`.

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | A new source of mouth movement needs no change in the state machine of the face | EASY-01 | `viseme-track.ts`, `frames-track.ts`, `pose-preview.ts`; `face-controller.ts` 858 to about 560 lines; 150 random sequences equal (27-01) | pass |
| 2 | A wrong name or type of a setting does not compile, and stored settings survive | EASY-02 | `@ts-expect-error` tests; 40,000 random old entries read the same by old and new code (27-02) | pass; an entry with a locked background and the light theme is read as the picture that it showed |
| 3 | A locked setting is neither stored nor applied, and Settings show which agent counts | EASY-03 | `tests/settings-store.test.ts`, `tests/agent-id.test.ts` | pass |
| 4 | After `dispose()` no listener is left | EASY-04 | `tests/container.test.ts` counts the listeners of window, document and canvas | pass in jsdom; the page itself never takes the app down |
| 5 | The settings that the avatar needs from its agent stand in the repository | EASY-05 | `agent_configs/`; `tests/agent-as-code.test.ts` | pass; nothing was sent to the service |

## Not verified, or only a person can judge

- `container.ts` has about 350 lines, the aim below 300 was not forced.
- The file format that `tools add --config-path` expects is not documented by the service.
