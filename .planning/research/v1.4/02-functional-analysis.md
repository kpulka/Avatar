# v1.4 research 02: functional analysis (people, customers, models, cost)

Date: 2026-12-25. State examined: v1.3, branch `agent/a14`, builds `w6` (normal) and `w6-public` (no agent).
Analysis only. No source file was changed, the real agent was not called and nothing was paid.

**How it was tested.** Chrome (headless, GPU on) at 1440x900 and 390x844, with keyboard only, inside a frame on a page of another origin, and in the Studio. A script played the voice service.
**Not tested:** a real phone, Safari, Firefox, a real screen reader, the real agent.

**Evidence.** Pictures are named like `B5`. They and the scripts lie outside the repository, in `scratchpad/tmp-func2/` (`shots/`, `01-visitor.mjs` to `05-say.mjs`, `*.log`). Web facts were read on 2026-12-25; the list is in section 10.

**Ids.** `P` = visitor, `C` = customer who embeds the avatar, `D` = developer, `M` = model and money. Old ids (`F-`, `U-`, `S-`) come from `v1.3/02-functional-analysis.md`.
**Cost.** S = up to half a day, M = one to two days, L = more.

## 1. Short answer

1. **v1.3 fixed the normal path.** First screen, demo, call, captions, interruption and end are clear, also on a phone size and with the keyboard.
2. **Two failures still leave a visitor without help.** With no answer, "Thinking…" stays for ever (P-01). When the browser suspends the sound, the screen says "Your turn" but nothing is recorded (P-02). Both are small repairs.
3. **The first wait is long.** The avatar file is 11.96 MB. At 5 Mbit/s without compression the page was ready after 21.6 s (P-03).
4. **A customer cannot yet use this as a product.** The frame works, but there is no guide, no conversation id, no end event, and no setting for language, avatar or look (C-01 to C-06).
5. **People are not told that calls are stored.** The service stores text and sound without a time limit by default. The page only says that the voice goes to ElevenLabs (C-04).
6. **Best return: agent settings as code** (M-01). One package covers limits, storage, model, waiting sentence, end-of-call sentence and emotion tool.
7. **Another LLM through Nebius is not worth it.** It saves at most $3.30 per 1,000 conversations compared with GPT-6 Luna, and the measured first word there is slower.

## 2. What v1.3 changed for people

| For | Before | Now (seen in this test) |
|---|---|---|
| Visitor | Unclear first screen, no safe way to try | Short card, "Play demo" with recorded voice, sound 17 ms after the click (A1, A2) |
| Visitor | State of the call hard to read | "Your turn", "Speaking", "Thinking…", "Microphone off" with a hint (B1, B2, B4, K3) |
| Visitor | Captions ran ahead of the voice | Captions follow the voice; after Skip only the heard words stay (B3) |
| Visitor | Errors were technical | One message with one button, for a denied microphone, a refused call and a lost connection (D1, K4) |
| Keyboard user | Partly usable | Demo, start, mute, skip and end all work; the focus is visible (F1) |
| Owner | Public page would spend the owner's credit | `w6-public` has no agent and offers the demo only (G1) |
| Customer | Any page could send commands | Only a page named in `parent_origin` can (`embed-bridge.ts#isOriginTrusted`) |
| Developer | Compare in the visitor's view | Compare is a Studio tab (J-Compare) |

## 3. Findings: visitor

