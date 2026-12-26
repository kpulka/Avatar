---
phase: 20-signal-path
plan: 03
status: complete
type: execute
requirements: [SIG-21]
commits: [b5844f3]
plan_head_before: e78abdb
plan_head_after: b5844f3
created: "2026-12-25"
human_pending: []
---

# Plan 20-03 summary: spoken form for the mouth

## What changed for the user

- The mouth speaks numbers ("2026" as "twenty twenty six", "$1,250", "5:30", "15%") instead of staying closed.
- The mouth no longer pronounces stage directions such as "[laughs]".

## What changed in the code

- `src/lipsync/g2p/number-words.ts` (new): `readNumber`.
- `src/lipsync/g2p/phoneme-merge.ts`: a number gets the time between its neighbours; `pushSpans` serves words and numbers.
- `src/audio/alignment-normalize.ts#blankAudioTags`, used by `normalizeAlignmentPayload`.

## Deviations from the plan

- Stage directions may also contain the typographic apostrophe.
- The plan's prototype blanked a bracket of 41 characters; the limit is 40 as the plan says.

## Changed tests

| Test | Reason |
|---|---|
| `phoneme-merge` "digits only -> no spans, no crash", now "digits are spoken as words" | named in the plan: it pinned the closed mouth |

New: `audio-tags`, `number-words`, 4 merge cases. Red before the change: 23 failed tests and one file without its module.

## Checks

- Verify command files: 8 files, 292 tests pass, lip-sync corpus unchanged; typecheck passes. Full gate and visual lock: see 20-09.

## Not verified

- A real voice with numbers, by eye.

## For ARCHITECTURE.md

`src/lipsync/g2p/number-words.ts#readNumber` turns a written number into words, so that `mergeCharAlignmentToPhonemes` can form them; `src/audio/alignment-normalize.ts#blankAudioTags` blanks stage directions before that.
