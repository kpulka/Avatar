---
phase: 22-user-layer-and-demo
type: verification
status: passed, with open points for a person
created: "2026-12-25"
---

# Phase 22 verification: user layer and public demo

Goal: a visitor without microphone and without agent understands the page and makes the avatar speak with one click, and a visitor in a conversation always sees whose turn it is.

The person who checks did not write the code. "Result" is filled in at the check, with the date and the commit. `GATE` stands for `node L:/tmp/claude/s/484526048109/scratchpad/tools/gate.mjs --cwd <worktree>`, `PROBE` for `node L:/tmp/claude/s/484526048109/scratchpad/tools/browser/acceptance.mjs --dist <dist> --only`. Two builds are checked: the normal one, and the public one from `npm run build:public -- --at-root`.

## Truths

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | The page opens without an error in the console and asks no other computer for anything | USER-01 | `PROBE clean-load`; `npm run smoke`: `loads-clean` | pass, 2026-12-25, `730dbdb` |
| 2 | A visitor sees no developer panel. In the Studio "Compare" is the fifth tab and works as before; leaving the tab or the Studio ends a comparison | USER-01 | `PROBE no-dead-compare-panel`; `npm run smoke`: `studio-opens` finds 5 tabs; `tests/compare-ui.test.ts` without a weaker assertion | pass, 2026-12-25, `730dbdb` |
| 3 | The first screen says in visible text what the page is and that the character is an AI, before any button works | USER-05, USER-11 | `PROBE idle-explains` on both builds; `tests/welcome.test.ts` | pass, 2026-12-25, `730dbdb` |
| 4 | A screen reader gets the AI sentence as the description of "Start conversation" and "Play demo" | USER-11 | `tests/a11y-dom.test.ts` | pass, 2026-12-25, all 1490 tests at `730dbdb` |
| 5 | The page inside an iframe shows the same sentence | USER-11 | `PROBE idle-explains-in-iframe` | pass, 2026-12-25, `730dbdb` |
| 6 | Nobody can start a conversation or the demo before the avatar stands there. Without an avatar only the error and "Try again" are left | USER-05 | `tests/container.test.ts`; `PROBE avatar-missing-is-honest,progress-is-true` | pass, 2026-12-25, `730dbdb` |
| 7 | One click on "Play demo" gives voice, matching lips and captions, without microphone and without connection. "Start conversation" works at any moment of the demo and ends it | USER-08 | `PROBE play-demo` on both builds; `PROBE start-during-demo`; `tests/demo-player.test.ts`, `tests/states-recovery.test.ts` | pass, 2026-12-25, `730dbdb` |
| 8 | Without the clip files there is no "Play demo" button and no message, and the public page still says how to go on | USER-08 | both files deleted from `dist/` of the public build: `PROBE idle-explains-in-iframe`; `tests/demo-player.test.ts` | pass, 2026-12-25, `730dbdb` (both files deleted from the public build) |
| 9 | The owner replaces the clip with one command, also without network and key | USER-08 | summary of 22-06: `make-demo-clip.mjs --result … --pcm …` gives the two shipped files byte for byte | pass by the summary of 22-06 |
| 10 | Above the dock stands in words what happens: microphone question, connecting, your turn, thinking, speaking, muted, reconnecting, ended | USER-02 | `tests/state-chip.test.ts`; `PROBE mic-prompt-is-named,reconnect-visible,listening-after-answer` | pass, 2026-12-25, `730dbdb` |
| 11 | The dock shows only buttons that do something now, always with text, on every width | USER-03 | `tests/states-recovery.test.ts`; `PROBE labels-at-small-width,interrupt-button,mute-reset,start-stop-start-in-prompt` | pass, 2026-12-25, `730dbdb` |
| 12 | Text, captions, dock and messages cover neither each other nor the face | USER-03 | `PROBE no-overlap` (1440x900, 1152x648, 390x844); by eye at 844x390 and 932x430 | pass, 2026-12-25, `730dbdb`; 844x390 and 932x430 by eye (summary 22-03/04 and the lead) |
| 13 | Each conversation error appears once, in plain words, with the next step, and that step works | USER-04 | `PROBE mic-denied-one-message,mic-retry-works`; `tests/states-recovery.test.ts` for all four codes | pass, 2026-12-25, `730dbdb` |
| 14 | Esc never hides the interface. In presentation mode the keyboard reaches nothing invisible, and the captions stay. The focus never goes to something hidden | USER-06 | `PROBE esc-keeps-ui,presentation-focus`; `tests/focus.test.ts` | pass, 2026-12-25, `730dbdb` |
| 15 | The automatic accessibility check finds nothing at rest, while speaking and with an error | USER-06 | `PROBE axe-clean` | pass, 2026-12-25, `730dbdb` |
| 16 | The word that is heard is always in the caption, also in the fourth sentence | USER-07 | `PROBE caption-follows-the-voice` | pass, 2026-12-25, `730dbdb` |
| 17 | The caption never shows an old answer while a new one is heard, after an interruption only what was heard, and after a hang-up or a lost connection everything that is still heard | USER-07 | `PROBE caption-not-stale,hangup-heard-to-the-end`; `tests/caption-timeline.test.ts` | pass, 2026-12-25, `730dbdb` |
| 18 | At rest there is no empty caption box | USER-07 | `PROBE no-empty-caption-box` | pass, 2026-12-25, `730dbdb` |
| 19 | The public build contains no agent id, has its own title and description, and works at `/Avatar/` | USER-09 | `npm run build:public` ends with `ok`; summary of 22-07: the same command fails for three mistakes; `PROBE sub-path-build` with `--pages` | pass, 2026-12-25, `730dbdb`; the three mistakes by the summary of 22-07 |
| 20 | In the public build "Start conversation" appears after the visitor has entered an own agent ID in Settings, and goes when the field is empty | USER-09 | `tests/ui-discoverability.test.ts`, `tests/agent-id.test.ts`; once by hand in a private window with an invented ID, without pressing "Start conversation" | pass, 2026-12-25, `730dbdb`: an invented id entered, page loaded again, field emptied, in Chrome by script |
| 21 | The Studio has drawn icons, readable names, gaps between the sections, one left drawer at a time, and no finding of the accessibility check | USER-10 | `PROBE studio-clean` | pass, 2026-12-25, `730dbdb` |
| 22 | No sentence is left without a user and no removed sentence is still in use | | `npm run typecheck`; `node L:/tmp/claude/s/484526048109/scratchpad/tmp-func/unused-slots.mjs <worktree>` lists nothing | pass, 2026-12-25, `730dbdb` |
| 23 | The 3D picture is the same as before the phase | | visual lock `identical` (10 frames) | pass, 2026-12-25, `730dbdb` against wave 1 |
| 24 | Nothing that worked before is broken | | GATE green; `npm run smoke` without a known failure; all acceptance probes pass | pass: 1490 tests, smoke without a known failure, 44 of 44 probes in the first run. On the public build two probes cannot run, because they press "Start conversation" |

