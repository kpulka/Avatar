# Putting the avatar on your page

For developers of a page on another origin. You need:

* **the address of the avatar**: a build of this app on a host with `https`, here `https://avatar.example/`;
* **your own ElevenLabs agent**. It must allow public connections. Its id is no secret, but every call is paid by its
  account, so set the [limits](#limits-in-the-elevenlabs-dashboard) first.

## The smallest page

`<iframe allow="microphone; autoplay">` with two parameters in the address, one listener and one button. Copy it and
change the two lines at the top of the script:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>A page with the avatar</title>
  </head>
  <body>
    <iframe id="avatar" title="Talking avatar" allow="microphone; autoplay" width="400" height="600"></iframe>
    <p><button id="call" disabled>Start</button> <span id="news" role="status">Loading…</span></p>

    <script>
      // On your page, write your own values into these two lines. As they are, they serve to try the page out.
      const AVATAR = new URL('./', location.href).href; // 'https://avatar.example/'
      const AGENT_ID = new URLSearchParams(location.search).get('agent_id') ?? ''; // 'agent_…'

      const frame = document.getElementById('avatar');
      const button = document.getElementById('call');
      const news = document.getElementById('news');
      const address = new URL(AVATAR);
      address.searchParams.set('agent_id', AGENT_ID);
      address.searchParams.set('parent_origin', location.origin);
      let phase = 'off';

      window.addEventListener('message', (event) => {
        // Only the avatar may speak here: check the window and the origin.
        if (event.source !== frame.contentWindow || event.origin !== address.origin) return;
        const { source, action, payload } = event.data ?? {};
        if (source !== 'avatar_widget') return;

        if (action === 'avatar:ready') {
          button.disabled = false;
          news.textContent = 'Ready';
        }
        if (action === 'avatar:phase') {
          phase = payload.phase;
          button.textContent = phase === 'off' ? 'Start' : 'End';
          if (phase !== 'off') news.textContent = phase;
        }
        if (action === 'avatar:conversation' && payload.state === 'ended') {
          // Here you can send payload.conversationId to your own server.
          news.textContent = `Ended by: ${payload.reason}, after ${payload.durationSec} s`;
        }
        if (action === 'avatar:error') news.textContent = `${payload.code}: ${payload.message}`;
      });

      button.addEventListener('click', () => {
        const type = phase === 'off' ? 'avatar:connect' : 'avatar:disconnect';
        frame.contentWindow.postMessage({ type }, address.origin);
      });

      frame.src = address.href; // last, so that no event is missed
    </script>
  </body>
</html>
```

The same file is `public/embed-example.html`. To try it as it is, on the origin of the avatar:

* `npm run dev`, then `http://localhost:5310/embed-example.html?agent_id=<your agent id>`;
* `npm run build` and `npm run preview`, then the same path on the port that the command prints.

These calls reach your real agent and cost money. Without `agent_id` the frame shows the avatar and its recorded demo.

## Parameters in the address of the frame

| Parameter | Example | Meaning |
|---|---|---|
| `agent_id` | `agent_…` | The agent that answers. **Required in a frame**: the agent of the build and one saved in the browser do not count there |
| `parent_origin` | `https://www.customer.example` | The origin of your page: scheme, host and port, no path. Several with commas. Without it a page of another origin gets no events and its commands are ignored, unless the build has a [list of parents](#if-you-host-the-avatar-yourself): then all pages of the list are trusted |
| `studio` | `1` | Opens the developer tools. Without it no visitor can open them in a frame. The agent cannot be changed there: only the address chooses it |

Encode the values, as `searchParams.set` does.

## Commands: your page to the avatar

`frame.contentWindow.postMessage({ type: '…' }, 'https://avatar.example')`

| `type` | Effect | Example |
|---|---|---|
| `avatar:connect` | Starts a call. Send it from a click and after `avatar:ready`; before that it does nothing | `{ type: 'avatar:connect' }` |
| `avatar:disconnect` | Ends the call | `{ type: 'avatar:disconnect' }` |
| `avatar:interrupt` | Stops what the avatar says now. The call goes on | `{ type: 'avatar:interrupt' }` |
| `avatar:say` | **A test sound, not a voice**: tones of about 2 s with moving lips and your text (at most 500 characters) as caption. To let the avatar speak, use the prompt of your agent | `{ type: 'avatar:say', text: 'Test' }` |

The visitor can start and end a call in the frame too, so follow the events and do not count your commands.

## Events: the avatar to your page

Every message is `{ source: 'avatar_widget', action, payload }`. Check `event.source` and `event.origin`, as the page above
does. Ignore actions and fields that you do not know: new ones can come without a new `version`.

| `action` | When | Example of `payload` |
|---|---|---|
| `avatar:ready` | Once, when the avatar can be seen | `{ version: 1, config: { agentId: 'agent_…', isIframe: true } }` |
| `avatar:phase` | The phase of the call changes: `mic-prompt`, `connecting`, `live`, `reconnecting`, `off` | `{ phase: 'live' }` |
| `avatar:conversation` | A conversation begins | `{ state: 'started', conversationId: 'conv_…' }` |
| `avatar:conversation` | It ends | `{ state: 'ended', conversationId: 'conv_…', reason: 'visitor', durationSec: 42.5 }` |
| `avatar:transcript` | A text of the visitor or of the avatar. After an interruption the avatar's text can come again, shortened to what was said | `{ speaker: 'user', text: 'Hello' }` or `speaker: 'agent'` |
| `avatar:error` | A call failed, or the avatar could not be loaded | `{ code: 'mic-denied', message: 'Your browser …', error: 'mic-denied' }` |
| `avatar:state_change` | Older, shorter form of the phase: `idle`, `thinking`, `listening`, `speaking` | `{ state: 'speaking' }` |

**Conversations.** One conversation is one greeting of the service, and the service bills and stores each one. Every
`started` has exactly one `ended` with the same id. After a lost connection the avatar calls again, and that is a new
conversation with a new id. `conversationId` is `null` when the service sent none. `durationSec` runs from the greeting
to the end. A call that was never answered has no `started`, only an `avatar:error`.

`reason` says who ended it: `visitor` (the button in the frame), `host` (your `avatar:disconnect`), `agent` (the agent
or the service, also at its time limit), `connection-lost`, or a code of the next table.

| `code` | Meaning |
|---|---|
| `mic-denied` | The visitor or the browser does not allow the microphone. Often `allow="microphone"` is missing |
| `mic-missing` | No microphone could be opened, or the browser refuses sound |
| `unreachable` | The service did not answer in time, or a lost connection did not come back |
| `rejected` | The service refused the call, for example because of a wrong id, an agent that is not public or a host that is not allowed. Or `agent_id` is missing |
| `no-calls-left` | The credits, the calls of the day or the calls at the same time of the agent are used up |
| `sound-lost` | The browser stopped the sound of the page for 20 s |
| `avatar-missing` | The 3D file could not be loaded. The frame offers "Try again"; `avatar:ready` follows when that works |

`message` is an English sentence for the visitor, and the frame shows it already. `error` is the field of older versions.

If you remove the frame or leave the page during a call, the call ends, but no `ended` arrives. Send
`avatar:disconnect` first and wait for `ended` when you need the length.

## If you host the avatar yourself

* **Fix the parents at build time**: `VITE_EMBED_ORIGINS=https://www.customer.example,https://shop.example npm run build`.
  Then only pages of these origins get events and send commands. `parent_origin` can narrow the list, not widen it;
  without it the whole list counts. When nothing of it is in the list, or the list cannot be read, the frame trusts
  nobody. The list does not stop a foreign page from showing the frame. For that you need the next point.
* **Send the header** `Content-Security-Policy: frame-ancestors https://www.customer.example` with the page of the
  avatar. Browsers ignore `frame-ancestors` in a `<meta>` tag, so the build cannot do it, and GitHub Pages cannot send
  headers. Send no `X-Frame-Options`.
* `npm run build:public` makes a build without any agent id. Use it when strangers can open the address.
* Use `https`. Without it browsers give no microphone (except on `localhost`).

## Limits in the ElevenLabs dashboard

Whoever knows the agent id can call the agent, also without this page. Only the service can protect your account:

* **allowed hosts**: the call comes from the frame, so enter the host of the **avatar** (`avatar.example`), not yours;
* **longest call**, **calls per day** and **calls at the same time**;
* **storage time** of texts and sound. Without a value the service keeps them without a limit.

`agent_configs/README.md` has values to begin with.

## Your own voice, language and prompt

All of that is in your agent: voice, language, model, prompt, first message and knowledge. The frame needs nothing for it.
The sound format must be `pcm_16000` for the microphone. With the client tool `set_emotion` the agent chooses the
expression of the face ([docs/2](2-elevenlabs-wss-integration.md#set_emotion)). The texts of the frame itself are English.

## What data goes where

| Data | To | |
|---|---|---|
| Sound of the microphone, during a call | ElevenLabs, straight from the browser | The frame says so before the call. Say it in your privacy notice too |
| Texts, conversation id, length, errors | Your page, by `postMessage` | Nobody else: only the direct parent with a trusted origin |
| Settings such as volume and theme | The browser of the visitor | |

The avatar sends nothing to its own host except requests for its files; their log contains the address of the frame, and
with it the agent id. A conversation id leads to the stored conversation: treat it like personal data.

## Common mistakes

| What you see | Reason |
|---|---|
| Only "Play demo", no "Start conversation" | `agent_id` is missing or empty. The console of the frame says so |
| No event arrives | `parent_origin` is missing (a build with a list of parents does not need it), is not in that list, or is not exactly your origin: `http` or `https`, `www.`, port. The console of the frame says so |
| `mic-denied` without a question | `allow="microphone; autoplay"` is missing, or your page sends the header `Permissions-Policy: microphone=()` |
| The phase stays `mic-prompt` | The browser waits for the visitor, or `avatar:connect` did not come from a click and the sound is locked |
| `rejected` at once | The agent is not public, or the host of the avatar is not among its allowed hosts |
| The frame stays empty | Your own `Content-Security-Policy` needs `frame-src https://avatar.example`, or `frame-ancestors` does not name you. A `sandbox` needs `allow-scripts allow-same-origin` |
