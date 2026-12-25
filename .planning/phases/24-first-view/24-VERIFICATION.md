---
phase: 24-first-view
type: verification
status: passed, with open points for a person
created: "2026-12-25"
---

# Phase 24 verification: first view

Goal: no freeze when the avatar appears, and a first screen for small frames and screen readers.

Checked by the lead on 2026-12-25 at `bbdb748`, not by the agents who wrote the code. Common proof for all phases of v1.4: typecheck, lint, format, 1816 tests in 107 files, build; `npm run acceptance` 49 of 49 in the first run; on the public build the 18 probes of the CI list; `npm run smoke` as expected; `npm run check:size` ok; ten pictures of the avatar identical to v1.3 pixel by pixel. `PROBE` stands for `npm run acceptance -- --only`.

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | On a first visit no block of the page is longer than 1.5 s | VIEW-01 | longest block of three first loads, alternating with v1.3: 868, 1080, 687 ms, before 4816, 2970, 3290 ms | **partly**: in one of five loads of 24-01 the browser itself took 2.1 s to open the sound (3073 ms in all). Not caused by this change, not repaired |
| 2 | One WebGL context only | VIEW-02 | `tests/webgl-fallback.test.ts`; `src/main.ts` builds the renderer once | pass |
| 3 | The first screen covers no part of the face down to 320x480 | VIEW-03 | pixels of the avatar under the card counted at five sizes (24-02); `PROBE no-overlap` | pass at rest. While the error banner is shown, the card covers a part of the head on small screens |
| 4 | A screen reader hears loading once, and the visitor decides about the answers | VIEW-04 | `tests/shared-ui.test.ts`, `tests/a11y-dom.test.ts`; `PROBE axe-clean` | pass in the DOM |
| 5 | The page says that the voice service may store the conversation | VIEW-05 | `PROBE idle-explains,idle-explains-in-iframe` | pass |

## Not verified, or only a person can judge

- A real screen reader (NVDA), a phone.
- The owner chooses `VITE_PRIVACY_URL`, `VITE_NEXT_URL` and `VITE_NEXT_LABEL`.
