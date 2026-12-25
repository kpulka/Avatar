# 2. ElevenLabs integration: ElevenAgents (Mode A) and TTS WebSocket (Mode B)

ElevenLabs offers two ways to power the avatar's speech. Both deliver the **character alignment** needed for lip-sync.

| | Mode A — ElevenAgents | Mode B — own pipeline (TTS WSS) |
| :--- | :--- | :--- |
| What the server does | STT + LLM + TTS + turn-taking + **barge-in detection** + VAD | TTS only (text → audio + alignment) |
| What we write | rendering, audio playback, lip-sync, UI | everything from Mode A **plus** STT, VAD, LLM, interruption logic |
| When | **PoC and MVP** | Phase 2 (full control: own LLM, tools, costs) |

---

## 🅰️ Mode A — ElevenAgents

### What the agent does for us

The agent is a complete conversation loop on the ElevenLabs side: it recognizes the user's speech (ASR), generates a response (the LLM from the configuration), synthesizes the voice (TTS), decides when to speak (**turn-taking**), and **itself detects when the user talks over it** — it stops the generation and sends an `interruption` event. The client implements no AI at all.

### Configuration (dashboard / CLI)

In the ElevenLabs dashboard (Agents section) we configure:
* **System prompt** (personality, style, language),
* **Voice** (5k+ voices; for Polish — a multilingual voice),
* **LLM model** (built-in models or a custom LLM endpoint),
* **Advanced → client_events**: enable the events used by the client (including `agent_response_metadata` if we want emotions — [docs/6](6-opensource-analysis-and-future.md)). `agent_response_complete` is optional: with it the client knows the end of an answer also when the agent sends no `is_final` ([below](#which-audio-is-dropped)).

What the page needs from these settings (sound formats, client events, limits, the waiting and the end sentence, storage time, the tool `set_emotion`, and a voice and a model that suit the free plan) is in [`agent_configs/`](../agent_configs/README.md), and a test compares it with the code. The owner copies it into a pulled agent with the ElevenLabs CLI. The real prompt is not versioned here.

### Endpoint and authorization

```
wss://api.elevenlabs.io/v1/convai/conversation?agent_id={agent_id}
```

* **Public agent (PoC)**: an `agent_id` in the URL is enough — zero secrets in the browser. **Everybody who knows the id can talk to the agent and use its tools.** So a public agent gets no tool that reads or changes private data (mail, calendar, notes, webhooks to your own computer). An assistant with such tools needs `enable_auth` and never belongs into this page.
* **Private agent (MVP)**: the client fetches a signed URL from **our backend**:
  ```
  GET https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id={agent_id}
  Header: xi-api-key: <key — server only>
  → { "signed_url": "wss://...&token=..." }
  ```
  The API key **never** reaches the browser. The backend can add its own user authorization in the same place.

### SDK vs raw WSS — an important decision

| | SDK (`@elevenlabs/client`) | Raw WebSocket |
| :--- | :--- | :--- |
| Mic, ping/pong, reconnect | free | we write it (~50 lines) |
| Audio playback | **the SDK plays it itself** (WebRTC by default) | **we schedule it** on `AudioContext.currentTime` |
| Lip-sync | `onAudioAlignment` callback (wall clock — drift possible) | alignment + audio from the **same event** on one time axis — **ideal synchronization** |

**Decision for the avatar: raw WSS.** Lip-sync with the sound is a core feature — audio and visemes must share one time axis. We use the SDK for testing the agent and as a reference point.

### Protocol — client → server

```jsonc
// 1. Start the conversation: the first message after the WSS opens, and nothing but the type
{ "type": "conversation_initiation_client_data" }

// 2. Continuous microphone streams (base64 PCM 16 kHz mono)
{ "user_audio_chunk": "<base64>" }

// 3. Reply to a ping, at once (keeps the connection alive)
{ "type": "pong", "event_id": 123 }

// 4. Context without interrupting the agent (optional, a message of its own; the app does not send it yet)
{ "type": "contextual_update", "text": "User switched to pricing tab" }

// 5. Client tool result (see "set_emotion" below). An unknown tool or wrong arguments: is_error true, and the reason as result
{ "type": "client_tool_result", "tool_call_id": "...", "result": "ok", "is_error": false }
```

### Protocol — server → client (events we care about)

| Event | Payload | How we use it |
| :--- | :--- | :--- |
| `conversation_initiation_metadata` | including `agent_output_audio_format` (`pcm_<rate>` or `ulaw_<rate>`), `user_input_audio_format: "pcm_16000"` | `conversation_id` goes to an embedding page ([docs/8](8-embedding.md)), never to the console; we set the output format at startup (do not hardcode!) and decode mu-law, which telephone agents use (`src/audio/ulaw.ts`). The microphone always sends 16 kHz PCM; an agent that expects something else gives a warning in the console |
| `audio` | `event_id`, `audio_base_64` (may be missing in the last chunk), `is_final` (last chunk of this answer) + **`alignment`**: `chars[]`, `char_start_times_ms[]`, `char_durations_ms[]` | **core**: playback + viseme scheduler |
| `interruption` | `event_id`: audio with a lower id belongs to the interrupted answer. There is no reason in it | stop audio, face relaxation, cancel the queue ([docs/4](4-audio-and-barge-in.md)), drop late audio ([below](#which-audio-is-dropped)) |
| `agent_response_complete` | nothing. Optional event, must be switched on in the agent | the whole answer has been sent |
| `agent_response_correction` | shortened text after an interruption | goes only to an embedding page ([docs/4](4-audio-and-barge-in.md#what-agent_response_correction-does-and-does-not-do)) |
| `user_transcript` / `agent_response` | transcripts | UI/subtitles, TTFB telemetry |
| `vad_score` | 0–1 | not used: whose turn it is follows from the sound and the texts |
| `client_tool_call` | `tool_name`, `tool_call_id`, `parameters`, `expects_response` | the tool runs and the agent gets its result; an unknown tool gets an error as its answer, because the agent waits (nothing when `expects_response` is `false`). A result that comes after a reconnect is thrown away. [`set_emotion`](#set_emotion) is the only tool so far |
| `ping` | `event_id`, `ping_ms` (the delay that the server has measured, not a wish to wait) | reply with `pong` at once (keeps the WSS alive) |

```jsonc
// Example audio event (abridged)
{ "type": "audio",
  "audio_event": {
    "audio_base_64": "SUQz//...",
    "event_id": 12,
    "is_final": false,
    "alignment": {
      "chars": ["H", "e", "l", "l", "o"],
      "char_start_times_ms": [0, 50, 80, 120, 160],
      "char_durations_ms": [50, 30, 40, 40, 60]
    } } }
```

**Note:** the alignment refers to the **normalized text** (numbers → words, abbreviations expanded). `chars` may not match the agent's prompt 1:1 — we map only on the characters from the alignment, never on the original text.

### Client: minimal handling skeleton

The complete version is `src/audio/raw-wss-client.ts` (socket), `src/audio/elevenlabs-backend.ts` (messages and formats) and `src/features/voice-session.ts` (what the messages do).

```javascript
const ws = new WebSocket(`wss://api.elevenlabs.io/v1/convai/conversation?agent_id=${agentId}`);
let firstValidEventId = 0; // audio with a lower id belongs to an interrupted answer
let playback = speechOutput.claim('live'); // in the click: browsers allow sound only then

ws.onopen = () => ws.send(JSON.stringify({ type: 'conversation_initiation_client_data' }));
// + start the microphone: mic → 16 kHz → base64 → { user_audio_chunk }

ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  switch (msg.type) {
    case 'audio': {
      const { audio_base_64, event_id, alignment } = msg.audio_event;
      if (event_id < firstValidEventId || !audio_base_64) break;
      if (!playback.active) playback = speechOutput.claim('live'); // after an interruption, or when somebody else has spoken
      playback.play(base64ToPcmBytes(audio_base_64), sampleRate, { alignment }); // sound and mouth on one clock, docs/3+4
      break;
    }
    case 'interruption':
      firstValidEventId = Math.max(firstValidEventId, msg.interruption_event.event_id);
      playback.cancel('user_interrupted'); // stops the sound and eases the face back, docs/4
      break;
    case 'ping':
      ws.send(JSON.stringify({ type: 'pong', event_id: msg.ping_event.event_id }));
      break;
    // client_tool_call → always an answer; user_transcript, agent_response → UI
  }
};
```

### When the connection closes

A reconnect is a new conversation, and the owner of the agent pays for it. `RawWssClient` therefore looks at the close code:

| Close code | Then |
| :--- | :--- |
| 1000 after the metadata of this connection | the agent has ended the call: no reconnect, the microphone is released, the last sentence is heard to its end |
| any code after the metadata, when the close message names the longest duration ("time limit", "max duration") | the same, and the page says that the time limit was reached. The words are an assumption: nobody has recorded the real message. With other words and code 1000 the page only says that the conversation has ended |
| any code, when the close message names used up credits or calls ("quota", "credits", "daily call limit") | the error `no-calls-left`, no reconnect: the next attempt would be refused too |
| 1008 and 3000–4999 | the agent has rejected the connection: the error `rejected`, no reconnect. Seen on 2026-12-25: 3000 "This agent requires authorization to access." and 3000 "Access denied. Your domain is not authorized to connect to this agent." |
| everything else, also 1000 before the metadata | reconnect after 1, 2, 4, 8 and 16 s, then the error `unreachable` |

The five attempts are given back only after a connection that was live for at least 10 s. The metadata alone gives nothing back; otherwise a server that greets and drops would be called forever. A new call by the visitor always starts with all five attempts and with the microphone on.

While the connection is lost, sound that has arrived is heard to its end, the mute stays, and the microphone sends nothing before the new greeting.

### Limits and the end of an answer

`VoiceSession` (`src/features/voice-session.ts`) does not wait for ever. The first two limits end the call with the error `unreachable`:

| Wait | Limit |
| :--- | :--- |
| for the microphone, while the browser asks the visitor | none, "End conversation" is the way out |
| from the open microphone to the metadata, also when the first connection is tried again | 8 s |
| from a lost connection to the metadata of the new one | 35 s: the five pauses take 31 s |
| from the last word of the visitor to the sound of the answer | 12 s, then the page says that it still waits (`slow`). The call goes on, because a tool of the agent may be slow |
| for sound that the browser has stopped | 20 s, then the error `sound-lost` ([docs/4](4-audio-and-barge-in.md#when-the-browser-stops-the-sound)) |

The 12 s begin again with a text of the agent, a new question and a finished client tool. While a client tool runs they do not count. A packet without sound and a corrected text are no sign of the answer.

A reconnect is a new conversation for the agent too. For 6 s after the new metadata the page says that the avatar may have forgotten what was said.

An answer is over when everything was **heard** (not only sent to the sound card) and its end was seen: `is_final` or `agent_response_complete`. Not every agent sends one of them, so 300 ms without a chunk after the last sound count as the end too.

### Which audio is dropped

After an interruption chunks of the old answer can still arrive. `VoiceSession` decides for each chunk whether it may be heard. The server marks its own interruptions with an event id. It does not know about the "Skip" button and goes on sending, so after the button the client drops the rest of the answer until it sees its end (a *skip*). It never compares ids for a skip, because the protocol does not say which ids belong to one answer.

| Event | Effect |
| :--- | :--- |
| metadata | the ids start again with each conversation, a skip ends |
| `audio` with an id lower than the one of the last interruption | dropped. An equal id is live |
| `audio` during a skip | dropped. `is_final` ends the skip, so do 2 s without a chunk |
| other `audio` | played |
| `audio` without samples | never played; only its `is_final` counts |
| somebody else speaks (a sample, a comparison) | like the "Skip" button |
| `interruption` | the sound stops, its id becomes the lowest valid one, a skip ends |
| `agent_response_complete`, `user_transcript` | a skip ends |
| `agent_response` | nothing: the text of a skipped answer can arrive late ([below](#which-text-belongs-to-which-answer)) |
| the "Skip" button | the sound stops. A skip begins when the end of the answer was not seen yet; otherwise the next answer plays at once |
| the end of the call | a skip ends |

### Which text belongs to which answer

A text names no answer, and no document says that its id does. `VoiceSession` goes by the order: the first text belongs to the first answer. Usually the text comes before or with its sound, and nothing else is needed. The text is used for the captions of an answer without letters and for the expression of the face.

* A text belongs to the **oldest answer that has none**; without one it waits for the next answer.
* **Doubt.** An answer was cut or skipped before its text came, or the visitor asked something else, or the server interrupted an answer of which neither sound nor text had come. Nobody knows whether that text still comes. So the next text is dropped (it is no sign of the answer that is due either), and the next answer has a caption only when one more text comes before its first sound. `agent_response_correction` replaces the text of the interrupted answer, so no doubt is left then.
* **The doubt ends** with the end of that next answer, whatever came or did not come. So a cut costs the captions of at most one answer. The last text that came in doubt is kept for the answer after it, in case that one gets no other.
* A question drops the texts that wait for their sound: those answers were only text.

The price: when the text of a cut answer comes later than the whole next answer, or the agent sends its texts after the end of the sound, a caption can be that of a neighbour until the visitor speaks. `tests/answer-texts.test.ts` plays every order of texts, sounds and ends of three answers with a cut at each point.

An end marker after a dropped text counts as the end of an answer that was only text: a choice of `set_emotion` that waits is dropped.

### Recording a call

The rules above follow the documents and a scripted server. One recorded call of the real agent can test them. The recorder (`src/audio/session-recorder.ts`) is in the Studio, tab "Session": switch on "Record the next conversation", talk, press "Save recording". It is off after every start of the page, and it is missing in the public build and inside a frame. It stops after 30 minutes or 50 MB. Nothing is sent anywhere.

The file is JSON Lines. The first line is the header:

```jsonc
{ "format": "avatar-session", "version": 1,
  "startedAt": "2026-12",      // year and month only: the exact time would lead to the visitor in the history of the service
  "client": "avatar-webgl",
  "agentSound": "left-out" }   // or "kept"
```

Every other line has `t` (milliseconds since the call began, one clock for all connections), `n` (number of the connection, from 1) and `dir`:

| `dir` | Fields | Meaning |
| :--- | :--- | :--- |
| `in` | `msg` | a message of the server, cleaned as described below |
| `out` | `type`, `bytes` | a message of the client: its type and its size, nothing else. The sound of the microphone does not even reach the recorder |
| `socket` | `event`: `connecting`, `open`, `error`, `close` (`code`, `reason`) or `end` (`by`) | the steps of the connection. `reason` is a kind: `none`, `limit`, `refused`, `timeout`, `other`. `by`: `agent`, `rejected`, `unreachable`, or `page` when the visitor or a limit of the app has ended the call |
| `recorder` | `event`: `stopped`, `reason`: `switch`, `time` or `size` | the recording has ended before the call |

What is kept of a message:

* **Known fields** as they came: the texts, event ids, letters and their times, the audio formats, the markers. The list is `src/audio/session-recorder.ts#MESSAGE`.
* **Everything else**, also the arguments of a tool, only as type and length: `{ "left_out": "string", "length": 12 }`. The name of the field stays, so a new field is noticed. A field that is worth more gets a place in the list.
* **The sound of the agent** as `{ "left_out": "sound", "bytes": 16000, "format": "pcm_16000" }`, or as base64 when "Leave out the sound of the agent" is off.
* **Ids of the agent, the conversation and a tool call, addresses with parameters and everything that looks like a key** become `REDACTED`, also inside a text, in JSON and in quotes. After a name like `password:` everything up to the next space goes, or the whole value in quotes. An id with fewer than 8 characters goes only as a whole word. An id is also found where it stood before the server named it.
* **In the letters** they become `*`, because each letter has its time. All chunks of a call are read as one text for this, for each field and once more for all fields together, so a key over the border of two chunks is found, also when each chunk has its letters in another field. That is possible only when the recording has stopped; the letters wait in the memory of the page until then, and there is no file yet.

The filter does not know names, phone numbers, a password in a usual sentence ("the password is rose"), a key that is spelled aloud, or one that is spread over two texts. **Read the file before you give it to anybody.** `.gitignore` leaves out `*.avatar-session.jsonl`; only recordings of the scripted agent are committed.

`tests/helpers/session-player.ts` plays a file: a false socket gives the messages, at their times, to the real client. `tests/session-replay.test.ts` proves that the same events come out. Without the sound the player uses silence of the same length: times, borders of answers, texts and states are the same; only the sound and the mouth values that follow its loudness differ. "Skip" and "Mute" are not in the file, because the server never hears of them.

**What the first recording of the real agent must answer:**

1. How long is a chunk, and how fast do the chunks come?
2. How well do the times of the letters fit the sound of each chunk?
3. Do the letters hold the written or the spoken form ("$5" or "five dollars")? Is `normalized_alignment` there?
4. What does `event_id` mean: which ids belong to one answer?
5. Do `vad_score` and `is_final` come?
6. How long does it take from the last word of the visitor to the first sound?
7. Does `agent_response` come before the first sound of its answer? Does it come for an answer that was interrupted or skipped, also when no sound had been sent, and before or after `agent_response_correction`? Does it have an id that the chunks of its answer have too? If the text of a cut answer never comes, the next answer has no caption when the agent sends no letters; an id would repair that.
8. Does `agent_response_complete` come after a tool call, before the answer that follows it?
9. With which code and message does the service close a call at its time limit? The file keeps only the kind of the reason, so look at the frame in the network tab of the browser.

### set_emotion

The agent can choose the expression of the avatar with the client tool `set_emotion` (`src/features/client-tools.ts`).

| | |
| :--- | :--- |
| Argument | `emotion`: `neutral`, `happy`, `surprised` or `focused` |
| Answer | `ok`; for anything else an error that lists the four values |
| Effect | the expression belongs to the answer that is being received, or to the next one when the call comes between two answers. It begins with the first sound of that answer that is heard and stays. When nobody hears that answer, because it was interrupted or only text, the choice is dropped with it. The words of the answer do not change it until the visitor has spoken again or a new call begins |

**The owner of the agent has to register it**: a tool of the type "client" with this name, this argument and "wait for response" (`agent_configs/set_emotion.tool.json`, [how to send it](../agent_configs/README.md#how-to-send-the-settings)), and one sentence in the prompt that says when to use it. Without that the agent never calls it, and the expression follows the words as before.

---

## 🅱️ Mode B — TTS WebSocket `stream-input` (Phase 2)

Endpoint for standalone real-time TTS (e.g. when the brain is our own LLM):

```
wss://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream-input?model_id=eleven_flash_v2_5
```

* **Model**: `eleven_flash_v2_5` (recommended for low TTFB) or `eleven_multilingual_v2` (quality). **Note:** this endpoint **does not support `eleven_v3`** — for v3 there is a separate Text-to-Dialogue WSS.
* **Auth**: `xi-api-key` in the header or in the first message (BOS). In the browser = exposing the key → **only through our own proxy** in production.

### Messages

```jsonc
// BOS — generation parameters
{ "text": " ",
  "voice_settings": { "stability": 0.5, "similarity_boost": 0.8 },
  "generation_config": { "chunk_length_schedule": [120, 160, 250, 290] } }

// Text fragments (e.g. streaming from an LLM)
{ "text": "Hello world, how can I help you today? " }
{ "text": "Last sentence.", "flush": true }   // flush=true forces generation of the rest of the buffer

// EOS — close the stream
{ "text": "" }
```

* `chunk_length_schedule`: number of characters buffered before the next batch is generated. Small first values = faster TTFB, larger later ones = better prosody. The default `[120,160,250,290]` makes sense; at the end of a turn **always `flush: true`**.
* **Keep-alive**: 20 s of inactivity closes the connection; sending `" "` (a single space) keeps it open. `""` closes it.
* **Response**: JSON messages with `audio` (base64; mp3 by default — for gapless set `output_format=pcm_44100` in the URL), `isFinal` and `normalizedAlignment` (`char_start_times_ms`, `chars_durations_ms`, `chars`) — the same data shape as in Mode A, so the viseme scheduler is shared.

### Mode B also means (outside the scope of this document)

Our own: microphone capture and resampling, STT (e.g. ElevenLabs Scribe realtime), VAD (e.g. Silero WASM), an LLM with tool calling, interruption detection and handling. Helper frameworks: **Speech Engine (ElevenLabs)**, Multi-Context WSS, Pipecat, LiveKit Agents. This is a deliberate reserve for Phase 2 — Mode A delivers all of these elements ready-made.

---

## 🔗 Client-side pipelines (shared by both modes)

```
        WSS message (audio + alignment)
                     │
       ┌─────────────┴─────────────┐
       ▼                           ▼
[ PCM → AudioBuffer ]     [ alignment → Viseme Scheduler ]
 AudioEngine               (char → ARKit mapping, docs/3)
 (queue on ctx.time)                │
       │                              ▼
       └──────────► FaceController ◄───────┘
              (sole owner of morph targets, docs/4)
```

Both pipelines **must** schedule on the same time axis (`AudioContext.currentTime`) and honor the same `epoch` — otherwise interruptions will desynchronize the sound and the facial expression (details and pitfalls: [docs/4](4-audio-and-barge-in.md)).
