---
phase: 25-evidence
plan: 03
status: complete
type: execute
requirements: [PROOF-01, PROOF-03]
commits: [d77d901, 7c2c7f5, 757bb8d, 85f0c0d]
plan_head_before: a600247
plan_head_after: 85f0c0d
created: 2026-12-25
human_pending: []
---

# Summary 25-03: Nothing private in a recording, probes that can fail

## For the user

A saved recording holds none of the 22 kinds of ids, keys and passwords in the test table, in a text and in the letters of the voice. While a call is recorded, "Recording" with a red dot stands in the chip above the buttons and in the head of the Studio.

## The rows of the review

| Row | Was it right? | Now |
|---|---|---|
| R01 | yes, both examples were in the file | names in quotes, JSON inside of JSON, capital and camel case, tags, headers, prefixes without a digit, private keys. 22 secrets, 10 usual sentences that stay |
| R02 | yes | the letters are cleaned when the recording stops, all chunks of a call as one text. Number of letters and times stay. An id that is named later is also taken out of earlier texts |
| R05 | yes, by reading three r174 and in a stand-in that polls like it | `AppRenderer.compile` counts; `dispose()` waits for running compilations, then one task more, so that the avatar is released first |
| R11 | yes | `src/ui/studio/recording-sign.ts`, in the chip and in the head of the Studio (on a phone the open Studio covers the chip) |
| R12 | yes | the letters directly in `audio_event` are kept and cleaned like the others |
| R13 | yes, passed on a broken build | the page holds the sound until a real click; clock and microphone must stand before it |
| R14 | yes, passed on a broken build | the first sound (8 s) must be stopped before its end |
| R15 | yes, passed on a broken build | End offered, microphone sending on the first connection, sample heard, one connection |

## Red first

- Recorder and chip: 44 failed, 81 passed before the repair.
- R05: with a `dispose()` that does not wait: "disposed", then twice "asked a renderer that is gone".
- R13 to R15: one build without the gesture listeners, without `node.stop()` in `hardStop()`, and with a sample that ends the call. Old probes 3/3 pass, new probes 0/3, new probes on the right build 3/3.

## Deviations

- The raw letters wait in the memory of the page until the recording stops; there is no file before that. `docs/2` says so.
- Everything after `password:` or `key:` up to the next space goes, also a usual word ("the key: listen"). That was so before.

## Changed tests

`scene-controller-loading.test.ts`, `container.test.ts`: the stand-in of the renderer has `compile` in place of `instance.compileAsync`. No assertion changed.

## Checks

| Check | Result |
|---|---|
| Full gate | PASS, 1689 tests in 105 files |
| Probes | 45/45, `sub-path-build` skipped |
| Smoke | as expected |
| Visual lock against `w6` | identical |
| Size | scripts 216.4 of 230 kB |
| Pictures at 1440x900 and 390x844 | looked at: Studio open on another tab and closed; on the phone also with the notice "Sound is paused" |

The gate ran twice: the first pictures showed that the open Studio covers the chip on a phone, so the sign in its head came after the first run.

## Not verified, not covered

- The filter does not know names, phone numbers, "the password is rose" (no digit, no quotes), a key that is spelled aloud, or one spread over two texts. `docs/2` says: read the file first.
- The presentation mode hides the chip, and the sign with it.
- R05 was not tried in a browser. When the graphics context is lost while shaders compile, three.js never reports the end, and the renderer is then not released (by reading).
- The interface lock was not run.
