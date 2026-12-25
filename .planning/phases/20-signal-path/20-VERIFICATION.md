---
phase: 20-signal-path
type: verification
status: open
created: "2026-12-25"
---

# Phase 20 verification: correct signal path

Goal: what the server, the microphone and the settings say arrives correctly: in the sound, on the lips, in the face and on the page.

The person who checks did not write the code. "Result" is filled in at the check, with the date and the commit. `GATE` stands for `node L:/tmp/claude/s/484526048109/scratchpad/tools/gate.mjs --cwd <worktree>`, `PROBE` for `node L:/tmp/claude/s/484526048109/scratchpad/tools/browser/acceptance.mjs --dist <dist> --only`. Check after all ten plans are merged.

## Truths

| # | What must be true | Requirement | Proof | Result |
|---|---|---|---|---|
| 1 | After "Interrupt", or when the visitor speaks over the avatar, nothing of the old answer is heard, and the next answer plays | SIG-01 | `PROBE server-barge-in,interrupt-button,interrupt-then-late-text` | |
| 2 | When the agent hangs up, no new call is opened and the microphone is released | SIG-02 | `PROBE agent-hangup`; `npm run smoke`: `hang-up-is-final` | |
| 3 | The first message has only documented fields, a ping is answered at once, a tool call always gets an answer | SIG-03 | `PROBE init-message,pong-at-once,unknown-tool-answered` | |
| 4 | Every call starts with the microphone on, and while muted no voice reaches the server | SIG-04 | `PROBE mute-reset,mute-stops-the-voice` | |
| 5 | Correct letter times from the server are used as they are; only times that do not fit the sound are scaled | SIG-05 | the tests in `verify_cmd` of 20-02 | |
| 6 | A chunk that arrives shortly before the end of the previous one follows without a gap | SIG-06 | `PROBE no-gap-on-tight-delivery` | |
| 7 | The mouth closes after the last heard sound, and the avatar blinks from the first second | SIG-07 | the tests in `verify_cmd` of 20-02; by eye: reload and watch 10 s | |
| 8 | Track A of a comparison is the track heard first; without a server nothing plays; no server is asked before somebody asks for a comparison | SIG-08 | the tests in `verify_cmd` of 20-04; `npm run smoke`: `loads-clean` | |
| 9 | A wrong settings file changes nothing and says so; a right one takes effect at once | SIG-09 | the tests in `verify_cmd` of 20-05; by hand: export, change the engine, import | |
| 10 | The browser stores only values that differ from the defaults | SIG-10 | by hand: change the volume, read `avatar_settings_v1`: one value | |
| 11 | A failing panel takes only itself down, closing the Studio leaves it, the settings dialog shows present values | SIG-11 | the tests in `verify_cmd` of 20-06; `npm run smoke`: `studio-opens` | |
| 12 | The microphone is released after every error, and a missing stored device does not block the start | SIG-12 | `tests/mic-capture-device.test.ts` | |
| 13 | The server gets clean speech at 16 kHz, also when the page is busy | SIG-13 | the tests in `verify_cmd` of 20-07; exactly one `dist/assets/mic-worklet-*.js`; `rg -c "data:(text\|application)/javascript" dist/assets` finds nothing | |
| 14 | The page shows the real avatar under a sub-path such as `/Avatar/` | SIG-14 | build with that base path, then `PROBE sub-path-build` with `--pages <dist>` | |
| 15 | An avatar that cannot be loaded gives a clear message and "Try again", not a head without a face | SIG-15 | `PROBE avatar-missing-is-honest` | |
| 16 | The loading percentage is true and never goes back | SIG-16 | `PROBE progress-is-true` | |
| 17 | The three renderer mistakes are gone | SIG-17 | the tests in `verify_cmd` of 20-10; its summary shows each one red before the fix | |
| 18 | Numbers, amounts, percentages and times are formed as words, and stage directions are not pronounced | SIG-21 | the tests in `verify_cmd` of 20-03; `tests/lipsync-corpus.test.ts` unchanged and green | |
| 19 | "I am not happy" and "gloves" give no smile; a change of emotion looks the same at 30, 60 and 144 frames per second | SIG-22 | the tests in `verify_cmd` of 20-09 | |
| 20 | The state stays "speaking" while one answer arrives in several chunks | | `PROBE no-flicker-inside-an-answer` | |
| 21 | The browser check knows one failure only | | `npm run build && npm run smoke`: `KNOWN_FAILURES` contains only `demo-is-not-a-call` (21-02 removes it) | |
| 22 | The 3D picture is the same | | GATE green; visual lock `identical` (10 frames); `ui-lock.mjs`: only the differences that 20-08 names | |

## Only a person can judge

| Point | How | Result |
|---|---|---|
| Does the speech recognition understand the visitor at least as well as before? | a real conversation of 2 minutes with the usual microphone | |
| Does the call survive a changed microphone? | unplug the headset during the call and speak again | |
| Does a live agent close with code 1000 when it hangs up (20-D4)? | let the agent end the call: the page must not call again | |
| Do the lips fit the voice? | the same conversation; ask for a year, a price and a time | |

## Not covered

- Firefox, Safari and phones. The probes know only Google Chrome.
- An error for a server that never answers, and a true state while connecting (Phase 21).
- The live Audio2Face server. The tests use a scripted answer.
