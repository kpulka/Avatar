---
phase: 23-no-dead-ends
plan: 01
status: complete
type: execute
requirements: [CALL-01, CALL-02, CALL-03, CALL-04]
commits: [7f93bb8]
plan_head_before: 5b33fe2
plan_head_after: 7f93bb8
created: "2026-12-25"
human_pending:
  - "A telephone call during a conversation on an iPhone (state `interrupted`)"
---

# Plan 23-01: A call never stands still without a word

## For the visitor
- An answer that does not come: after 12 s "Still waiting for an answer. You can go on speaking or end the conversation." The call stays open.
- Sound that the browser stops: the page tries again at once and at every click, touch and key. After 0.5 s it says "Sound is paused. Click anywhere to go on", after 20 s in the foreground the call ends with a sentence of its own. A demo or a sample ends without an error.
- After a reconnect, for 6 s: "Connected again. The avatar may have forgotten what was said."
- After an empty packet and Skip the next answer is heard. The demo waits for the avatar.

## In the code
- `src/features/sound-watch.ts#watchSound` (new) watches `AudioEngine.onStateChange`. `VoiceSession` uses it for the whole call, `SpeechOutput` while something sounds. `src/features/alarm.ts` is the timer class that was inside `voice-session.ts`.
- `SessionState` has the optional fields `paused` and `slow`; they are absent, not `false`. New error code `sound-lost`, new event `demo:finished` (only from `drained`, after `off`; no listener yet, 24-02).
- The chip has a notice inside the live region, visible at every width. Below 900 px it takes two lines, and the captions move up.

## Deviations
- `paused` is reported after 0.5 s, not at once: every first start in a click passes through `suspended`.
- The sound is not watched while the browser asks for the microphone: that question has no limit, and it may stop the sound itself. Before it (sound not unlocked yet) and after it the watch runs.
- Muted and slow together: "Still waiting for an answer", with "Microphone off" as the hint, because "You can go on speaking" would be wrong.
- During a demo or a sample a pause is not shown as text; the plan asks for it in a call only.
- `container.ts` did not need a change. The dot of the chip does not shrink any more (`flex-shrink: 0`).

## Changed tests
- No assertion was changed or removed. `tests/container.test.ts` and `tests/states-recovery.test.ts`: their doubles got the new methods; two tables of the second one got a row for `sound-lost`. `tests/helpers/speech-fixture.ts`: `setRunning`, `pageStub`.

## Checks
- Red before the change: 39 failing tests, at least one per row of the plan.
- Full gate: PASS (typecheck, lint, format, 1535 tests in 99 files, build).
- Probes: 43/43, `sub-path-build` skipped (needs a pages build). The ping probe passed only in the second run (first: pong after 338 ms on a busy computer).
- Smoke: as expected. Visual lock against `w6`: identical. UI lock: pixels identical in 42 states, one computed style differs (`flex-shrink` of the dot).
- Own browser script at 1440x900, 390x844, 320x568, 844x390: a stop heals by itself; with `resume()` held back nothing is sent, one click brings sound and microphone back; the call ended after 20.0 to 20.1 s; no console error.

## Not verified
- A real phone, Safari, a screen reader, and a hidden page in a browser (unit test only).
