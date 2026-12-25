# 9. Where the app can go next

Written 2026-12-25, after the milestones v1.3 and v1.4. This document helps the owner to choose. It is not a plan: tasks live in `.planning/`. Prices and dates were read on the day of writing; check them before you decide. Evidence: `.planning/research/v1.3/` and `.planning/research/v1.4/`.

## The short answer

1. **First choose: showcase or product.** Almost every other question depends on it.
2. **As a showcase the app is nearly done.** What is left is a public address, a look that you like, and one recorded real conversation.
3. **As a product its strength is control, not price.** The face is drawn in the visitor's browser. No video of a person leaves a server, the voice service can be exchanged, and the picture costs nothing per minute. The voice costs about $0.08 per minute whatever we do inside ElevenLabs.
4. **The best next investment is one narrow use with one real customer**, not another engine. Language practice, a guide on a product page or a reception desk fit what the app does well.
5. **Do not start with** an own language model, a new renderer or a second avatar format. Each has a clear moment when it becomes right; the table "When to change your mind" names it.

## What the app is good at today

| Strength | Why it matters |
|---|---|
| Lips from the letter times of the voice service | Exact, no graphics server, about 1.2 ms of computing per frame |
| One owner of the sound and one of the conversation | A new voice service is one file and one line |
| The mouth takes 52 standard weights (ARKit) | Neural face models and new kinds of heads use the same 52 numbers |
| Runs as a static page | Any web space can host it; the demo needs no service at all |
| Honest states and errors, checked by browser probes | Changes can be made quickly without fear |

And what it is not: it has no server, no user accounts, no memory between conversations, one avatar, an English interface.

## Direction A: showcase

For whom: recruiters, clients of the author, a conference talk. Goal: in 60 seconds somebody understands what is special here.

| Step | Effort | Needs |
|---|---|---|
| Put the public build on a fresh address (`npm run build:public`) | half a day | owner: address, plan 18-05 |
| Choose the look: skin, framing, eyes, breathing are ready on their own branch | an hour | owner: taste |
| Use the small avatar file: 2.4 instead of 12 MB | half a day | owner: a rule in the security policy or an own decoder |
| A page "How it works" that shows letters, mouth shapes and the sound curve live | 2 to 3 days | uses the data the Studio has already |
| A film of 30 seconds for people who do not click | half a day | |

The page "How it works" is the piece with the best effect: no other demo shows the inside of lip movement, and all of the data is there.

## Direction B: a component for other people's pages

For whom: agencies and companies that have an ElevenLabs agent and want a face for it. Since v1.4 a guide, events and rules for the frame exist (`docs/8-embedding.md`).

| Step | Effort | Why |
|---|---|---|
| Signed addresses for private agents: one small server function (ROB-03) | 1 to 2 days | the agent id is public today, the limit in the dashboard is the only protection |
| Theme, background and avatar by configuration of the customer | 2 to 3 days | today only in the Studio, per browser |
| Interface and lip rules by language | 2 days, and 1 to 2 days for each language | Polish letter rules exist already |
| Several avatars: description file for each, framing and mouth values per face | about a week with the second avatar in hand | one avatar cannot serve many brands |
| Package on npm, version numbers, list of changes | 1 to 2 days | customers need a promise about changes |

Price idea: sell the set-up and a yearly licence, not minutes. The minutes are paid by the customer to the voice service. Services that deliver a finished video face list about $0.01 per minute for the face, so "cheaper" is not an argument; "your page, your look, no video of a person on a foreign server" is.

**Rights first.** The repository is "All rights reserved" and the avatar comes from a commercial maker. Check the licence of the avatar for use by customers before the first offer.

## Direction C: one use, done well

| Use | Fit | What is missing |
|---|---|---|
| **Language practice**: the learner sees how a sound is made | very good: visible mouth shapes are the core of the app | slow mode, a view of the mouth from the side, exercises, languages |
| **Guide on a product or service page** | good | knowledge in the agent, a client tool that scrolls or opens parts of the page, hand-over to a person |
| **Reception desk or trade fair** | good | full screen mode, start by presence, restart after silence, work without a keyboard |
| **Training of difficult conversations** (sales, support, job interview) | good | several characters, moods that build up, written feedback after the talk |
| Therapy, medicine, advice in a crisis | **no** | duties and risks that a small team cannot carry |

Try the first or the second with one real customer for four weeks. Measure: how many visitors start, how long they talk, how many reach the goal. The event `avatar:conversation` and the analysis inside ElevenLabs give these numbers without an own data store.

## Technical paths

### Conversation: cost and quality

Cost of 1,000 conversations of 3 minutes, prompt of 1,500 characters (assumptions; the real values of the owner are unknown):

| Set-up | Sum |
|---|---|
| Default model Gemini 3.5 Flash | $295.90 |
| GPT-6 Luna or Claude Haiku 5.5 | about $243 |
| the same, and 2.5 instead of 3 minutes on average | about $203 |
| own model through "Custom LLM", even if it were free | $240.00 |
| another speech service (Inworld, by its documents) | about $36 |

- **The voice minute is 81 to 99 % of the price.** So shorten empty time first: end after silence, a limit per conversation, a demo that answers the first curiosity.
- Another small model saves 18 %. It is a setting, not a project; test it with five typical questions first.
- **A change of the speech service is the only large saving.** It pays from about 2,000 conversations a month. The code is ready for it (`src/types/voice.ts#VoiceBackend`), but the letter times decide: a service without them needs lips from the sound (below).

### Own model through Nebius Token Factory

