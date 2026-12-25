---
phase: 23-no-dead-ends
plan: 02
status: complete
type: execute
requirements: [CALL-05, CALL-06]
commits: [8ebe7cf]
plan_head_before: d3fa6bd
plan_head_after: 8ebe7cf
created: "2026-12-25"
human_pending:
  - "`set_emotion` with the real agent (the tool still has to be registered there)"
---

# Plan 23-02: Everybody means the same answer

## For the visitor
- The face shows the expression of the answer that is heard, not of the one that waits behind it (B-11).
- Without letters, the caption is complete when the sound ends and goes 3 s later (A-5).
- Another avatar ends the present speech; the old voice does not go on beside a face that stands still (A-4).
- Compare takes only the last answer (A-2) and says why it ended: "Comparison cancelled.", a new conversation turn, or something else that speaks (D-02).
- The time to an answer is measured with sound of the agent only; the end of a call and a reconnect forget the question (A-6).
- `make-demo-clip.mjs --pcm` accepts sound that begins with FF. It refuses `ID3`, `RIFF`, `OggS` and two MP3 frames in a row (A-10).

## In the code
- `src/features/answer-emotions.ts#AnswerEmotions` (new) holds the expressions of the queued answers; `AnimationController` calls it once per frame.
- `audio:chunk` has the required field `owner`. `SpeechOwner` moved to `src/app/app-types.ts`. The demo and the samples name their `Answer`.
- `compare:cancelled` carries a `CutReason`; the hook `cancelled` of `SpeechOutput` gets it too.
- `SceneController` has the required dependency `onReplace`; the call is in `show()`, not in `onLoaded()`.

## Decisions and deviations
- Skip drops the expressions of the answers it cuts, but keeps a choice for an answer that has not arrived: that answer is heard. An interruption by the visitor drops it too.
- A server interruption while nothing sounds has no event on the bus. The choice that waits is then dropped by the question that follows.
- `avatar:say` of an embedding page now also sets the expression from its words, like every other sample.
- `transcript:agent` does not change the face any more; an answer without sound has no expression.
- Outside of `allowed_paths`: one row of the table in `docs/2-elevenlabs-wss-integration.md` (effect of `set_emotion`), which "Always" of the plan asks for.

## Changed tests
- `client-tools.test.ts`: the block about the choice of the agent is replaced. It expected the expression at the moment the text or the tool call arrives, which is the behaviour B-11 removes. The rule 21-D10 is tested in the new block.
- `compare-ui.test.ts`: `compare:cancelled` gets a reason; Cancel is checked by one call, not by the argument `'user'`, which is no `CutReason`.
- Only the new contract, no assertion weaker: `owner` in emitted chunks (`compare-controller`, `compare-ui`, `caption-timeline`, `lipsync-degradation-chip`, `speech-output`), a valid reason for `cancel()` (`compare-controller`, `demo-player`), new doubles (`container`, `scene-controller-loading`), two new slots (`copy`), an import in `helpers/speech-fixture.ts`.

## Checks
- Red before the change: 37 failing tests, at least one per row of the plan.
- Full gate: PASS (typecheck, lint, format, 1566 tests in 100 files, build).
- Probes: 45/45, `sub-path-build` skipped (needs a pages build). Smoke: as expected. Visual lock against `w6`: identical.
- UI lock against `w6`: pixels identical in 42 states; the one computed style that differs (`flex-shrink` of the dot) comes from 23-01.

## Not verified
- The real agent, a real phone, and a change of the avatar during speech in a browser (unit tests only).
