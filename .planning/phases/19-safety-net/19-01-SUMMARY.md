---
phase: 19-safety-net
plan: 01
status: complete
type: execute
requirements: [BASE-01, BASE-02, BASE-03]
commits: 4
plan_head_before: e0075ce
plan_head_after: 1c0ec2e
created: "2026-12-25"
human_pending: []
---

# Plan 19-01 summary: trace level, English leftovers, checked names

**A misspelled event name, a wrong payload or an unknown text slot no longer compiles. Trace messages are hidden in the browser console unless "Verbose" is on. The language gate finds Polish words without Polish letters.**

## What changed

- `03996fe` `TypedEventBus`, `AppEvents`, `COPY` and `t()`: names are literal types. Three `@ts-expect-error` tests prove it.
- `c713a02` 19 `console.log` calls became `console.debug`; the 19 comments that switched the rule off are gone. ESLint allows `debug`, `warn` and `error`.
- `fdac838` `tests/face-controller-state.test.ts` selects the character engine. The result of the test depended on the moment when the lexicon had loaded.
- `1c0ec2e` Word list in `tests/language.test.ts`; 28 leftover lines translated. One was visible to users: "Import odrzucony:" is now "Import rejected:".

## Deviations from the plan

- The ESLint level is `error`, not `warn`. `npm run lint` runs with `--max-warnings 0`, so both stop the build; `error` says what it means.
- No second list of exceptions: the present list of files with Polish data serves both checks. Only the test itself is left out.
- More lines were translated than the plan names, because the word list found them: `e2e-self-test`, `gaze-saccades`, `head-micro-movements`, `skin-shader`, `energy-fallback`, `poc-stress-harness`.
- `fdac838` is an extra fix. It came up in the trial for plan 19-04.

## Changed tests

`tests/face-controller-state.test.ts`, `beforeEach` only. No expectation changed anywhere.

## Checks

- Full gate on `1c0ec2e` plus plan 19-04 (`5d3f66b`): green, 78 files, 863 tests (855 before).
- The word list fails on the base commit with 28 lines and is green now.
- Visual lock: `identical`, 10 frames.
