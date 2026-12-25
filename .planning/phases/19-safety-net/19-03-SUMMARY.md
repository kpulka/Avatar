---
phase: 19-safety-net
plan: 03
status: complete
type: execute
requirements: [BASE-06, BASE-07]
commits: 1
plan_head_before: adc1a29
plan_head_after: 82f1ffb
created: "2026-12-25"
human_pending:
  - "Confirm the amendment of UI-01 and UI-02 (audit D-05)."
  - "Merge after plan 20-01: the sentences about late audio are not true before it."
---

# Plan 19-03 summary: documents tell the truth

**`ARCHITECTURE.md` cites names instead of line numbers, and a test fails when a cited name is gone.**

## What changed

- For the reader: ROB-03, ROB-04 and ROB-05 are open again; `SECURITY.md` names the default agent ID and who pays for it; `README.md` says where A2F comparison works and lists `npm run smoke`.
- `ARCHITECTURE.md`: 187 references with line numbers became references by name; the statements of the plan's table are corrected; no counts.
- `tests/architecture-doc.test.ts`: the line check is replaced by the three tests of the plan.
- `SECURITY.md` no longer starts with a byte order mark.

## Deviations

- README licence sentence: "all lock-file entries are permissive" became false with plan 19-04, so it now names `lightningcss` (MPL-2.0) as the exception.
- The member check also requires the member to be declared (two-space indent), so a call inside the class does not count.
- `README.md` status date is now 2026-12-25.

## Changed tests

- "every cited file exists and every cited line is within the file": removed, because it accepted a line number that pointed at the wrong place.

## Checks

| Check | Result |
|---|---|
| New tests against the old document | red: `187 references with a line number` |
| `architecture-doc` and `language` tests | 25 of 25 |
| `AudioEngine.hardStop` renamed for one run, then restored | red: `src/audio/audio-engine.ts#AudioEngine.hardStop: the file has no such name` |
| `rg` for the old counts; `[x]` or "Complete" on ROB-03 to 05 | nothing |

## Not verified

- The sentences added by other wave 1 plans; the integrator adds them at the merge.
- The sentences around the references are not tested by anything.
