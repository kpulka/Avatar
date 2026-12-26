# Review of the v1.3 plans by a second model

Reviewer: `codex2` (another model family), read-only, 2026-12-25. Decisions: lead. Every accepted finding is already in the plan it names.

## Phases 19 and 20

| ID | Finding | Decision |
|---|---|---|
| R01 | With a missing avatar the dock is hidden, but an embedding page can still start a paid conversation | Accepted. 20-08: `avatar:ready` is sent only after the avatar has loaded, `notifyError` when it is missing. 21-02: `start()` does nothing while the avatar is missing |
| R02 | A late `ended` event of an old microphone track restarts the capture after Stop | Accepted, 20-07: the event counts only while its own capture runs |
| R03 | A foreign file with `schemaVersion: 1` still resets all settings | Accepted, 20-05: `user` and `studio` must be objects too |
| R04 | When the browser cannot store, an import reports success and the reload loses it | Accepted, 20-05: such an import is refused and the old state stays |
| R05 | A last chunk without the audio field throws while decoding | Accepted, 20-01: the field is optional; the drop rules come before decoding |
| R06 | A server interruption ends a running skip too early | Rejected. The server has stopped the answer itself, and its id decides from there. A skip that went on would swallow the next answer when no transcript arrives. The plan now says so and tests it |
| R07 | The state stays "speaking" after a normal answer | Known, planned in 21-02 (20-D1). Now written in 20-01, with tests for both ways in 21-02 |
| R08 | A new call inherits the used reconnect attempts of the call before | Accepted, 20-01: `connect()` for the app, private `open()` for the timer |
| R09 | An error inside the worklet leaves the microphone open | Accepted, 20-07: `processorerror` ends the capture |
| R10 | A broken file in the Studio hides the error about the missing avatar | Rejected. Only a developer in the Studio can get there, and the Studio still offers another file and the demo head |
| R11 | Shapes spread over several meshes pass the check but do not move | Accepted, 20-08. The list for the shipped avatar stays the same |
| R12 | Compare cuts the end of a track on headphones with high latency | Accepted, 21-01: Compare waits until the sound has been heard |
| R13 | Two numbers with a blank between them claim the same time | Accepted, 20-03: they share the blank |
| R14 | A known failure in the smoke check can hide another one | Rejected. The list is empty after 21-02 and exists only for the weeks of this milestone |
| R15 | The smoke check for "Interrupt" does not see a sound that keeps playing, or an agent that stays silent for ever | Accepted, 19-02: the running sound must end and the next answer must be heard |
| R16 | An avatar that arrives after the end of the app still changes the scene | Accepted, 20-08: `SceneController.dispose()` |
| R17 | The document check accepts a member that belongs to another object | Accepted, 19-03: the member must stand inside the body of its class |
| R18 | 110 % coverage counts as outside because of rounding | Accepted, 20-02: compare with two limits |
| R19 | The document names the wrong owner for one teardown step | Accepted, 19-03 |
| R20 | With `?studio=1` a reload opens the Studio again after X | Accepted as a documented limit, 20-06: the address is an explicit wish |

Reviewer: "Would I start implementation after the blockers are fixed? Yes." The blockers were R01, R02 and R03.

## Phase 22

20 findings, 19 changed a plan. C1 to C6 are the additions to the interface contract in the audit, section 4.

