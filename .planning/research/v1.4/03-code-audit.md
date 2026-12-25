## 1. Defects

| # | Severity | Location | Concrete failure sequence | Smallest fix |
|---|---|---|---|---|
| D1 | High | `src/features/voice-session.ts:228–242,331–339` | An answer arrives with `isLast=true` while its sound is still queued. An empty non-final packet follows. `openAnswer()` creates another open answer. The visitor presses Skip. The next genuine answer is discarded until its end marker or the two-second timeout. | Ignore empty non-final packets before opening an answer or changing the grace timer. This also restores the rule in `docs/2-elevenlabs-wss-integration.md:173`. |
| D2 | High | `src/features/last-turn-buffer.ts:47–81`, `src/features/compare-controller.ts:198–214` | Answer A ends with a marker. Answer B arrives before A finishes playing, at the same sample rate and epoch. The speaking state never changes. Captions correctly separate A and B, but Compare uploads and replays A+B as the last answer. | Remember `chunk.answer` and clear the buffer when its identity changes. Preserve the existing fallback for chunks without an answer. |
| D3 | Medium | `src/features/voice-session.ts:246–249`, `src/features/speech-output.ts:124–128` | A synchronous `audio:chunk` listener ends the call. `finish()` publishes `off/user` and cancels playback. Control returns to `onAudio()`, which publishes `off/agent`. The session now has an impossible state. | After `play()`, check that the same playback is still active and belongs to the current call before setting the turn. |
| D4 | Medium | `src/features/animation-controller.ts:51,64–71`, `src/features/speech-output.ts:114–123` | Play the recorded demo, then load the demo head or another GLB in Studio. The new `FaceController` has no scheduled mouth data. The original sound and captions continue while the replacement avatar stands motionless. A single-chunk demo never recovers. | Cancel the current speech claim when replacing an existing face, before attaching the new controller. |
| D5 | Medium | `src/features/caption-timeline.ts:74–86,123–130` | An unaligned answer contains 90 characters and lasts four seconds. Its estimated text lasts six seconds. With no following answer, words continue appearing after playback ends and the caption remains for five seconds after the sound. With a queued successor, the same answer is completed immediately. | Once a closed answer reaches its audible end, mark all its text heard and calculate retention from `soundEndsAt`. |
| D6 | Medium | `src/features/telemetry-controller.ts:19–23`, `src/prod/telemetry.ts:32–42` | A visitor asks a question, ends the call before receiving audio, then plays the demo. The demo's first chunk completes the abandoned request's TTFB measurement. A Studio sample during thinking produces the same false result. | Identify the owner of audio chunks. Complete live TTFB only with live audio and clear pending measurements when the conversation ends or reconnects. |
| D7 | Medium | `src/app/container.ts:252,398–401`, `src/features/scene-preset-controller.ts:150–155` | Lock Background while the automatic dark preset is active. Change the unlocked theme to Light. The rendered background changes despite the lock. Reloading applies the same override. | Have `onThemeChange()` respect `store.isLocked('scenePreset')` alongside the manual-selection flag. |
| D8 | Medium | `src/ui/user/user-settings.ts:41–52`, `src/audio/agent-config.ts:42–46`, `src/app/container.ts:178–190` | Open the public build with `?agent_id=A`, enter B in Settings, then start a conversation. The field displays B and explains the visitor's account pays, but the connection still uses A. The documented URL precedence is correct. The field conceals it. | When the URL supplies the effective agent, display that source and explain that it overrides the saved value. |
| D9 | Medium | `src/features/conversation-controller.ts:68,120–122`, `src/features/demo-player.ts:41–44` | The demo metadata finishes loading before the avatar. Calling the exposed `services.conversation.playDemo()` starts audible playback with no face. The dock disables its button, but the service itself permits the operation. | Include `deps.hasAvatar()` in the demo's `isFree` predicate, matching the live-call guard. |
| D10 | Low | `scripts/make-demo-clip.mjs:79–85` | Supply valid little-endian PCM whose first sample is −1 (`FF FF`) or +255 (`FF 00`). The offline conversion rejects it as compressed audio solely because the first byte is `0xff`. | Remove the single-byte rejection. Check recognizable container headers and validate any suspected compressed stream using more than one byte. |

## 2. Architecture and v1.4 priorities

**The refactoring largely keeps the documented layers and single owners.** `VoiceSession` owns call state, `SpeechOutput` owns playback, and `FaceController` owns facial weights. The principal weakness is that downstream consumers still independently infer some decisions these owners have already made.

