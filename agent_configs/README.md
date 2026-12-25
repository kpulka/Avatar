# What the avatar needs from its agent

These two files say which settings of the ElevenLabs agent the page relies on. `tests/agent-as-code.test.ts`
compares them with the code. Nothing here is sent anywhere by itself: only the owner of the agent does that.

| File | Content |
| --- | --- |
| `avatar.json` | Part of an agent config: sound formats, client events, limits, sentences, storage time |
| `set_emotion.tool.json` | The client tool of `src/features/client-tools.ts` |

`avatar.json` is **not a whole agent**. Voice, language, model and prompt are not in it. Never push it as it is;
copy its values into the file that you have pulled.

## Values

| Setting | Value | For visitors |
| --- | --- | --- |
| `call_limits.daily_limit` | 50 | After 50 calls on one day nobody can start a call |
| `call_limits.agent_concurrency_limit` | 2 | A third visitor at the same time does not get through at once |
| `call_limits.bursting_enabled` | false | No extra calls above the plan at double price |
| `conversation.max_duration_seconds` | 180 | A call ends after 3 minutes |
| `agent.max_conversation_duration_message` | a sentence | The agent says it when the 3 minutes are over |
| `turn.silence_end_call_timeout` | 60 | A call ends after 60 s in which the visitor says nothing |
| `turn.soft_timeout_config` | 2 s, "One moment." | A short sentence while the answer is late |
| `privacy.retention_days` | **you choose** | How long the service keeps a conversation (without a value: no limit) |

Replace `OWNER_CHOOSES_DAYS` with a number of days, and tell the visitors the same number. With
`privacy.apply_to_existing_conversations` (not set here) the new time also reaches old conversations.

Write the two sentences in the language of your agent. The prompt in `avatar.json` is only an example: keep yours
and add the sentence about `set_emotion`.

Not in the file, because it names your host: the list of hosts that may start a call
(`platform_settings.auth.allowlist`, entries with `hostname`). Set it in your pulled file or in the dashboard.

## How to send the settings

Install the ElevenLabs CLI, version 1.21.0 or later (`npm install -g @elevenlabs/cli`). Work in a directory
**outside this repository**: the CLI writes the ids of your agent and tools there. Put the API key into the
environment variable `ELEVENLABS_API_KEY` of your shell only; no file of the project needs it.

1. Pull first, so that you start from what is live, and keep a copy:

   ```sh
   elevenlabs agents init
   elevenlabs agents pull --agent <your agent>
   elevenlabs tools pull
   git init && git add . && git commit -m "as it is live"
   ```

2. Copy the values of `avatar.json` into the file in `agent_configs/` of that directory.
3. Create the tool once with `elevenlabs tools add set_emotion --type client --config-path <path to set_emotion.tool.json>`.
   If you have it already, compare it with the file instead. Then attach it to the agent: put its id into
   `conversation_config.agent.prompt.tool_ids` of your file, or choose it in the dashboard and pull again.
4. Compare: `git diff` shows exactly what will change.
5. Dry run: `elevenlabs agents push --dry-run`.
6. Push: `elevenlabs agents push`. **This changes the live agent at once, for every visitor.**

The dry run shows no differences and does not check the values. It only fails when somebody has changed the agent
outside the CLI. It does not see changes of call limits, privacy, authentication or tools, which have no versions;
a push overwrites them without a warning. Therefore pull again (`--update`) when your copy is not fresh. A change
of a tool reaches every agent that uses it.

## Sources

Read on 2026-12-25, without an account and without a call to the service.

- CLI: <https://elevenlabs.io/docs/eleven-agents/operate/cli> and <https://github.com/elevenlabs/cli>
- Versions, dry run: <https://elevenlabs.io/docs/eleven-agents/customization/agents-as-code/gitops>
- Field names of the agent: <https://elevenlabs.io/docs/eleven-agents/api-reference/agents/create>
- Field names of the tool: <https://elevenlabs.io/docs/eleven-agents/api-reference/tools/create>

**Not confirmed:** that the file for `tools add --config-path` is the tool object alone, as written here (the API
wraps it in `tool_config`). If the CLI refuses it, run `elevenlabs tools add set_emotion --type client` without the
file and copy the values into the file that the CLI writes.
