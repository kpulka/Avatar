---
phase: 20-signal-path
plan: 07
status: complete
type: execute
requirements: [SIG-12, SIG-13]
commits: [f922e1f]
plan_head_before: 5000ae7
plan_head_after: f922e1f
created: "2026-12-25"
human_pending:
  - "Once with a real microphone: speak, unplug the headset during the call, speak again."
---

# Plan 20-07 summary: microphone that lets go and sounds clean

**The microphone is closed after every error and after every start that was cancelled. A headset that is not connected no longer blocks the start. The voice server gets speech without false tones, also while the page is busy.**

## What changed for the user

| Case | Before | Now |
|---|---|---|
| Building the sound graph fails after the permission | recording light stays on until the page is closed | microphone closed, message as before |
| Two starts at the same time | two open microphones, one stays open | one |
| The chosen headset is not connected | "No microphone was found" at every start | the default microphone is used, the choice stays |
| The device disappears during a call | silence, nobody notices | the default microphone takes over; if there is none, `onLost` is called |
| Tone of 10 kHz at the server (Chrome) | 0.0 dB, as a wrong tone at 6 kHz | -71 dB in Chrome; in the test -71 dB (48 kHz) and -83 dB (44.1 kHz) |
| Page blocked 6 times for 250 ms during a tone (Chrome) | 17 breaks in the tone | none |

## What changed in the code

- `src/audio/pcm-resampler.ts`: class `MicResampler` with `MIC_RATE` and `MIC_CHUNK_SAMPLES` instead of `resampleFloat32`.
- `src/audio/mic-worklet.ts` (new): runs the filter on the audio thread.
- `src/audio/mic-capture.ts`: every step of `start()` writes down how it is taken back. `stop()`, an error, a newer `start()` and a lost device all use this one list. New callback `onLost`, to be connected by 21-02.
- `eslint.config.ts`, `tests/layering.test.ts`: imports with a query (`?worker&url`) belong to the import graph.

## Deviations from the plan

- After a failed load of the worklet the next start uses a new address (`#1`, `#2`). Chrome never asks again for an address that failed once, so one lost request would have switched the microphone off until the next reload. Seen in Chrome 159, and it is the rule of the HTML standard.
- The worklet closes its message port when it ends. Without that, one open port per call stayed in memory (9 after 9 calls, now 0).
- A step of the release that throws no longer stops the steps after it, because the step that closes the microphone is the last one.
- After `stop()` the default microphone is not asked for any more when the chosen one is missing.
- The weights of the filter lie in one array, and the prototype's garbage per block is gone. The result is the same.

## Changed tests

| Test | Reason |
|---|---|
| `pcm-resampler` "resamples 48000 Hz input to 16000 Hz output with exact 3:1 length ratio", replaced by the filter tests | named in the plan: the function without a filter is gone |

New cases in `mic-capture-device`, `mic-worklet`, `pcm-resampler` and `layering`. The table "while ..." stops, replaces and fails a start at each of the four places where it waits for the browser. Red before the change: 48 of 57 new and old cases; the direct proof of the leak was "open microphones: expected [ FakeTrack ] to have a length of 0 but got 1".

A check with 33 deliberate mistakes (each protection removed once) found no mistake that the tests miss.

## Checks

- Full gate: pass, 79 files, 914 tests. The build has one `assets/mic-worklet-*.js` and no `data:` script.
- Built app in Chrome 159 with a scripted voice server: chunks of 400 samples; 1 and 6 kHz within 0.1 dB, 10 kHz -71 dB; no break while the page is blocked; worklet file missing: message shown, no microphone request, the next Start works; lost device: capture goes on, or is closed when no other device opens; after 5 calls every track is stopped.

## Not verified

- A real microphone and a real headset (see `human_pending`), Safari and Firefox.
- `npm run smoke` comes with plan 19-02 and is not on this branch.
- `mute-reset` belongs to plan 20-01 and is not on this branch.

## For ARCHITECTURE.md

The microphone runs in an audio worklet (`src/audio/mic-worklet.ts`): low-pass filter, 16 kHz, chunks of 25 ms. `MicCapture` turns them into base64.