| Id | Finding | Evidence | Value | Cost | Confidence |
|---|---|---|---|---|---|
| P-01 | **"Thinking…" has no limit.** After 5, 10 and 20 s there is no message. The microphone keeps sending. | B5; `voice-session.ts#settle`: limits exist only for connect (8 s) and reconnect (35 s) | High | S | High |
| P-02 | **Suspended sound is not noticed.** During an answer the state stays "Speaking". After Skip it says "Your turn / Say something" while 0 microphone blocks are sent. End and Start repair it. | C1; no `statechange` or `visibilitychange` handler in `src` | High on phones | S | High for the defect; medium that a phone call causes it (simulated with `suspend()`) |
| P-03 | **Long first load.** 21.6 s at 5 Mbit/s without compression; the file is 11,965 kB of it. The buttons are disabled until the avatar is ready. | M1, `03.log`; v1.3 F-10 measured 7.9 s with compression and 4.2 s with the small file | High on phones | S, the file exists (`e634fc5`) | High |
| P-04 | **A reconnect starts a new conversation without saying so.** The avatar forgets everything; the old caption stays. | `02.log`: second connection sends the same empty start message | Medium | S for a sentence, M to pass on the last lines | High that nothing is passed on; the agent's reaction was not seen |
| P-05 | **The call limit ends the call without a reason.** The screen says "Conversation ended", as if the visitor had ended it. | L1-close-1000. The service has a warning and an end sentence, both off by default [6] | Medium, needed once limits are set | S, agent settings | Medium: the real close message is unknown |
| P-06 | **Screen readers read over the voice.** Each sentence is announced after it was heard, while the next one plays. While loading, up to 14 percent values are announced. | `01.log`; `captions.ts` (`role=log`) | High for few people | S | High for the messages, medium for the effect |
| P-07 | **The public page ends in nothing.** After the demo there is no next step, no link to the source or contact. | G2 | Medium: this page is the shop window | S | High |
| P-08 | **On a phone the first card touches the hair.** In small frames it covers the forehead (320x480) or the whole face (300x300). | E1, G3, H4-embed-320x480, H4-embed-300x300 | Medium | S | High |
| P-09 | **Skin shines like plastic; much empty space above the head at 1440.** | A1, K1 | Medium | S, options 3 and 4 exist | Medium: a question of taste |
| P-10 | After the call nothing remains: no text to read again or copy. | B7 | Low for a demo, medium for advice | S | High |

**Waiting times.** Waiting for the service cannot be judged without a real call. A study with virtual characters (2025) reports that more than 4 s of waiting makes the experience worse, and that short spoken or gestured fillers help [7]. The service has such a filler ("soft timeout"). It is **off by default** [5]. So P-01 has two parts: a filler after about 2 s in the agent settings, and a message with "Try again" in the page after about 12 s.

**Change of turns.** Skip, interruption and the return to "Your turn" work with the scripted agent. Whether the avatar answers too early or too late depends on `turn_eagerness` (default "normal") and on real speech. Only the recorded session (D-01) can answer this.

## 4. Findings: customer who embeds the avatar

| Id | Finding | Evidence | Value | Cost | Confidence |
|---|---|---|---|---|---|
| C-01 | **No guide for embedding.** `SECURITY.md` explains the trust rule, but there is no code to copy, no list of commands and events, and no word that the frame needs `allow="microphone; autoplay"`. Without `parent_origin` the customer's page receives nothing; the reason appears only in the console of the frame. | `SECURITY.md` "Embedding"; `02.log` | High | S | High |
| C-02 | **Without `agent_id` a frame uses the owner's agent**, so the owner pays for a stranger's visitors. | `agent-config.ts`; v1.3 F-08 | High | S: in a frame, require `agent_id` | High (code; no call was made) |
| C-03 | **Success cannot be measured.** The conversation id is received and thrown away. The page sends no "ended" event, no length and no reason. | `types/audio.ts:83`, `raw-wss-client.ts`; events in `02.log` | High | S | High |
| C-04 | **Storage is not mentioned.** Default: sound recording on, storage without limit [3][4]. The card does not say this and has no link to a privacy page. | K1; `copy.ts` | High: trust and law | S | High for the defaults; the owner's real setting is unknown |
| C-05 | **Languages are not connected.** The interface is English only and captions carry `lang="en"`. In a Polish sample of 82 words, 48 words (59 %) would be mouthed by English rules in the default setting. | I1; `detectWordLanguage`; script `pl.py` | High in Poland | S for a `lang` setting with the matching lip rules, M for a translated interface | Medium: own sample, rule rebuilt in the script |
| C-06 | **Own avatar and look only in the Studio.** A chosen file is lost after a reload. No address setting for avatar, theme or background. | `02.log`; `avatars.ts` | Medium | S for theme and background, M for a file | High |
| C-07 | **`avatar:say` is not a voice.** It plays a test tone of 2.4 s for any text, with a caption. | `05-say.mjs`; `studio-samples.ts` | Medium: a customer would think it is broken | S: remove it or name it a test command | High |
| C-08 | **Visitors can open the Studio in the frame**, with the shortcut or the Settings box, and change the agent id. Locks live only in the visitor's browser. | H5; `user-settings.ts` | Medium | S: off in a frame unless `studio=1` | High |

