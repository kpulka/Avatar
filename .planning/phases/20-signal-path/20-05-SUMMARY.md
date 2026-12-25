---
phase: 20-signal-path
plan: 05
status: complete
type: execute
requirements: [SIG-09, SIG-10]
commits: 2
plan_head_before: 5000ae7
plan_head_after: 1c69a2c
created: "2026-12-25"
human_pending: []
---

# Plan 20-05 summary: safe settings

**A wrong file no longer wipes the settings, a right one works at once, and a visitor who changed only the volume gets every later default of the app.**

## What changed for the user

- A file that is no avatar profile is refused with "Import rejected: this file is not an avatar profile." Nothing changes.
- A valid profile is stored and the page reloads, so the face, the panels and the lip-sync engine use it at once. If the browser cannot store it, the import is refused and nothing changes.
- A later default (engine, calibration, A2F address, agent) reaches everyone who did not change that value. Locked values stay as they are.

## What changed in the code

- `src/app/store/settings-schema.ts#changedSettings`: the values that differ from the defaults, plus the values of locked keys. `SettingsStore` and `migrateLegacy` write this form. `isRecord` is exported now.
- `src/app/store/settings-store.ts#importProfile`: needs an own `schemaVersion`, then `validateSettings`, then both groups `user` and `studio`. `persist()` says whether the browser took the entry; if not, the old state comes back and nobody is notified.
- `src/ui/studio/panels/session-panel.ts#createSessionPanel({ reload })`.
- Reading (`validateSettings`), the exported file and `legacy-bridge.ts` are unchanged.

## Nobody loses settings

| Entry in the browser today | Result |
|---|---|
| complete entry, also from the first version (`phoneme`, offsets without `clockVersion`) | same values on load, short after the next change, same values after the reload |
| only the seven old keys | same values on the first and on the second start |
| broken JSON, newer schema version | defaults as before; the entry is not touched before the next change |
| storage that throws | the page starts, a change counts for this visit, as before |

Besides the tests, the old and the new store were run against each other on 25,013 generated entries: first start, second start, one change, reload, exported file, old file imported, and the old code reading what the new code wrote. No difference. The same comparison with a value dropped on purpose reported 11,768 differences, so it does notice a loss.

## Deviations

None.

## Changed tests

No existing test changed; the 26 tests of `tests/settings-store.test.ts` pass as they were. New: 17 there, 2 in `tests/session-panel.test.ts`. Before the change 15 of them failed, for example `expected 'http://127.0.0.1:8000' to be 'http://later-default.example:8000'` and `expected "vi.fn()" to be called 1 times, but got 0 times` (reload).

## Checks

| Check | Result |
|---|---|
| Verify command, with typecheck, lint and format | green, 9 files, 137 tests |
| Chrome on the production build: first visit, one change, export, other engine, wrong file, right file, old complete entry with a lock | 11 of 11 as expected; after the import the page reloaded by itself and showed the engine of the file |

The full gate and the visual lock ran on the last commit of this group and are in `20-04-SUMMARY.md`.

## Limits

- A visitor who already has a complete entry keeps the defaults of that day until the next change of any setting. After it, only values that differ from the defaults of the running version stay in the entry.
- An import ends a running conversation, because the page reloads (intended by the plan).

## For ARCHITECTURE.md

The stored entry holds only values that differ from the defaults, and values of locked keys. An import reloads the page. (`src/app/store/settings-schema.ts#changedSettings`, `src/app/store/settings-store.ts#importProfile`, `src/ui/studio/panels/session-panel.ts#createSessionPanel`)
