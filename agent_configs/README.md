# What the avatar needs from its agent

These two files say which settings of the ElevenLabs agent the page relies on. `tests/agent-as-code.test.ts`
compares them with the code. Nothing here is sent anywhere by itself: only the owner of the agent does that.

| File | Content |
| --- | --- |
| `avatar.json` | Part of an agent config: voice, models, sound formats, client events, limits, sentences, storage time |
| `set_emotion.tool.json` | The client tool of `src/features/client-tools.ts` |

`avatar.json` is **not a whole agent**. Language, first message and your own prompt are not in it. Never push it as it
is; copy its values into the file that you have pulled.

## Never connect a private assistant

The id of the agent is public: it stands in the code and in every page that uses it. Everybody who knows it can talk to
the agent, and the agent runs its tools for them. So the agent of the avatar

- has no tool besides `set_emotion` and "end call": no mail, calendar, notes or webhook to your own computer;
- accepts calls only from your hosts (`auth.allowlist`) and refuses calls without an origin (`auth.require_origin_header`).
  A script can invent an origin, so this only keeps honest pages out. The limits below are the real ceiling.

An assistant with private tools is another agent, with `auth.enable_auth` on.

## Values

The values suit the **free plan** of ElevenLabs: 15 minutes a month, taken from 10,000 credits that all products share.
The last column is for a paid plan and a page with visitors.

| Setting | Value | What it does | Paid plan |
| --- | --- | --- | --- |
| `tts.voice_id` | Eddie, an "Infinity" voice | See "The voice" | any voice |
| `tts.model_id` | `eleven_flash_v2` | English only. Its letter times fit the sound of every packet, so the lips are exact. All voice models cost the same inside a call | the same |
| `tts.agent_output_audio_format` | `pcm_16000` | The speech API gives 44.1 kHz only from the plan Pro on; for agents nothing is said | the same |
| `prompt.llm` | `gpt-6-luna` | About $0.001 a minute; the default of the service, Gemini 3.5 Flash, about $0.02. The minute itself costs $0.08 | the same |
| `prompt.backup_llm_config` | two other cheap models | Without it the service may choose an expensive one | the same |
| `turn.speculative_turn` | false | Answers that begin early and are thrown away cost credits | true, if speed counts more |
| `call_limits.daily_limit` | 5 | After 5 calls on one day nobody can start a call | 50 |
| `call_limits.agent_concurrency_limit` | 1 | A second visitor at the same time does not get through | 2 |
| `call_limits.bursting_enabled` | false | No extra calls above the plan at double price | the same |
| `conversation.max_duration_seconds` | 120 | A call ends after 2 minutes, so a month has about 7 full calls | 180 |
| `agent.max_conversation_duration_message` | a sentence | The agent says it when the time is over | the same |
| `turn.silence_end_call_timeout` | 30 | A call ends after 30 s in which the visitor says nothing | 60 |
| `turn.soft_timeout_config` | 2 s, "One moment." | A short sentence while the answer is late | the same |
| `privacy.retention_days` | **you choose** | How long the service keeps a conversation (without a value: no limit) | the same |

When the credits or the calls of the day are used up, the page says "This voice agent has no calls left at the moment"
and does not call again. "Play demo" always works, because it needs no agent.

The free plan allows no commercial use, and published sound has to name ElevenLabs.

### The voice

The service gives a new agent the voice "Eric" when nobody chooses one. It is a "Default" voice, and **all Default
voices end on 31 December 2026**. "Eddie" (`l7kNoIfnJKPg7779LI2t`) is the replacement that ElevenLabs names for it.

**Not confirmed:** that a free account may use an Infinity voice in an agent. ElevenLabs writes that voices of the Voice
Library are not available to free accounts through the API, and does not say whether this holds for Infinity voices in
agents. If the voice is refused, make an own one: "Voice Design" in the dashboard, from a description such as "a friendly
young man, warm, calm, clear English". It takes one of the 3 free places and a few credits. Do not copy the voice of
a real person.

**Voice model and lips**, measured on 2026-12-25 in three short calls: with `eleven_v4_turbo`, the default of the service,
the voice is livelier, but the first packets of an answer have no letter times, and the later times do not count from the
start of their packet. The lips are then up to about 0.3 s late. An agent in another language than English cannot use
`eleven_flash_v2`; take `eleven_flash_v2_5` and measure. Details: `.planning/notes/letter-times-by-voice-model.md`.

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
- Default voices and their replacements: <https://elevenlabs.io/docs/help-center/product/voices/my-voices/what-are-default-voices>
- Free plan: <https://elevenlabs.io/pricing/agents> and <https://elevenlabs.io/docs/overview/capabilities/voices>
- Price of the models: the calculator of the service, for a prompt of 700 letters
- Field names of the tool: <https://elevenlabs.io/docs/eleven-agents/api-reference/tools/create>

**Not confirmed:** that the file for `tools add --config-path` is the tool object alone, as written here (the API
wraps it in `tool_config`). If the CLI refuses it, run `elevenlabs tools add set_emotion --type client` without the
file and copy the values into the file that the CLI writes.