**What a customer can already do:** own voice, prompt, knowledge and language of the answers, all in the customer's own ElevenLabs agent. Conversation history, success criteria and data collection also exist there [8]. **We should not rebuild them.** We only have to pass on the conversation id (C-03).

**Consent.** The AI notice stands before the call. That fits the EU guidelines, which ask for a specific notice at the point of interaction [9]. The missing part is storage. Proposed sentence: "ElevenLabs processes your voice and stores the conversation for N days." N must match the agent settings. A separate consent step is a decision of the customer; this is not legal advice.

## 5. Findings: developer

| Id | Finding | Evidence | Value | Cost | Confidence |
|---|---|---|---|---|---|
| D-01 | **Nobody has yet seen the messages of the real agent.** Six points from v1.3 F-12 are still open. | v1.3 F-12; tests use own messages only | High | S, plus about $0.25 once | High |
| D-02 | After Cancel, Compare says "Comparison interrupted by a new conversation turn." | J10; `compare-panel.ts` | Low | S | High |
| D-03 | "PoC Stress" is an internal name. Its test sentences also appear as visitor captions. | J-Session, J8 | Low | S: rename to "Interruption test" | High |
| D-04 | `QUAL-06` still names `?demo=1`; the solution is `npm run build:public`. The v1.3 requirement boxes are not ticked. | `REQUIREMENTS.md:188` | Low | S | High |
| D-05 | `agent-config.ts` has fields that nothing uses (`systemRole`, `clientEvents`, `inputAudioFormat`). They look like the real settings. | search in `src` | Medium: misleading | S, with M-01 | High |

## 6. Findings: models and money

| Id | Finding | Value | Cost | Confidence |
|---|---|---|---|---|
| M-01 | **Agent settings as code.** The ElevenLabs command line tool can pull, compare and push an agent as JSON files, with a dry run [10]. Today the settings exist only in the dashboard, so nobody can review or restore them. | High | S to M, owner key needed | High |
| M-02 | **Limits against misuse.** Defaults: 100,000 calls per day, 10 minutes each, extra parallel calls at double price, no end on silence, no host list [6]. Proposed: 50 per day, 3 minutes, 2 parallel, no extra calls, end after 60 s silence, host list. | High | S, owner | High for the defaults |
| M-03 | **Model GPT-6 Luna** instead of the default Gemini 3.5 Flash, with Claude Haiku 5.5 as backup. | $52.60 per 1,000 conversations | S plus a small test | High for price, low for quality: not tested |
| M-04 | **Shorter prompts** help only with an expensive model. From 6,000 to 1,500 characters saves $52.80 with 3.5 Flash, but $3.20 with Luna. | Low after M-03 | S | High |
| M-05 | **Emotion.** The page understands `set_emotion`, but the tool must exist in the agent. Without it, the face follows English key words. | Medium | S, part of M-01 | Medium: the owner's agent was not read |

## 7. Cost per 1,000 conversations

**Assumptions.** 3 minutes per conversation, prompt of 1,500 characters, no parallel calls above the plan. The owner's real length, prompt and model are unknown; the first line uses the default model.
Voice minute $0.08 on all plans; the LLM is added [1]; LLM prices per minute from the official calculator [2].

| Case | Voice | LLM | Sum | Compared with today |
|---|---|---|---|---|
| Today, Gemini 3.5 Flash (default) | $240.00 | $55.90 | **$295.90** | |
| Same, prompt of 6,000 characters | $240.00 | $108.70 | $348.70 | +18 % |
| Gemini 3.8 Flash | $240.00 | $27.20 | $267.20 | -10 % |
| **GPT-6 Luna** | $240.00 | $3.30 | **$243.30** | **-18 %** |
| Claude Haiku 5.5 | $240.00 | $3.60 | $243.60 | -18 % |
| Custom LLM, if it were free | $240.00 | $0.00 | $240.00 | -19 % |
| **Luna and average length 2.5 instead of 3 minutes** | $200.00 | $2.80 | **$202.80** | **-31 %** |
| Inworld instead of ElevenLabs (documents only, about $0.012 per minute) | | | about $36 | about -88 % |

What this shows:

