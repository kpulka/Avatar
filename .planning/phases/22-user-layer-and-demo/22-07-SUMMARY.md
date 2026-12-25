---
phase: 22-user-layer-and-demo
plan: 07
status: complete
type: execute
requirements: [USER-09, USER-11]
commits: [d74c336]
plan_head_before: 8e5f689
plan_head_after: d74c336
created: "2026-12-25"
human_pending:
  - "publish on a fresh host and look at the page once in a private window"
---

# Plan 22-07 summary: Public build without a live agent

**`npm run build:public` builds a page with no agent of the owner inside, and checks its own result.**

## What changed for the user

- The public page offers "Play demo" and no "Start conversation". Its title and description no longer invite to a conversation.
- It says that the character is AI and the voice a recording, as visible text and as the description of "Play demo".

## What changed in the code

- `src/audio/agent-config.ts`: the default agent ID is empty when `VITE_PUBLIC_DEMO=1`.
- New `scripts/build-public.mjs` (from the prototype), `npm run build:public`, `--at-root` for local checks.
- README, CONTRIBUTING and SECURITY name the command.

## Deviations

- The branch starts before the merge of 22-04, on which this plan depends. No file is shared, but no check here ran with 22-04.

## Changed tests

None. Two new cases in `tests/agent-id.test.ts`; they compare lengths, so that a failure never prints the ID.
Red before the switch: `AssertionError: expected 34 to be +0` (1 failed, 6 passed).

## The script sees mistakes (each undone after the run, each exit code 1)

```
switch removed:
build:public: dist/ is not fit for the public:
  assets\index-G1htveZp.js contains an agent id
demo-hello.json moved away:
build:public: dist/ is not fit for the public:
  demo/demo-hello.json is missing or different
another title:
build:public: index.html must contain "Talk to a 3D avatar in your browser" exactly twice.
```

## Checks

| Check | Result |
|---|---|
| Full gate | PASS; 95 test files, 1411 tests |
| `npm run build:public` | `ok, for /Avatar/, 12 files, 13.8 MB, no agent id` |
| `idle-explains`, `idle-explains-in-iframe`, `play-demo` on `--at-root` | 3/3 |
| `idle-explains-in-iframe` without the two clip files | pass (instruction shown) |
| `sub-path-build` | pass, no missing files |
| Dock, notice and button description at 1440x900 and 390x844 | only "Play demo"; notice visible and the button's description; pictures looked at, face free |
| Smoke on the normal build | as expected |

## Not verified

- The page says "enter your own ElevenLabs agent ID in Settings". This branch has no such field for visitors; plan 22-05 adds it. Until it is merged, only `?agent_id=` and the Studio work.
- At rest the pictures show an empty caption box ("YOU: — AGENT: —"), the behaviour before 22-04. Look again after the merge.
- No deployment, and no real conversation with an own agent.
