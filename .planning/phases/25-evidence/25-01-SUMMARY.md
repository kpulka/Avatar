---
phase: 25-evidence
plan: 01
status: complete
type: execute
requirements: [PROOF-01, PROOF-02]
commits: [a99ddb8, c0b16f7, f7f1cb0]
plan_head_before: b2acd91
plan_head_after: f7f1cb0
created: 2026-12-25
human_pending: ["first CI run of the job public-build on GitHub"]
---

# Summary 25-01: The proof lives in the repository

## For the user

`npm run acceptance` runs the browser probes from the repository. CI gets a second job: it builds the public page, checks its size and runs the 15 probes that fit a page without an agent.

## In the code

- `scripts/acceptance/`: `run.mjs` (options), `harness.mjs`, `serve.mjs`, one file for each group in `probes/`. The probe bodies are the old ones; only the calls to the scripted agent changed.
- `scripts/smoke/mock-agent.mjs` is the one scripted agent. `read-face.mjs` is shared too.
- `scripts/check-size.mjs`, `npm run check:size`, job `public-build` in `ci.yml`, `axe-core` 4.14.1 (devDependency).

## Deviations

- Size limits: the plan's "about 218 kB" leaves out the lazy word list, which every visit loads. All scripts together are 276 kB. So the word list has its own limit (70 kB, today 64.5); 230 kB holds for the other scripts (211.2). Styles: 5.8 of 12.
- `lib.mjs` was not moved: the suite did not use it.
- `THIRD-PARTY-NOTICES.md` is named by the plan but missing in `allowed_paths`; changed.
- New in the runner: an unknown probe or group name, or an empty selection, ends with code 2 (before: "0/0 pass"). `--dist` defaults to `dist`. With `CI` set, Chrome renders in software; `ACCEPTANCE_PATIENCE` stretches waiting, not the limits that a probe states.
- The two probes that call from a frame give `agent_id` in the address (R04).

## New probes (R05)

`suspended-sound-recovers` and `no-answer-is-said` FAIL until 23-01 is merged, so `npm run acceptance` ends with code 1 until then. The first one passed once with a temporary stand-in (resume on pointerdown, in the harness, not committed).

## Checks

| Check | Result |
|---|---|
| Old tool on `w6` with `w6-pages` | 44/44, 118 s |
| New suite on the same builds | 44/46 in 162 s; the same 44 lines PASS; the two new ones FAIL |
| Full gate | PASS, 1490 tests |
| Smoke on `.gate/dist` | as expected, 30 s |
| Public job by hand (both builds, size, 15 probes with `CI=1`) | ok; 15/15 in 138 s |
| Misspelled `--only` | code 2 |
| Size check on a too heavy folder | code 1 |
| `architecture-doc`, `language` tests | 25 passed |

## Not verified

- The CI job on Linux. Software rendering was tried on Windows only, and only with the 15 public probes.
- `npm ci` with the new lock file. The shared `node_modules` has no `axe-core`; the integrator installs it (runs here used `NODE_PATH`).
- No visual lock or UI lock: nothing under `src/` changed.
