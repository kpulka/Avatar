---
phase: 20-signal-path
plan: 04
status: complete
type: execute
requirements: [SIG-08]
commits: 1
plan_head_before: 1042202
plan_head_after: a1ce73e
created: "2026-12-25"
human_pending: []
---

# Plan 20-04 summary: truthful comparison

**Track A is the track that is heard first, in both orders. Nothing plays when the A2F server does not answer, and the page asks no server before somebody clicks "Compare A/B".**

## What changed for the user

- The lit chip, the line "Playing track A…" and "Show order" name the track that is heard, also in blind mode with A2F first.
- The prediction comes before the first sound. When the server is down there is only the message, no half comparison. The pause between the tracks no longer tells which one is A2F.
- The button "Compare A/B" wakes up by itself when the face and the sound have come to rest. "A2F: processing…" does not stay after an error, and "Comparison interrupted…" is not replaced by "Nothing to compare yet".
- No request at page load, so no console error for every visitor. The A2F button is enabled until a comparison has failed, and it gets its normal title back when the service answers again.
- A sample phrase after an answer is replayed with the right pitch.

## What changed in the code

- `src/features/compare-controller.ts#CompareController`: `ensureA2f` first, then one loop over the two slots; `playLive` and `playA2f` get the slot. Results and events are unchanged.
- `src/features/last-turn-buffer.ts#LastTurnBuffer`: a chunk with another sample rate starts a new turn.
- `src/ui/user/algorithm-switcher.ts#createAlgorithmSwitcher`: `setA2fAvailable`, a check every 500 ms, one rule for the status line. The probe of the address runs only after the state `error`.

## Deviations

- `tests/container.test.ts` is outside `allowed_paths`: its fake `AudioEngine` got `hasPendingAudio`. The new 500 ms check calls `canCompare()` while that test runs, and the fake had no such method (uncaught `TypeError`, all tests green). The real engine has it.
- No change to the A2F address or to `src/app/`.

## Changed tests

| Test | Reason |
|---|---|
| `compare-controller` "an interruption cancels the replay before predict starts" | pinned LIVE before the prediction; now "an interruption during the prediction ends the comparison before any sound" |
| `compare-controller` "keeps the final lane active …", second row | pinned `playing-a` as the state of the second track; now `playing-b` |
| `compare-controller` "cancellation still returns true …" | only the moment: it waits until the first track plays |
| `compare-ui` "A2F segment option is disabled …" | pinned the request at mount; now the state `error` triggers it, and `done` enables the button again |

All four are named by the plan. New: the rate change, the order of states and sound in both orders, interruptions in each track, a failed prediction, and on the panel: no request at mount, the lit chip against the heard track, the 500 ms check, the status line after error and cancel, no timer after destroy. Before the change 15 of 41 failed, for example `expected [ 'B: A2F', 'A: LIVE' ] to deeply equal [ 'A: A2F', 'B: LIVE' ]`.

## Checks

| Check | Result |
|---|---|
| Verify command | green with typecheck, lint and format, 7 files, 105 tests |
| Full gate on the last code commit | all five steps green, 79 files, 904 tests |
| Dev server without an A2F server, then with a local stub for `/predict` | 24 of 24 as expected (Chrome). Port 8000 of this computer is taken by another program, so "no server" was a freed port |
| Acceptance probe `clean-load` | passes, but only in the second run: the first one saw a 404 (the page has no icon, Chrome asks for `/favicon.ico`) |
| Interface lock against the build before this wave | 12 of 36 states differ, all in the box of the A2F button, which is now enabled at load (intended). The style lines are those explained in `20-06-SUMMARY.md`; against the build of 20-05 only that button differs, plus colour noise of 1 level |
| Visual lock, 10 frames | identical |

## Limits and notes for later plans

- In a conversation the line changes between empty and "Nothing to compare yet" once per answer, and it is a live region, so a screen reader reads it out (plan 22-01 owns the place and the texts of this panel).
- `algo.cancelled` says "interrupted by a new conversation turn" also when the visitor pressed Cancel (`src/app/copy.ts` belongs to another plan).
