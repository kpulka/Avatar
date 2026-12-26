---
phase: 27-easier-to-change
plan: 04
status: complete
type: execute
requirements: [EASY-05]
commits: [5b11e21, e864b7e]
plan_head_before: 435a7f3
plan_head_after: e864b7e
created: "2026-12-25"
human_pending: ["choose the storage days", "set the host list", "send the settings to the live agent (agent_configs/README.md)"]
---

# 27-04 Summary: agent settings as code

**For the user.** Nothing changes in the page. The repository now states what the avatar needs from its agent, and how
the owner sends it: pull, compare, dry run, push. The live agent was not read or changed.

**In the code.** New `agent_configs/` (`avatar.json`, `set_emotion.tool.json`, `README.md` with sources) and
`tests/agent-as-code.test.ts`. `AgentConfig` lost `systemRole`, `clientEvents`, `inputAudioFormat` (nothing read them).
`QUAL-06` names `npm run build:public`; `ROB-04` is marked partly done. docs/2, `SECURITY.md`, `ARCHITECTURE.md` follow.

**Deviations.**
- The tool is a file of its own: the CLI keeps tools apart from agents, and the inline `prompt.tools` is deprecated.
- `ARCHITECTURE.md` (not in `allowed_paths`): one line of the recipe for an agent tool, as the plan's "Always" asks.
- `tests/client-tools.test.ts` is unchanged: the new test covers the tool name and the emotions.
- `avatar.json` is a part of an agent config, not a whole one; the README says to copy it into a pulled file.
- `vad_score` is in the event list because the socket client handles it, although the app does not use the score.
- The host list is named in the README only. No LLM model is set (M-03 is untested).

**Changed tests.** None; one new file.

**Checks.** The new test failed 8 of 8 before the change. Full gate: typecheck, format, build and 1495 tests passed,
lint failed on untyped JSON in the new test. After the fix: typecheck, lint, format and the four files of
`verify_cmd` pass (48 tests). Probe `init-message`: pass.

**Not verified.** No command of the CLI was run and nothing was sent to the service. The file shape that
`tools add --config-path` expects is not documented. That the service refuses the placeholder for the storage days is
assumed. All other field names are from the public API reference.
