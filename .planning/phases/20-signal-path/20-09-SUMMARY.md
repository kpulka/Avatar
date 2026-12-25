---
phase: 20-signal-path
plan: 09
status: complete
type: execute
requirements: [SIG-22]
commits: [d3f02f2]
plan_head_before: 02d0c5b
plan_head_after: d3f02f2
created: "2026-12-25"
human_pending:
  - "Studio \"Sample speech (EN)\" now smiles (the word \"delighted\"): confirm and take a new visual lock base."
---

# Plan 20-09 summary: emotion words and even easing

## What changed for the user

- No smile at "gloves", "Venice", "I am not happy about that", or in a text with a sad word.
- A change of expression takes the same time at 30, 60 and 144 frames per second.
- The studio button "Sample speech (EN)" now gives a smile, because "delighted" is in the new list.

## What changed in the code

- `src/realism/emotion-layer.ts`: whole words, clauses, negations and sad words in `analyzeText`; the cross-fade reads a table of the old 60 fps curve by elapsed time.

## Deviations from the plan

- The plan expects an unchanged 3D picture. 8 of 10 visual lock frames differ from `base-a` because of the smile above. With only "delighted" removed, all 10 frames are identical, so nothing else moves the picture.
- A word in single quotes ('great') is no longer recognised: the apostrophe is part of the word, as the plan's pattern says.

## Changed tests

None. New: 9 sentences and 2 easing tests. Red before the change: 7 failed, 6 passed.

## Checks

- Full gate: pass, 81 files, 996 tests (includes the hot-path allocation and mix parity tests).
- Visual lock: see the deviation.

## Not verified

- The look of the expressions by a person.
