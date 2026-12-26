---
phase: 22-user-layer-and-demo
plan: 10
status: complete
type: execute
requirements: []
commits: [ed9cd10]
plan_head_before: 452c4f4
plan_head_after: ed9cd10
created: "2026-12-25"
human_pending:
  - "R06 on a real phone on its side: a refused microphone, then Play demo"
---

# Plan 22-10: Defects found by the code review of wave 5

## For the user
- A call that ends while a lost microphone is being replaced leaves no microphone open.
- The console no longer repeats text of a failed request; the A2F status line shows the HTTP status or the kind of the error.
- A starting demo removes the connection error, so the captions are free.
- A refused sound together with a failed prediction gives one message. A WAV file with half a chunk header is refused.
- `dispose()` removes the user layer, the presentation button and the body classes.

## In the code
- `src/app/safe-url.ts#errorKind` replaces `safeError`; the two console lines add the address through `safeUrl`.
- `MicCapture.recover` compares the run number around `onDropped`.
- `CompareController.failRun` reports once per run (state `error`).
- `ConnectionBanner` listens to `demo:state`; `ARCHITECTURE.md`: consumer of that event, dispose table, known gaps.

## Deviations
- R12: the RIFF size must equal the file length, so bytes behind the RIFF block are refused too.
- `tests/safe-url.test.ts` is new (the verify command names it).

## Changed tests
- `tests/compare-controller.test.ts`, "the toast names the address...": it expected the error object in the console, which R02 removes.

## Checks
- Red before the fix: 17 failing tests, at least one per row.
- Full gate: PASS (typecheck, lint, format, 1471 tests in 98 files, build). After it only one table row of `ARCHITECTURE.md` changed; `architecture-doc` and `language` tests passed again.
- Probes mic-denied-one-message, mic-retry-works, play-demo, presentation-focus: 4/4. Smoke: as expected. Visual lock against `w1`: identical.

## Not verified
- No browser run shows the landscape layout of R06 or a real microphone being unplugged (R01). The UI lock was not run.
