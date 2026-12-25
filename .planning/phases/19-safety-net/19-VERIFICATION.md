---
phase: 19-safety-net
type: verification
status: passed, with open points for a person
created: "2026-12-25"
---

# Phase 19 verification: safety net and true documents

Goal: a browser check runs the real app in the repo and in CI, names are checked by the compiler, and no document claims what the code does not do.

The person who checks did not write the code. "Result" is filled in at the check, with the date and the commit. `GATE` stands for `node L:/tmp/claude/s/484526048109/scratchpad/tools/gate.mjs --cwd <worktree>`.

## Truths

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | A misspelled event name, a wrong event payload and an unknown text slot do not compile | BASE-01 | `npm run typecheck` is green, and red after removing one `// @ts-expect-error` line in `tests/events.test.ts` and in `tests/copy.test.ts` | pass, 2026-12-25, `53e3020` (both turn red) |
| 2 | `src/` has no `console.log` and no comment that switches the rule off | BASE-02 | `rg -n "console\.log\|no-console" src` prints nothing; `npm run lint` is red after adding one `console.log` | pass, 2026-12-25, `53e3020` (rule turns red) |
| 3 | The language gate finds Polish words without Polish letters | BASE-03 | `npx vitest run --dir tests tests/language.test.ts`; red after adding the comment `// klient oraz tryb` to a source file | pass, 2026-12-25, `53e3020` (turns red) |
| 4 | One command opens the production build in Chrome, speaks with a scripted agent and reports eight checks | BASE-04 | `npm run build && npm run smoke`, three times: same table, exit code 0, below 60 s | pass, 2026-12-25: ten checks by now, 32 s and 39 s on a busy computer; run twice by the checker, not three times |
| 5 | The check sees real defects | BASE-04 | the summary of 19-02 shows the run with an empty list of known failures: 4 checks fail | pass by the summary of 19-02 |
| 6 | The list of known failures cannot become stale | BASE-04 | exit code 1 when a listed check passes; after the merge of 20-01 and 20-04 only `demo-is-not-a-call` is left | pass: the list is empty since 21-02 |
| 7 | Without Chrome or without a build a contributor sees one clear sentence | BASE-04 | exit code 2 in both cases (summary of 19-02) | pass by the summary of 19-02 |
| 8 | CI runs the browser check on every pull request | BASE-05 | the CI run of the branch: step "Smoke" is green | **open**: the branch was not pushed |
| 9 | Every reference in `ARCHITECTURE.md` names an existing file and an existing name, and no line number is left | BASE-06 | `npx vitest run --dir tests tests/architecture-doc.test.ts`; red after renaming one cited method | pass, 2026-12-25, `53e3020` (turns red after a rename) |
| 10 | ROB-03, ROB-04 and ROB-05 are open, UI-01 and UI-02 carry the amendment | BASE-07 | `rg -n "ROB-0[345]\|UI-0[12]" .planning/REQUIREMENTS.md` | pass, 2026-12-25, `c6f5385` |
| 11 | `SECURITY.md` says that the default agent is public and who pays for its use | BASE-07 | read the section "Credentials and public agents" | pass, 2026-12-25, `c6f5385` |
| 12 | The build tools are current versions, the build is at least twice as fast, and the page is the same | BASE-08 | `npm ci && npm run verify` is green; build times, visual lock and computed styles before and after in the summary of 19-04 | pass by the summary of 19-04; `npm ci` not repeated by the checker |
| 13 | Nothing changed for the visitor | | GATE green with all old tests; visual lock `identical` (10 frames); the acceptance probes that passed before still pass | pass: gate, 10 frames identical; exception: the word "delighted" now smiles (20-09, wanted) |

## Only a person can judge

| Point | How | Result |
|---|---|---|
| The architecture document is understandable for a developer who does not know the project | read sections 1 to 5 once, without the code | |
| UI-01 and UI-02: compare and the LIVE / A2F switch move to the Studio | the owner confirms or rejects the amendment (audit D-05) | |

## Not covered

- Firefox, Safari, phones. The browser check knows only Google Chrome.
- The real voice agent. No check of this phase talks to it.
