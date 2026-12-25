# Security policy

## Supported versions and scope

Security reports are welcome for the v1.x client application and this repository.
The live ElevenLabs agent is managed by its owner and is outside its scope.
`agent_configs/` states the settings that the app expects; it changes nothing by itself.

## Reporting a vulnerability

Please use GitHub private vulnerability reporting for this repository's security
issues. Include the affected version, impact, and enough detail for the maintainer to
investigate. Do not disclose credentials or sensitive details in a public issue.
Use the same private channel to report abuse of a public agent or its quota.

## Credentials and public agents

An ElevenLabs public agent ID is public by design. It can be supplied in Settings or
through `?agent_id=`; it is not an API credential. An exposed agent can nevertheless
consume usage quota. The owner should restrict allowed domains and usage quotas in
the ElevenLabs dashboard.

The app ships a default public agent ID in `src/audio/agent-config.ts`. Everybody who
opens a deployed copy and sets no other ID talks to that agent, and its owner pays. Whoever deploys the app
should set their own agent ID there, and set allowed domains and limits for it in the
ElevenLabs dashboard first.

`npm run build:public` builds a page without any agent ID. Use it for every copy that strangers can open, and
publish it only on a host where the normal build was never served: browsers of earlier visitors keep the old
agent ID in their settings.

API keys must never be stored in this repository or shipped to the client. Keep them
server-side and use a server-generated signed URL when authenticated access is
required. Never commit environment files, private keys, or credentials.

## Recorded calls

The Studio can write down one call for tests (tab "Session"). The recorder is off after every start of the page. It is
missing in the public build and inside a frame. The file stays in the memory of the page until somebody saves it, and
the app sends it nowhere.

The file contains **what the visitor and the avatar said, as text**. It never contains the sound of the microphone.
Ids, addresses with parameters and everything that looks like a key are replaced, and unknown fields are kept only as
type and length ([docs/2](docs/2-elevenlabs-wss-integration.md#recording-a-call)). That is a filter, not a proof: a
name or a phone number that somebody has said stays in the text. Read a file before you give it to anybody, and never
commit a recording of a real person. `.gitignore` leaves out `*.avatar-session.jsonl`.

## Embedding

The guide for customers is [docs/8-embedding.md](docs/8-embedding.md). The rules of the frame:

- **The owner does not pay for strangers.** In a frame only `?agent_id=` names the agent. The agent of the build and one
  saved in the browser do not count, and without the parameter no microphone and no connection is opened. That is a
  rule of this page, no protection of the agent: who knows its id can call it. Allowed domains and limits in the
  ElevenLabs dashboard are the protection.
- **No Studio** in a frame, unless its address has `?studio=1`.
- **Inbound messages** count only from the direct parent and from a trusted origin. Messages cannot change the agent,
  and the document referrer does not grant trust.
- **Trusted origins** come from `?parent_origin=` (comma-separated); without it only the own origin is trusted. Anybody
  can write that address. A build with `VITE_EMBED_ORIGINS` (comma-separated) has a fixed list: the address can narrow
  it and never widen it. When nothing is left, or the list cannot be read, the frame trusts nobody, not even its own
  origin.
- **Outbound messages** contain what was said and the id of the conversation. They target trusted origins; after a
  trusted message, replies target its exact origin. The id is never written to the console.
- `?allow_any_origin=1` works only in development builds without a fixed list, and still requires the direct parent.
- The list does not decide who may show the frame. That takes the response header
  `Content-Security-Policy: frame-ancestors`, which the host has to send: browsers ignore it in the `<meta>` tag of the
  build.
