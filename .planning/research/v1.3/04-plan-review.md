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