- **The voice minute is 81 to 99 % of the price.** After the change to Luna only the connected time matters. Half a minute less saves $40.50 per 1,000 conversations.
- **The demo is the cheapest conversation.** A visitor who is satisfied with the demo saves about $0.24.
- **Forgotten calls.** If 10 % of the calls stay open to 10 minutes, this adds $4 in silence (95 % discount after 10 s [1]) but up to $56 with noise in the room. The 60 s silence end removes the silent part, the 3 minute limit removes most of the rest.
- **Misuse.** The defaults allow 100,000 calls of 10 minutes, in theory $98,600 per day; in practice the credit is empty first. With the proposed limits it is **at most $12.20 per day, or $365 per month**.
- **Our own drawing in the browser costs nothing per minute**, but this is a small advantage: one service that delivers a video face lists about $0.01 per minute for the face alone, about $30 per 1,000 conversations [11]. Sell control and privacy of the picture, not the price.
- **Inworld** would save about $207 per 1,000 conversations. At 1,500 conversations a month (the proposed limit) that is up to $310 a month; at 100 conversations it is $21. Decide by real volume.

## 8. Ranked list

| Rank | What | Ids | Who gains | Value | Cost | Risk |
|---|---|---|---|---|---|---|
| 1 | Limits, host list and storage time in the owner's agent | M-02, C-04 | Owner, visitor | High | S | None |
| 2 | Time limit for "Thinking…" with "Try again" | P-01 | Visitor | High | S | Low: must not cut a slow tool call |
| 3 | Notice and repair suspended sound | P-02 | Phone visitor | High | S | Low; needs one test on a phone |
| 4 | Conversation id, "ended" event with length and reason | C-03 | Customer | High | S | Low |
| 5 | Agent settings as code, with waiting and end sentences | M-01, M-05, P-05, D-05 | Owner, customer | High | S to M | Medium: a push changes the live agent; always dry run first |
| 6 | Sentence about storage, address for a privacy page | C-04 | Visitor, customer | High | S | Text must match rank 1 |
| 7 | Session recorder and one real session | D-01 | Developer | High | S | Contains speech, stays local |
| 8 | Small avatar file | P-03 | Visitor | High | S | Security policy, see owner list |
| 9 | Embedding guide; `agent_id` required and Studio closed in a frame | C-01, C-02, C-08, C-07 | Customer, owner | High | S | Changes behaviour of existing frames |
| 10 | Model Luna after a test with five prompts | M-03 | Owner | $52.60 per 1,000 | S | Quality in Polish unknown |
| 11 | `lang` setting: captions, lip rules, language of the agent | C-05 | Polish customers | High there | S to M | The service must allow the override [10] |
| 12 | Quieter for screen readers: no percent values; choice whether answers are read | P-06 | Screen reader users | High for few | S | Test with NVDA |
| 13 | Card below the face on small screens, then larger face | P-08, P-09 | Visitor | Medium | S | Look, owner decides |
| 14 | Next step on the public page | P-07 | Owner | Medium | S | Owner gives the link |
| 15 | Honest sentence after a reconnect | P-04 | Visitor | Medium | S | None |
| 16 | Small texts: Compare, "PoC Stress", `QUAL-06` | D-02, D-03, D-04 | Developer | Low | S | None |
| 17 | Theme, background and avatar by address | C-06 | Customer | Medium | M | A foreign file host is blocked by the security policy |
| 18 | Copy the conversation text after the call | P-10 | Visitor | Low to medium | S | Stays in the browser |

## 9. Work packages, candidates and owner

### Proposed work packages

| Package | Content | Ranks | Size | Done when |
|---|---|---|---|---|
| A. No dead ends | Limit for "Thinking…", suspended sound, sentence after reconnect | 2, 3, 15 | S to M | Scripted: silence for 12 s gives a message; `suspend()` never shows "Your turn"; owner tests one phone call |
| B. Agent as code | Pull, settings files, limits, storage, sentences, `set_emotion`, unused fields removed | 1, 5, 10 | M | The dry run shows no difference; no key in the repository |
| C. Real session | Local recorder in the Studio, one session, messages become test data | 7 | S | The open points of F-12 are answered in writing |
| D. Ready to embed | Guide, conversation id, "ended" event, frame rules, storage sentence | 4, 6, 9 | M | A test page on another origin works using only the guide |
| E. Fast and calm first view | Small file, card on small screens, screen reader messages, next step | 8, 12, 13, 14 | M | Ready in at most 6 s at 5 Mbit/s; the card does not cover the face at 390x844 and 320x480 |
| F. Language and look | `lang`, theme, background, avatar by address | 11, 17 | M | A Polish sample uses Polish lip rules and `lang="pl"` |
| G. Small texts | Rank 16, conversation text | 16, 18 | S | Texts checked |