| Priority | v1.4 work and evidence | Gain | Cost | Risk |
|---|---|---|---|---|
| 1 | Carry answer identity and playback owner consistently through `src/app/app-types.ts:19–41`, `speech-output.ts:112–128`, `last-turn-buffer.ts:47–81` and telemetry. | Eliminates competing interpretations of answer boundaries and makes replay, captions and measurements agree. | S | Low |
| 2 | Extract answer bookkeeping from `src/features/voice-session.ts:75–90,227–279,312–354` into a small internal component. Keep the session as the sole state writer. | Makes skip, late text, end markers and reconnect rules independently testable. | M | Medium |
| 3 | Define and enforce synchronous callback behaviour in `src/features/speech-output.ts:78–110,124–144` and `voice-session.ts:246–249`. | Prevents a callback from invalidating an operation that then continues publishing stale state. | S | Low |
| 4 | Give avatar replacement an explicit playback policy in `src/app/container.ts:151–170` and `animation-controller.ts:64–71`. | Keeps the sound, mouth and captions together during model changes. | S | Low |
| 5 | Introduce typed settings keys and value types in `src/app/store/settings-store.ts:27–39,91–139`. Centralize lock-sensitive changes. | Removes repetitive type assertions and catches incorrect setting names, values and bypassed locks at compile time. | M | Low |
| 6 | Separate the viseme and frames processing paths inside `src/lipsync/face-controller.ts:411–548,572–788`. Retain one final morph writer. | Makes changes to either animation path safer without disturbing gaze, blink, expression and relaxation. | M | Medium |
| 7 | Consolidate A2F requests in `src/lipsync/a2f-backend.ts:48–94`. The two Studio panels still perform their own fetches at `a2f-panel.ts:48–61` and `compare-panel.ts:60–74`. | One implementation of addressing, timeout, cancellation and diagnostic handling. | S | Low |
| 8 | Extract presentation controls and panel registration from `src/app/container.ts:261–356` into UI factories with explicit destruction. | Keeps the composition root readable and makes keyboard and focus changes cheaper to test. | M | Low |
| 9 | Make the effective agent configuration observable through the conversation service. Today it is resolved in `src/app/container.ts:178–190` while Settings independently reads storage. | Ensures every panel can accurately describe which agent the next call will use. | S | Low |
| 10 | Add the public build and a sub-path browser smoke check to `.github/workflows/ci.yml:54–61`, using `scripts/build-public.mjs:27–73`. | Protects the second delivery configuration against asset-path errors and accidental inclusion of the bundled agent. | S | Low |

I would prioritize the first five before broader restructuring. The existing dependency direction and ownership model are sufficient for a small team.

## 3. Missing regression tests

| Priority | Behaviour that needs protection | Existing coverage and missing assertion |
|---|---|---|
| 1 | Empty non-final audio cannot reopen an ended answer. | `tests/voice-session.test.ts:415–439` covers empty packets during Skip. Add **final sound → empty packet → Skip → next answer** and assert that the next answer plays immediately. |
| 2 | Compare captures exactly the latest answer when answers overlap in the playback queue. | `tests/caption-answers.test.ts:133–159` verifies the captions. `tests/compare-controller.test.ts:110–170` verifies other buffer boundaries. Feed two distinct answer objects through the real output and assert the uploaded WAV and both replays contain only B. |
| 3 | Ending a call synchronously from an audio event leaves the session off. | The connecting callback case exists in `tests/voice-session.test.ts:164`. Add an `audio:chunk` listener that calls `stop()` and assert no subsequent agent turn, sound or timer survives. |
| 4 | A replacement avatar never silently loses synchronization with active playback. | `tests/scene-controller-loading.test.ts` exercises load ordering. Replace the avatar halfway through a single-chunk demo and assert that playback stops or that the new face receives the remaining animation. |
| 5 | Unaligned captions finish with the audible answer, including fast speech. | `tests/caption-timeline.test.ts` covers a sound longer than its text. Add the inverse, both alone and with another answer queued, and assert identical completion and retention. |
| 6 | Live latency measurements survive interruptions without being contaminated by other speakers. | `tests/telemetry.test.ts:12–46` checks TTFB arithmetic and interruption reasons separately. Exercise a question followed by End, reconnect, demo or Studio playback. |
| 7 | A locked background survives theme changes and startup. | `tests/container.test.ts:261–271` covers manually selected scenes. Add a locked automatic preset, switch themes, recreate the app and check the rendered preset both times. |
| 8 | Public-page configuration and playback guards work through the actual services. | `tests/agent-id.test.ts:40–63` checks resolution, and `tests/container.test.ts:361–393` checks disabled buttons. Assert the displayed effective agent matches the socket target and that direct demo playback before avatar readiness schedules no sound. |

**Not checked** — Runtime execution, builds, browser rendering, real devices, live services and CI. This was an offline, read-only static audit of `agent/int` at `1aa9c95`, including both requested diff ranges.  
**Merge decision** — **Hold.** Fix D1 and D2 with regression tests before merging. I would also resolve D3–D5 in the same patch series.

```yaml
telemetry:
  role: final-auditor
  agent: /root
  model: unknown
  reasoning_effort: unknown
  sandbox: read-only
  approval: never
  scope: v1.3 integration, architecture, regression coverage
  status: complete
  subagents: 0
  changes: 0
```