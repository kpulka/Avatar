---
phase: 24-first-view
plan: 02
status: complete
type: execute
requirements: [VIEW-03, VIEW-04, VIEW-05]
commits: [fe18641, df3e58b]
plan_head_before: 3614916
plan_head_after: df3e58b
created: "2026-12-25"
human_pending:
  - "Listen with NVDA: loading is heard as two sentences; the setting silences the answers."
  - "Choose VITE_PRIVACY_URL, VITE_NEXT_URL and VITE_NEXT_LABEL for the public build."
---

# Summary 24-02: a first screen that fits small frames and screen readers

## For the user
- Narrow window: the card stands between chin and dock. Narrow and at most 620 px high: title (and next-step link) above the head, AI notice below the chin.
- A screen reader hears "Loading the avatar…" and "Ready", no percentages. New setting "Read answers aloud with my screen reader" (on by default).
- The notice says that ElevenLabs may store the conversation. A build can add "Privacy" and a next-step link after the demo (https only).

## In the code
`style.css` (three media queries), `welcome.ts` (two links), `loader.ts` (own status region), `captions.ts`, `user-settings.ts`, settings schema, store and migration (`readAnswers`), `copy.ts`, ARCHITECTURE.md, README.md. `container.ts` is unchanged.

## Deviations
- In narrow windows the card is invisible while the last caption of the demo or of a call is still shown (they share the place).
- While the error banner is shown, the card stays at the top without its middle sentence.
- With the setting off the caption log gets no entries at all, not only none of the answers.

## Changed tests
- `shared-ui.test.ts`: the status region is no longer the overlay itself.
- `a11y-dom.test.ts`: 6 labels in Settings, not 5 (the new checkbox).
- `settings-store.test.ts`: the two complete settings objects name `readAnswers`.

## Red first
8 new tests failed before the change (loader, setting, Privacy and next-step links, notice text, narrow CSS).

## Checks
Full gate: typecheck, lint, format, build pass; 1567 of 1567 tests. Smoke as expected. Probes 45/45, `sub-path-build` skipped. Visual lock: identical. UI lock (on fe18641): 12 of 42 states differ, all idle and Settings states.

## Head, measured
Pixels of the avatar under the card (picture without the interface, rows down to the chin): 0 at 1440x900, 390x844, 360x640, 320x480, 844x390, at rest and after the demo, also with both links. At 300x300 the notice covers the chin (and the link the hair and forehead after the demo); the eyes are free.

## Pictures
`L:\tmp\claude\s\484526048109\scratchpad\shots\v14-first\`: `final-*` (default build, six sizes), `env-*` and `env-after-*` (both links), `pub-*` (public build), `err-*` (error banner), `before-*`. `*-bare` is the picture without the interface.

## Not verified
- No real screen reader, phone or touch device.
- With the error banner the card still covers hair at 360x640 and more of the head at 320x480 and 300x300, as before this plan.
- At 300x300 the dock is wider than the window (316 px), as before.