You said that access may come later. What it is good for: a model of your own choice, processing in the EU north region for some models, no dependence on one maker. What it is not good for: saving money (at most $3.30 per 1,000 conversations compared with a small standard model) or a faster answer.

How it is connected, without a change of this app:

1. In the ElevenLabs dashboard, in the agent, choose "Custom LLM".
2. Server URL `https://api.tokenfactory.nebius.com/v1/`, the model id, and the key **as a secret in the dashboard**. The key never enters this repository or the page.
3. The model must stream and support function calls, otherwise "end the call" and `set_emotion` do not work.

| Candidate (region) | Price per million tokens in / out | First word, measured by others |
|---|---|---|
| Qwen3 30B A3B Instruct (EU north) | $0.10 / $0.30 | 2.27 s |
| gpt-oss-120b (EU north) | $0.15 / $0.60 | 1.44 s |
| Qwen3.8 27B, without reasoning (US) | $0.45 / $3.00 | 0.82 s |
| GLM-5.2, without reasoning | see the catalogue | 0.71 s |

A voice agent wants the first word in less than 0.5 s. So measure before anything else: 20 questions to each candidate at the time of day when visitors come, median and slowest tenth. Above 0.8 s the conversation feels slow, and a waiting sentence ("Let me think…") only hides it. A better use of the same access: write a summary or feedback **after** the conversation, where nobody waits.

### Lips and face from the sound

Needed when a voice service gives no letter times, when singing or laughing should look right, or for languages without letter rules. All of these give the 52 weights that `FaceController` takes; since v1.4 a new source starts in a file of its own.

| Way | For | Against |
|---|---|---|
| LAM Audio2Expression (Apache licence, streaming) | open, used in real chats | needs a graphics server or a port to the browser; size not confirmed |
| A model inside the browser (ONNX, WebGPU) | no server, private | download size, phones; the finished product AnimaSync is commercial |
| NVIDIA Audio2Face-3D | best known quality | a graphics server per few visitors, answer time; the local trial is phase 9 |

Decide by eye with the blind comparison of the Studio before any server is rented. If people do not see a difference to the letter rules, stop.

### A more real head

Heads made of Gaussian splats look like photographs and also take the 52 weights (for example gsplat-talkinghead, MIT; LAM, one photo as input). They are young: hair, teeth, light and phones are the weak points. A sensible first step is small: define what a head must do (`load`, `apply 52 weights`, `turn`), and try one such head next to the present one. **Use only faces whose owners have agreed in writing**, and say on the page that the person is not real.

### Life around the face

In this order, because each step is visible at once and costs days, not weeks: breathing and calm eyes (ready on the branch with the looks), nodding and looking away while thinking, mood that builds up over the talk, gestures of hands and shoulders. Gestures need a body with arms; the present file ends at the upper body.

### Memory and tools

- **Tools** give more use than memory: show a product, open a form, book a time. The way exists (`src/features/client-tools.ts`); each tool is one entry here and one in the agent.
- **Memory** across visits needs an account or an own id, a data store, a way to delete, and consent. Do it only for a use that needs it, such as language practice.

## Rules that hold in every direction

- **People must know that they talk to an AI** before they begin (EU AI Act, Article 50, in force since 2 August 2026). The first screen says it. Generated sound and pictures also need a mark that machines can read; check what the voice service adds, and whether an own mark is needed. This is a summary, not legal advice.
- **Voice is personal data.** The page says who gets it and that it may be stored. Choose the storage time in the dashboard on purpose; the default has no limit.
- **Costs need a ceiling.** The defaults of the service allow 100,000 calls of 10 minutes a day. With 50 calls of 3 minutes a day misuse costs at most about $12 a day.
- **No real person's voice or face** without written consent.

## When to change your mind

| Today's decision | Change it when |
|---|---|
| ElevenLabs Agents | more than about 2,000 conversations a month, or a customer demands another provider |
| Model from the list of the service | a customer demands an own model or a region, **and** the first word comes in less than 0.8 s |
| Lips from letters | people prefer the neural track in the blind comparison, or a voice without letter times is needed |
| One avatar | the second file is on the disk and a customer pays for it |
| three.js r174 | security news, or a feature that a finding needs. The jump to r188 changes the light |
| No server | private agents, memory or payments. Then one small function first, not a platform |
| No UI framework | a second developer works mainly on forms and tables |

## Proposed order

| When | What | You see that it works by |
|---|---|---|
| **Now (a week)** | limits in the dashboard, public address, look, small file, one recorded conversation | strangers open the page and hear the avatar in under 10 s |
| **Next (a month)** | the page "How it works", then **one** pilot from direction C with a real customer | at least 30 real conversations; numbers for start, length, goal |
| **After the pilot** | what the pilot asks for: languages, second avatar, signed addresses, tools | somebody pays or uses it again |
| **Later** | neural lips, a splat head, another speech service | only when a row of the table above has become true |

Stop signs: if after 30 conversations most visitors leave within 30 seconds, work on the conversation (greeting, speed, topic), not on the picture. If nobody in the pilot would miss the face, sell the voice agent without it, and keep this app as a showcase.

## Sources

Read on 2026-12-25: elevenlabs.io (prices of agents, price calculator, documentation of Custom LLM, retention, limits); docs and public catalogue of Nebius Token Factory; artificialanalysis.ai (speed on Nebius); simli.com/pricing; github.com/aigc3d/LAM_Audio2Expression; goodganglabs.github.io/AnimaSync; arXiv 2508.16401, 2502.17796, 2610.02207, 2512.08478; radiancefields.com on gsplat-talkinghead; law firms Goodwin, Ropes & Gray and DLA Piper on Article 50. Not tried by us: Nebius, Inworld, all neural models and splat heads named here.