| ID | Finding | Decision |
|---|---|---|
| R01 | The clip script cannot make the shipped sound file again, because that file was made louder by 0.22 dB | Accepted, 22-06: the unprocessed recording is shipped, and the script reproduces it byte for byte |
| R02 | When the agent hangs up, the captions stop although the last sentence is still heard | Accepted, C1 and C5: captions cut their text only when sound was really cut |
| R03 | After Skip, a late correction can become the caption of the next answer | Accepted, C3: a correction goes only to the embedding page; waiting text is forgotten at the next turn |
| R04 | A browser that has used the normal build at the same address keeps the old agent id | No code. The public build gets an address of its own, and `SECURITY.md` says so. Nobody but the owner has used the normal build |
| R05 | The open Studio hides the only `h1` of the page | Accepted, 22-03: the heading stays readable for screen readers |
| R06 | The late message "a clip exists" can cut a running answer | Accepted, 22-04: only the change from `playing` to `off` closes an answer |
| R07 | While the demo plays, "Start conversation" is gone | Accepted, 22-06: Start stays visible and usable |
| R08 | A demo that was stopped can still report an error, or disturb the next one | Accepted, 22-06: both paths check that their claim is the active one |
| R09 | An answer whose letters arrive late shows words twice | Accepted, 22-04: the first chunk decides how the answer is timed |
| R10 | Nobody has written what happens to sound, mute and level bar when the connection drops | Accepted, C4, with tests in 21-02 and 22-02 |
| R11 | The focus can land on a hidden control | Accepted, 22-02 and 22-03: one rule and one small helper |
| R12 | The field for the agent id is empty when the dialog opens again | Accepted, 22-05 |
| R13 | In a small frame without a clip the visitor sees neither a button nor an instruction | Accepted, 22-03 |
| R14 | Leaving the tab destroys a running comparison without stopping its sound | Accepted, C6 and 22-01. A finished blind result is lost with the tab; that is accepted |
| R15 | Samples in the Studio lose their captions | Accepted, C2 |
| R16 | The probe for the demo proves neither sound nor lips | Accepted: the probe now uses a browser that blocks sound before the first click, and checks the clock of the sound, the words and the jaw |
| R17 | Nobody checks that "Try again" works after a blocked microphone | Accepted: new probe `mic-retry-works` |
| R18 | The log for screen readers can miss sentences; the probe for old captions accepts an empty one | Accepted: the log walks over every sentence end, the probe demands the new words |
| R19 | No test covers "clip known first, avatar fails, retry works" | Accepted, 22-03: one test |
| R20 | Two expected values in tests are wrong | Accepted, 22-02 |

Reviewer: "Would I start after the blockers are fixed? Yes, with R06 to R18 in the plans." The riskiest plan in the reviewer's view is 22-04.

## Phase 21

20 findings, 18 changed a plan. The five blockers were R01 to R05.

| ID | Finding | Decision |
|---|---|---|
| R01 | After Skip, an interruption or a sample, the next answer would be silent | Accepted, 21-02: the live claim is taken again for every answer |
| R02 | Skip leaves the state on "speaking" | Accepted, 21-02 |
| R03 | The ownership test fails on `AudioEngine.dispose()` | Accepted, 21-01: that file is left out |
| R04 | The layering gate still demands one exception | Accepted, 21-01 |
| R05 | A browser that refuses sound is not noticed at the start | Accepted, 21-01 and 21-02: `Playback.unlocked` |
| R06, R07 | After a reconnect the first answer can be dropped, or the state stays on "thinking" | Accepted, 21-02 |
| R08 | An interruption after the question deletes the question | Accepted, 21-02 |
| R09 | An answer without sound leaves "thinking" for ever | Accepted, 21-02: `answerTextSeen` |
| R10, R11, R12 | Existing call tests contradict the new rules or prove too little | Accepted, 21-02 |
| R13, R14 | A cancelled comparison never ends; the stress test can cut somebody else | Accepted, 21-01 |
| R15 | A suspended audio context stops the clock of the answer | Partly. Waiting is right, and End works; a test says so. Resuming by itself goes to the second iteration |
| R16 | After a quick reconnect Compare joins two answers | Accepted, 21-02 |
| R17 | The result of a tool can reach another conversation | Accepted, 21-02 |
| R18 | The embedding page hears `listening` while muted | Kept. Its four values say whose turn it is; the check was worded wrongly |
| R19 | The interface names a microphone rate that nobody uses | Accepted: removed, 16 kHz is fixed |
| R20 | `tests/call-paths.test.ts` is missing in both file lists | Accepted |
