---
phase: 22-user-layer-and-demo
plan: 08
status: complete
type: execute
requirements: []
commits: [121952f, 16dce09, 3f3b61a, 9ae08b1]
plan_head_before: 5aa19c0
plan_head_after: 9ae08b1
created: "2026-12-25"
human_pending:
  - "R09 with a keyboard and a screen reader in a real browser, with a running A2F server"
---

# Plan 22-08: Defects found by the code review of wave 4

## For the user
- Demo: Play after Stop loads again instead of using the stopped download; a sound that cannot be played gives one message; a cut-off file is not kept; a call started while the demo begins leaves it off.
- Compare: the address is shown without user, password, query and fragment; a failed run gives one message; choosing the open tab again does not end the run; keyboard focus stays in the panel.
- Conversation: the level bar drops to zero when the microphone is lost; the microphone text names the button that is there; "Conversation ended" is no longer cut short by the demo check.
- `make-demo-clip.mjs`: the paid way needs `--generate`; without an option it prints its help; a wrong or empty option ends with exit code 2.

## In the code
- New `src/app/safe-url.ts` (`safeUrl`, `safeError`), used by the compare controller, the Studio samples and the A2F panel.
- `loadDemoSound(signal)` keeps a finished sound only.
- New `MicCapture.onDropped`.
- `StudioShell.openTab` returns early for the open, mounted tab.
- The status line of Compare has `tabindex="-1"`: it holds the focus until Compare is enabled again (the face is still coming to rest when the run ends).

## Deviations
- Files outside the plan's list: `src/app/safe-url.ts`, `src/features/studio-samples.ts`, `src/ui/studio/panels/a2f-panel.ts` (the last one is outside `allowed_paths`; its "unreachable" status line can repeat the address).
- `verify_cmd` named `compare-panel.test.ts` and `connection-banner.test.ts`, which do not exist; the plan now names `compare-ui.test.ts` and `states-recovery.test.ts`.

## Changed tests
- `states-recovery.test.ts`: the expected microphone sentence now gets the button label (the text has a `{button}` slot).
- `layering-rules.ts`: `app/safe-url.ts` classified. `conversation-controller.test.ts`: the fake microphone has `onDropped`.

## Checks
- Red first: 21 new tests failed before the fixes. The case "format chunk too small" passed already (it threw for another reason).
- Full gate: PASS, 94 files, 1392 tests.
- Probes `play-demo`, `start-during-demo`, `mic-denied-one-message`, `mic-retry-works`: 4/4. Smoke: as expected. Visual lock against `w1`: identical.

## Not verified
- R09 in a real browser; R10 with a real microphone; R05 against a real server.
- `make-demo-clip.mjs --generate` was never run. The script tests use empty or missing options, a fake key and a fake `fetch`.
