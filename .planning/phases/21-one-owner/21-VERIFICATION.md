---
phase: 21-one-owner
type: verification
status: passed, with open points for a person
created: "2026-12-25"
---

# Phase 21 verification: one owner each

Goal: whoever speaks last is heard completely, and the page always tells the truth about the conversation.

The person who checks did not write the code. "Result" is filled in at the check, with the date and the commit. `GATE` stands for `node L:/tmp/claude/s/484526048109/scratchpad/tools/gate.mjs --cwd <worktree>`, `PROBE` for `node L:/tmp/claude/s/484526048109/scratchpad/tools/browser/acceptance.mjs --dist <dist> --only`.

## Truths

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | Only one file starts and stops sound | OWN-01 | `rg -n "playChunk\(\|hardStop\(" src` finds only `audio-engine.ts` and `speech-output.ts`; the new case in `tests/layering.test.ts` is red after adding a call elsewhere | pass, 2026-12-25, `730dbdb` |
| 2 | A new speaker ends the old one, and the first chunk of the new one is heard, also when an answer interrupts a comparison | OWN-01 | `tests/speech-output.test.ts`, `tests/compare-controller.test.ts` | pass, 2026-12-25, all 1490 tests at `730dbdb` |
| 3 | A sample phrase and a comparison can be heard before the first conversation | OWN-02 | `tests/speech-output.test.ts` and `tests/studio-samples.test.ts` (claim before the first `await`); by hand: reload with `?studio=1`, first click "Sample speech (EN)" | pass, 2026-12-25, all 1490 tests at `730dbdb`; first click heard in Chrome (summary 21-01); Safari and Firefox open |
| 4 | With 300 ms output latency the second track of a comparison starts, and the result appears, only after the track before was heard to its end | OWN-03 | `tests/compare-controller.test.ts` | pass, 2026-12-25, all 1490 tests at `730dbdb` |
| 5 | `compare.cancel()` before, during and after a run stops nobody else | OWN-03 | `tests/compare-controller.test.ts` | pass, 2026-12-25, all 1490 tests at `730dbdb` |
| 6 | An interruption is reported once, exactly when queued sound was cut before it was heard | OWN-04 | `tests/speech-output.test.ts` | pass, 2026-12-25, all 1490 tests at `730dbdb` |
| 7 | The page names microphone question, connecting, live and reconnecting, and claims to listen only while a connection stands and the microphone is on | OWN-05 | `PROBE no-listening-before-connected,mic-prompt-is-named,reconnect-visible`; `tests/voice-session.test.ts` | pass, 2026-12-25, `730dbdb` |
| 8 | After an answer it is the visitor's turn as soon as the last sound was heard, with and without the end marker of the server | OWN-06 | `PROBE listening-after-answer,listening-after-answer-without-flag`; `tests/voice-session.test.ts` with 300 ms latency | pass, 2026-12-25, `730dbdb` |
| 9 | The state does not change inside an answer | OWN-06 | `PROBE no-flicker-inside-an-answer`, green in the first run, three times; `tests/voice-session.test.ts` | pass, 2026-12-25, `730dbdb` |
| 10 | A voice server that does not answer, or sends no greeting, gives a clear error within 11 s, and microphone and connection are free | OWN-07 | `PROBE silent-server-fails-fast,server-without-greeting-fails-fast` | pass, 2026-12-25, `730dbdb` |
| 11 | A blocked, missing or lost microphone ends the call with its own error code; `voice:session` `off` comes before `voice:error` | OWN-07 | `tests/conversation-controller.test.ts`, `tests/mic-capture-device.test.ts` | pass, 2026-12-25, all 1490 tests at `730dbdb` |
| 12 | Start, cancel, Start during the microphone question leads to exactly one conversation | OWN-08 | `PROBE start-stop-start-in-prompt`; `tests/voice-session.test.ts` | pass, 2026-12-25, `730dbdb` |
| 13 | A sample never looks like a conversation, and does not end one | OWN-05 | `PROBE demo-does-not-open-mic,demo-in-session-keeps-end` | pass, 2026-12-25, `730dbdb` |
| 14 | After a lost connection the arrived sound is heard to its end, mute stays, and nothing is sent before the new greeting | OWN-09 | `tests/elevenlabs-backend.test.ts` (whole call over a socket) | pass, 2026-12-25, all 1490 tests at `730dbdb` |
| 15 | When the agent hangs up, its last sentence is heard to the end, and the call is over at once | OWN-09 | `PROBE hangup-heard-to-the-end,agent-hangup` | pass, 2026-12-25, `730dbdb` |
| 16 | Without an avatar nothing starts a conversation: not the button, not "Try again", not the embedding page | OWN-10 | `PROBE embed-without-avatar-starts-nothing`; `tests/conversation-controller.test.ts` | pass, 2026-12-25, `730dbdb` |
| 17 | An embedding page can start and end a conversation, and gets a code when one fails | OWN-10 | `PROBE embed-conversation-works`; `tests/conversation-controller.test.ts` | pass, 2026-12-25, `730dbdb` |
| 18 | The agent chooses the expression with `set_emotion`; the words of the same answer do not overwrite it; a wrong name gets an answer with the allowed ones | OWN-11, ROB-05 | `tests/client-tools.test.ts` | pass, 2026-12-25, all 1490 tests at `730dbdb`; the owner has to register the tool in the dashboard |
| 19 | A second voice provider needs one file and one line | OWN-05 | read the recipe "A voice provider" in `ARCHITECTURE.md`; `rg -n "elevenlabs" -i src/features/voice-session.ts` finds nothing | pass, 2026-12-25, `730dbdb` |
| 20 | Nothing of Phase 20 is lost | | every probe of the groups `protocol`, `playback` and `session` passes, except `mic-denied-one-message` and `mic-retry-works`, which 22-02 owns | pass, 2026-12-25, `730dbdb` |
| 21 | The browser check in the repo knows no failure any more | | `npm run build && npm run smoke`: all checks pass, `KNOWN_FAILURES` is `{}` | pass, 2026-12-25, `730dbdb` |
| 22 | The 3D picture is the same | | GATE green; visual lock `identical` (10 frames); `ui-lock.mjs`: only the state text and the dock during a call differ | pass: visual lock identical, ui-lock identical in 36 states (summary 21-02) |

## Only a person can judge

| Point | How | Result |
|---|---|---|
| Does the state change at the right moment for the ear? | a real conversation of 2 minutes, once with Bluetooth headphones | |
| Does the last sentence of the live agent sound complete when it hangs up? | let the agent end the call | |
| Is a lost microphone noticed? | unplug the headset during a call: the error text appears, and "Try again" works | |
| Does the agent use `set_emotion`? | the owner registers the tool in the ElevenLabs dashboard with the arguments from `docs/2-elevenlabs-wss-integration.md` | |

## Not covered

- Firefox, Safari and phones. The probes know only Google Chrome.
- A hidden tab: the end of an answer may be reported late there.
- The final look of chip, dock and errors (Phase 22).