## Only a person can judge

| Point | How | Result |
|---|---|---|
| Does the voice of the demo clip suit the face? | the owner listens once and keeps or replaces it (audit D-10) | |
| Is the first screen inviting, and does it read well? | `npm run preview` at 1440x900 and on a phone, dark and light | |
| Do the captions keep pace with the voice? | one real conversation of 2 minutes, once with Bluetooth headphones | |
| Does the visitor notice that the microphone hears something and whose turn it is? | the same conversation: watch the bar and the state text, interrupt once by voice, once with "Skip" | |
| Is the page usable with a screen reader? | NVDA with Chrome: heading, AI sentence, buttons with description, state text, each sentence of the caption once | |
| Was the normal build ever served on the host of the public page? | the owner knows. If it was, take another host: browsers of earlier visitors keep the old agent id (22-07) | |
| Compare and the LIVE / A2F switch are in the Studio (UI-01, UI-02) | the owner confirms or rejects the amendment (audit D-05) | |

## Not covered

- Firefox, Safari and real phones. The probes know only Google Chrome.
- Whether the AI sentence is enough in the eyes of the law. The phase makes sure that it is there; it does not judge it.
- The greeting of the live agent. It belongs to the agent in the ElevenLabs dashboard (owner).
- The GitHub Pages workflow and the deployment (owner, plan 18-05).
