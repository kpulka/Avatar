---
phase: 19-safety-net
plan: 04
status: complete
type: execute
requirements: [BASE-08]
commits: 1
plan_head_before: 1c0ec2e
plan_head_after: 5d3f66b
created: "2026-12-25"
human_pending:
  - "Run `npm ci` once after the merge: the build tools changed."
---

# Plan 19-04 summary: current build tools

**Vite 8.4 and TypeScript 6.0 build the same page. A build takes 1 to 3 s instead of 7 to 9 s.**

## What changed

- `package.json`: `vite ^8.4.0`, `typescript ~6.0.3`, new `playwright-core ^1.66.1` for the browser check of plan 19-02. `engines` and `vitest` are unchanged.
- `vite.config.ts`: `build.cssTarget` names the browsers for which the build adds vendor prefixes.
- `src/style.css`: only the standard property `backdrop-filter`.
- `THIRD-PARTY-NOTICES.md`: 215 entries, 189 installed and compared, no mismatch. New: MPL-2.0 for `lightningcss`, a build tool whose code is not in the bundle.

## Decisions on the way

- Vitest 5 was tried and left out. It does not support Node 25, which is installed on the owner's computer, and three alternating runs were not faster.
- The first trial had lost the blur behind all panels in Chrome and Firefox: the new CSS minimiser kept only the prefixed line. No test, no build message and no 3D comparison showed it. The comparison of computed styles did.

## Checks

| Check | Result |
|---|---|
| `npm ci`, then the full gate | green, 78 files, 863 tests |
| Visual lock against the build of `e0075ce` | `identical`, 10 frames |
| Interface, 36 states, computed styles of all elements | equal, except `background-position: 0% 0%`, now written as `0px 0px` |
| Acceptance suite | 2 of 36, as before |
| `npm run dev` | loads the avatar; the only message is the missing `/favicon.ico`, as before (plan 19-02) |
| Worklet written in TypeScript (`?worker&url`, needed by 20-07) | built as a file of its own, follows the base path |

## Not verified

- A CI run on Node 22. It comes with the first push of the branch.