Order: A and C first, B as soon as the owner has a key, then D and E. F only if a Polish or paying customer is planned.

### The known candidates

| Candidate | Verdict | Reason |
|---|---|---|
| Agent settings as code | **Keep, rank 5** | Many other improvements are settings of the agent |
| Session recorder | **Keep, rank 7** | Without it, change of turns and waiting stay guesses |
| Screen readers over the voice | **Keep, rank 12** | Confirmed. Do not remove the log: deaf-blind users need it |
| Suspended sound | **Keep, rank 3** | Confirmed; the screen says something untrue |
| Text after Cancel | **Keep, rank 16** | Confirmed, one sentence |
| `QUAL-06` | **Keep, rank 16** | Confirmed, documents only |
| "PoC Stress" | **Keep, rename** | The test itself is useful |
| Larger face (option 4) | **Keep for wide screens, after the card change** | At 1440 there is room. At 390 the head would start at about 85 px, and the card reaches to 188 px |

### Rejected

| Idea | Reason |
|---|---|
| Nebius or another custom LLM, to save money | At most $3.30 per 1,000 conversations against Luna. Listed first word on Nebius 0.71 to 2.27 s, wanted is under 0.5 s [12]. It also needs a second contract and key. Look again only if a customer requires an own model |
| Cheaper voice model inside the agent | The voice is included in the $0.08 minute [1] |
| Storing standard sentences as sound | The connected minute costs the same. Useful only outside a call, as the demo already does |
| Shorter prompt as an own project | $3.20 per 1,000 after the model change |
| Own history or statistics service | ElevenLabs has both; it would add personal data that we must protect |
| Change to Inworld now | Saves little at low volume, large work, only documents read. Look again above about 2,000 conversations a month |
| Consent window for all visitors | More clicks for everyone; the notice before the call is enough for the AI rule. A customer can ask on the own page |

### What needs the owner

1. **Set the limits, the host list and the storage time** in the dashboard now (about 10 minutes, no code). Decide the number of days.
2. **An API key on the owner's computer** for package B. The key must not enter the repository.
3. **One real session** of 2 to 3 minutes (about $0.25), and one real phone call during a conversation on a phone.
4. **Small avatar file:** allow `'wasm-unsafe-eval'` in the security policy, or copy a plain JavaScript decoder (MIT) into the repository.
5. **Look:** options 3 (skin) and 4 (larger face).
6. **Public page:** which link follows the demo, and which privacy page.
7. **Direction:** showcase or product for customers? For a showcase, packages A, B, C and E are enough.

## 10. Sources (all read 2026-12-25)

- [1] elevenlabs.io/pricing/agents and the ElevenLabs help page on agent cost: minute price, parallel price, silence discount.
- [2] ElevenLabs LLM price calculator (API), prompts of 500 to 12,000 characters.
- [3] ElevenLabs documentation, "Retention": `retention_days` is `-1` by default.
- [4] ElevenLabs documentation, "Audio saving": recording is on by default.
- [5] ElevenLabs documentation, "Conversation flow": soft timeout, turn eagerness.
- [6] ElevenLabs public API description (OpenAPI): defaults of `AgentCallLimits`, `ConversationConfig`, `TurnConfig`, `AuthSettings`, `max_conversation_duration_message`.
- [7] arXiv 2507.22352 (2025), response delays with virtual characters in virtual reality; abstract read.
- [8] ElevenLabs documentation, "Conversation analysis".
- [9] EU guidelines on Article 50 of the AI Act (adopted 2026-07-20, duties apply since 2026-08-02), read as a summary by DLA Piper, 2026-08-10.
- [10] ElevenLabs documentation, "CLI" and "Overrides".
- [11] simli.com/pricing: $0.009 to $0.01 per minute inside a monthly plan.
- [12] artificialanalysis.ai, provider Nebius, from the lead's notes. It is a general measurement, not one from our use.
