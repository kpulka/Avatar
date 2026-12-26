---
phase: 27-easier-to-change
plan: 03
status: complete
type: execute
requirements: [EASY-04]
commits: [062d779]
plan_head_before: 1922093
plan_head_after: 062d779
created: 2026-12-25
human_pending: []
---

# Summary 27-03: A composition root that cannot forget to clean up

## For the visitor

Nothing changes.

## In the code

- `src/app/scope.ts#Scope`: `add`, `listen` (window), `use`, `end`. The ends run once, in the opposite order. An error is reported once and the others still run; before, an error kept everything after it from being released.
- `createApp` registers each end where the thing is created. The list of 35 steps in `dispose()` is gone; `dispose()` is `scope.end()`.
- F11 is fixed: `camera.controls` belongs to the `Scope`. Its listeners on the document (1) and the canvas (4) stayed before. The known gap in `ARCHITECTURE.md` is removed.
- `presentation-mode.ts`, `avatar-messages.ts` and `frame-loop.ts` are modules of their own. The order inside the frame loop is unchanged.
- `container.ts`: 348 lines instead of 465. The target of 300 is not reached; the rest is the list of parts and their imports.

## The order of cleaning up

It is now the opposite of building; the table in `ARCHITECTURE.md` is new. The biggest difference: the panels go first, then the controllers around the call, then the call. Before, the call ended first, so panels still got its last events and were removed right after. All of it happens in one synchronous step. The embed bridge still lives when the call ends. A test keeps: call, sound, audio engine; controllers before the renderer.

## Deviations

- `Scope.listen` takes only the window: nothing else in the composition root needs it.
- `ARCHITECTURE.md` said that the frame loop has three updates. There are four (captions); corrected.

## Changed tests

- `container.test.ts`: the double of `AppCamera` is gone, the real orbit controls run (R20). New: listeners on window, document, canvas and bus; the order of the ends.
- `layering-rules.ts`: the four new files (R07). `copy.test.ts`: the search for texts outside of `copy.ts` also reads the two new modules that show texts.
- New: `scope.test.ts`, 5 tests.

First red run: "expected [ +0, 1, 4 ] to deeply equal [ +0, +0, +0 ]" (window, document, canvas after `dispose()`). The test of the order was green before the change too: it keeps what was there.

## Checks

- Full gate: PASS, 1790 tests. Probes: 48 of 48 (`sub-path-build` skipped, no `--pages`). Smoke: as expected.
- Visual lock: identical to w6. `ui-lock` against a build of 1922093: identical, 42 states.

## Not verified

- `dispose()` in a real browser: the page itself never calls it, only the tests in jsdom do.
