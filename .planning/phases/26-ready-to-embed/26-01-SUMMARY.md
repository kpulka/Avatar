---
phase: 26-ready-to-embed
plan: 01
status: complete
type: execute
requirements: [EMB-01, EMB-02, EMB-03, EMB-04, EMB-05]
commits: [9996f34, 0fb6193]
plan_head_before: 18ca2d0
plan_head_after: 0fb6193
created: 2026-12-25
human_pending: ["the real close message at the time limit (docs/2, question 9)", "VITE_EMBED_ORIGINS and the header frame-ancestors before a deployment for a customer"]
---

# Summary 26-01: A customer can put the avatar on a page with the guide alone

## For the customer and the owner

- `docs/8-embedding.md` (187 lines) and the page in it, `public/embed-example.html`. A test keeps the two equal.
- In a frame only `agent_id` in the address counts. Without it: demo, no microphone, no connection, one line in the console. No Studio without `studio=1`.
- The host gets `avatar:phase`, `avatar:conversation` (start and end with id, reason, length), `version: 1` in `avatar:ready`, and `{ code, message, error }` for every error.
- `VITE_EMBED_ORIGINS` fixes the parents. When nothing of `parent_origin` is in it, or it cannot be read, the frame trusts nobody.
- The chip says "The conversation has ended", and "The time limit was reached." when the close message names the longest duration.

## In the code

- `agent-config.ts#resolveAgentId` finds the id and its source in one place (`url`, `settings`, `default`, `none`).
- `VoiceSession` keeps the book of the conversations: one greeting, one start, one end. The event comes before the phase that follows from it.
- `embed-bridge.ts` decides once who is trusted. `copy.ts#voiceErrorText` holds the sentences for banner and host.

## Deviations

- The field for an own agent id is missing in every frame, also with `studio=1`: an id entered there would not count. The Session panel of a framed Studio still has its field; the guide says that it does not count.
- P-05: **the words of the real close message are unknown.** The pattern (`time limit`, `max duration`) is an assumption and tested only with invented messages. Such a close after the greeting never reconnects, whatever its code. For the host the reason is `agent`.
- A page without a frame no longer posts the messages to itself.
- The option `allowedOrigins` of `EmbedBridge` (used only by tests) is now the fixed list, not an addition to `parent_origin`.
- No `ended` arrives when the host removes the frame or the visitor leaves the page. The guide says so.
- `state-chip.ts` and `copy.ts` have small changes; 25-03 edits them too. `.github/workflows/ci.yml`: the three new probes.

## Changed tests

- `embed-bridge`: `avatar:ready` has `version`. `container`: `notifyError` of a missing avatar has a code.
- New members in doubles only: `call-paths`, `caption-answers`, `demo-start`, `states-recovery`, `session-replay`, `elevenlabs-backend`, `conversation-controller`, `voice-session`, `ui-discoverability`, `helpers/ui-fixtures`.

First red run: 27 tests failed and `embed-bridge.test.ts` could not load (no guide), for example "expected [ 34, 'settings' ] to deeply equal [ 0, 'none' ]" (the default agent in a frame).

## Checks

- Full gate: PASS, 1702 tests. Probes: 48 of 48, three of them new (`embed-guide-works`, `embed-needs-an-own-agent`, `embed-has-no-studio`). Smoke as expected. Visual lock: identical.
- Public build: both builds ok, size ok, 18 of 18 probes of the workflow.
- The guide followed with a scripted agent: `vite` and `vite preview`, a page on another origin, a build with a fixed list (right and foreign parent), without `parent_origin`, without `allow`. Every case behaved as the guide says.

## Not verified

- A call to the real service; Safari and Firefox; a host that sends `frame-ancestors`; the real question for the microphone in a frame (Chrome ran with a false device).
- `ui-lock` was not run: the text of the chip and the frame differ on purpose.
