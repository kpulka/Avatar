---
phase: 19-safety-net
plan: 02
status: complete
type: execute
requirements: [BASE-04, BASE-05]
commits: 1
plan_head_before: 5000ae7
plan_head_after: 06b2fef
created: "2026-12-25"
human_pending:
  - "First CI run with the step Smoke (nothing was pushed)."
---

# Plan 19-02 summary: browser smoke check

**`npm run smoke` opens the build in the installed Chrome, talks to a scripted voice agent and prints eight results in 33 to 50 s.**

## What changed

- For the user: the page has an icon, so a normal browser window no longer asks for a missing `/favicon.ico`.
- `scripts/smoke/mock-agent.mjs` (the scripted agent) and `scripts/smoke/run.mjs` (file server, Chrome, eight checks, table, exit code).
- `package.json` script `smoke`; CI step "Smoke" after "Build", job limit 15 min; `CONTRIBUTING.md`; `public/favicon.svg` (137 bytes).

## Deviations

- The scripted agent has a fourth message, `userTranscript`: the interrupt check needs it to start the next answer.
- `mouth-follows-speech` plays a 30 s chunk, not 8 s, so the sound cannot end by itself before the next check stops it.

## Checks

| Check | Result |
|---|---|
| Empty list of known failures | exit 1, exactly the four expected checks failed (below) |
| Filled list, three runs | exit 0, the same table, 50 s, 37 s, 33 s |
| One entry removed, `mouth-rests` added | exit 1, `FAILED` and `NOW PASSES` |
| Folder without a build; `channel: 'chrome-canary'` in a temporary copy | exit 2 with the two messages of the plan |
| Full gate before the change of the list | green, 78 files, 863 tests |

```
FAILED      loads-clean             Connecting to 'http://127.0.0.1:8000/status' violates ... Content Security Policy
ok          mouth-rests
ok          start-reaches-live
ok          mouth-follows-speech
FAILED      interrupt-stops-speech  2 of 2 late chunks played after the click
FAILED      hang-up-is-final        2 connections, 1 open microphones
ok          studio-opens
FAILED      demo-is-not-a-call      the mouth moved, the dock offered End
SMOKE: NOT as expected, 41 s
```

## Not verified

- A run on `ubuntu-latest`.
- That each known failure passes once its fix is merged. The integrator runs the check after the merge.
