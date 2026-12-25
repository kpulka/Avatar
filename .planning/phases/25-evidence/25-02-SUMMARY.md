---
phase: 25-evidence
plan: 02
status: complete
type: execute
requirements: [PROOF-03]
commits: [0b46e22]
plan_head_before: d3fa6bd
plan_head_after: 0b46e22
created: 2026-12-25
human_pending: ["one recorded call of the real agent, 2 to 3 minutes; it answers the six questions in docs/2"]
---

# Summary 25-02: Record a real call and play it again

## For the user

Studio, tab "Session", section "Recording for tests": the switch "Record the next conversation", the box "Leave out the sound of the agent" (on), a line that says whether something is being recorded, and "Save recording". Above the switch stands what the file contains. The switch is off after every reload. A limit (30 minutes, 50 MB) ends the recording and says so. "PoC Stress" is now "Interruption test" and writes no line of the visitor.

## In the code

- `src/audio/session-recorder.ts`: a list of known fields decides what is kept; everything else becomes type and length before it is stored.
- `src/audio/raw-wss-client.ts#WireTap`: the socket client reports what comes in, and only type and size of what goes out. The sound of the microphone cannot reach the recorder.
- `AppServices.recorder` is null in the public build and inside a frame.
- `tests/helpers/session-player.ts` plays a file. Format, filter and the six open questions: `docs/2`.

## Deviations

- `startedAt` holds year and month only. The plan says "without a date of a person"; the exact time would lead to the call in the history of the service.
- Times count from the start of the call, not from the opened connection: R09 wants one clock.
- The arguments of a tool are not in the file (R08), so a replay gives the tool its type and length instead. "Skip" and "Mute" are not in the file either: the server never hears of them, so a call with one of them plays differently.
- `end by: page` covers the visitor and the limits of the app; the socket client cannot tell them apart.
- Outside of `allowed_paths`: one line removed in `src/features/studio-samples.ts` (the line of the visitor, D-03) and `scripts/smoke/mock-agent.d.mts` (types, so that a test can use the scripted agent). `scripts/replay-session.mjs` was not needed.

## Changed tests

- `copy.test.ts`: the slot `poc.transcriptUser` left the list. It was the line of the visitor that D-03 removes.
- `studio-samples.test.ts`, `container.test.ts`: one expectation and one test added.

First red run: the import of the recorder fails; "expected false to be true" (container offers no recorder); "expected vi.fn() to not be called at all, but actually been called 1 times" (line of the visitor).

## Checks

| Check | Result |
|---|---|
| Full gate | PASS, 1571 tests |
| Probes on `.gate/dist` | 45/45, `sub-path-build` skipped (no `--pages`) |
| Smoke | as expected, 26 s |
| Visual lock against `w6` | identical |
| Size | scripts 214.8 of 230 kB |
| Recording in Chrome with the scripted agent | 144 microphone chunks sent, none of their sound in the file; no request besides the favicon; nothing in the storage; off after a reload |
| Inside a frame, `?studio=1` | tab "Session" without the recorder |
| Public build | tab without the recorder; the code of the recorder is not in the files |
| Picture of the tab while it records | looked at |

## Not verified

- A call of the real agent. `tests/fixtures/scripted-call.jsonl` comes from the scripted one.
- Firefox and Safari. A recording near 50 MB in a real browser.
- The filter knows patterns, not meaning: names, phone numbers and a key spread over the letters of two chunks stay. The page and `docs/2` say: read the file first.
