---
phase: 20-signal-path
plan: 01
status: complete
type: execute
requirements: [SIG-01, SIG-02, SIG-03, SIG-04]
commits: 2
plan_head_before: 92b673b
plan_head_after: 58af58a
created: "2026-12-25"
human_pending:
  - "Close code 1000 as \"the agent ended the call\" was not seen on a live agent yet (owner list, point 4)."
---

# Plan 20-01 summary: protocol truth

**"Interrupt" and speaking over the avatar silence the old answer for good, and the next answer plays. When the agent hangs up, the call is over: no second paid conversation, no open microphone. Every call starts with the microphone on.**

## What changed

- `src/audio/raw-wss-client.ts`: first message without unknown fields; pong at once; an unknown tool gets an error as its answer; the interruption hands over its `event_id`. Close code 1000 after the metadata ends the call (`onEnded`). The five attempts come back only after 10 s live, so a server that greets and drops costs 6 conversations, not an endless row. `connect()` starts a call, the private `open()` the next connection of the same call. `signedUrl` is gone.
- `src/audio/speech-backend.ts`: the table "Dropping audio" of the plan, mute reset, mu-law, a warning when the agent expects another microphone format.
- `src/audio/ulaw.ts` (new): G.711 mu-law to PCM.
- `src/features/conversation-controller.ts`: `interrupt()` goes through the backend during a call; without one the state is `idle`. `voice:muted` is `false` at every start.
- `docs/2`, `docs/4`: messages, code sample, the two tables, what the epoch can and cannot do.

## Deviations and additions

- **Fixed in addition:** a demo phrase during a call (Studio button, `avatar:say`) reported `idle` after 2.7 s. The dock then offered a new call and disabled "Mute" while the microphone was open. It reports `listening` now (one line, finding U-19, was planned for 21-02).
- `onEnded` also calls `endReply()`, and `stop()` does so before its early return: no skip timer survives a hang-up.
- An `interruption` without a usable `event_id` still stops the sound (it counts as 0 and marks no audio as old).
- The metadata message starts the 10 s also when its details are missing.
- New test file `tests/call-paths.test.ts`: every way in which a call starts and ends, through the real socket client, backend and controller, with the number of connections, the microphone, the mute and the timers checked after each one.

## Changed tests

As listed in the plan: `raw-wss-client` (handshake, pong, interruption), `raw-wss-reconnect` ("restores the retry budget …" now needs 10 s), `speech-backend` (warning with `mp3_44100`), `states-recovery` (its double got `triggerInterruption`; assertion unchanged). No other existing test changed.

## Checks

| Check | Result |
|---|---|
| Tests first | red before the code: socket and reconnect 11 of 21, backend 18 of 31, controller 4 of 6, demo phrase 1 |
| Verify command of the plan, with `call-paths`, `language`, `architecture-doc`, `layering` and `container` | green, 12 files, 137 tests; typecheck, lint and format green |
| `tests/call-paths.test.ts` against the sources of `92b673b` | 6 of 11 fail: the mute survives, the hang-up opens a second connection |
| `rg -n "signedUrl\|contextual_update\|ping_ms" src` | only the type of the ping message |
| Full gate, probes, visual lock | run on the head of plan 20-02, which contains this plan: see `20-02-SUMMARY.md` |

## Known limits

- An agent that sends neither `is_final` nor `agent_response_complete` and starts a new answer within 2 s after a skip, without a `user_transcript` in between: that answer is dropped until its end or a pause of 2 s.
- Interruptions switched off in the agent, and the visitor speaks during a skip: `user_transcript` ends the skip, so the rest of the old answer can be heard.
- "Interrupt" before the first chunk of an answer drops nothing: the answer plays.
- When building the audio graph fails after the permission was given, the microphone stays open (`src/audio/mic-capture.ts`, forbidden here). Plan 20-07 fixes it.
- Left for 21-02, as planned: `speaking` stays after the last chunk, `idle` while the last sentence after a hang-up is still heard, no limit for connecting, Start, cancel, Start during the microphone prompt.

## For ARCHITECTURE.md

- Section 5, "One epoch": the last sentence ("ignored by construction, not by timing luck") is wrong. Instead: "The epoch covers what was scheduled before an interruption. A chunk that arrives later gets the new epoch, so `src/audio/speech-backend.ts#ElevenAgentsSpeechBackend` decides on arrival: audio with an event id below the one of the server's interruption is dropped, and after the "Interrupt" button the rest of the answer is dropped until its end is seen or no chunk has come for 2 s (table in `docs/2-elevenlabs-wss-integration.md`)."
- "Barge-in path": "The UI-initiated interrupt takes the same route" becomes "During a call `src/features/conversation-controller.ts#interrupt` calls `src/audio/speech-backend.ts#triggerInterruption`; without a call it stops the sound itself and reports `idle`."
- New: "`src/audio/raw-wss-client.ts#RawWssClient` treats close code 1000 after the metadata as the end of the call (`onEnded`) and gives the five attempts back only after 10 s live, because each reconnect is a new paid conversation."
- Section 6, "A speech backend": the interface also does not declare `getIsMuted` and `triggerInterruption`, which the controller calls.
- Module list, if it names single files: `src/audio/ulaw.ts` decodes the mu-law sound of telephone agents.
