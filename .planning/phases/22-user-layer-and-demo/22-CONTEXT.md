---
phase: 22-user-layer-and-demo
type: context
milestone: v1.3
created: "2026-12-25"
base_commit: e0075ce
---

# Phase 22 context: user layer and public demo

Source: `.planning/research/v1.3/02a-ui-ux-analysis.md` (findings U-xx), `02-functional-analysis.md` (F-xx, WP-xx) and `03-lead-audit.md` (decisions D-01 to D-15). Where they differ, the audit counts. The plans contain everything an implementer needs; the reports are background.

## Why this phase exists

After Phase 21 the app knows who is speaking, whether the connection stands and why it failed, but the page does not show it. The goal of this phase: **a visitor without microphone and without agent understands the page and makes the avatar speak with one click, and a visitor in a conversation always sees whose turn it is.**

## What is true today

| Fact | Where | Plan |
|---|---|---|
| The panel "LIVE / A2F, Compare A/B" stands on the first screen. In a production build it cannot work, and it asks a server on the visitor's own computer at page load | `src/ui/user/algorithm-switcher.ts` | 22-01 |
| The state is one word in the corner (`Ready`, `Listening…`). Nothing says "it is your turn" or "allow the microphone" | `src/ui/user/status-pill.ts` | 22-02 |
| The dock shows three buttons all the time, two of them without effect. Below 1152 px they lose their text | `src/ui/user/conversation-dock.ts`, `src/style.css` | 22-02 |
| Each conversation error appears twice, as a banner and as a toast | `src/features/conversation-controller.ts`, `src/ui/user/connection-banner.ts` | 22-02 |
| No text says what the page is or that the voice is an AI. No `h1`, no description, no landmark | `index.html` | 22-03 |
| Esc hides the whole interface. The keyboard then still reaches the hidden buttons | `src/app/container.ts` (`onKeydown`, `setPresentation`) | 22-03 |
| The caption shows the first lines of a long answer and cuts off the rest; after a new question it still shows the old answer | `src/ui/user/captions.ts` | 22-04 |
| The avatar cannot speak without microphone and agent, except with sample tones in the Studio | `src/features/animation-controller.ts` (`demoSpeech`) | 22-06 |
| The Studio uses emoji as icons and raw setting keys as names; its two left drawers cover each other and their buttons | `src/ui/studio/` | 22-05 |
| Every build contains the agent id of the owner, who pays for each conversation | `src/audio/agent-config.ts` | 22-07 |

## Decisions

| ID | Decision | Reason |
|---|---|---|
| 22-D1 | One place for the state: the chip above the dock. It follows `voice:session` and `demo:state`, never `voice:state` | Two sources gave contradicting words (U-04, U-05) |
| 22-D2 | The dock shows only what belongs to the present state. At most one button is the main one (`is-primary`) | U-12 |
| 22-D3 | "Skip" keeps its place during a conversation. While the avatar is silent it has `aria-disabled="true"` and does nothing | Otherwise "End" and "Mute" would jump sideways at every turn, and after "Skip" by keyboard the focus would land on "End" |
| 22-D4 | One channel per error. Conversation errors: only the banner. Toasts: only things that are not a conversation | U-13 |
| 22-D5 | Captions take their text and their time from the audio chunks (`audio:chunk`, letters with times), not from `transcript:agent` | The text event can come 1.2 s after the sound (02a, check 23) |
| 22-D6 | Only `speech:interruption` cuts a caption, to the words that were heard. In every other case the text runs to its end with the sound (C1, C4, C5) | The correction of the server comes later or not at all |
| 22-D7 | Compare and the LIVE / A2F switch move to the Studio (audit D-05, owner confirms) | They cannot work for a visitor |
| 22-D8 | Names: "Play demo", "Stop demo", "Start conversation", "End" (accessible name "End conversation"), "Mute", "Skip" (audit D-07) | |
| 22-D9 | The third line of the first screen says that the visitor meets an AI (audit D-15). It is visible text and the description of "Start conversation" and "Play demo" for screen readers. The same in the public build and in an iframe | shows that it is an AI (EU AI Act, Article 50) |
| 22-D10 | Every sentence is true in the build that shows it. The page has two sets of words, chosen by `services.conversation.hasAgent()` | The public build has no agent (audit D-08) |
| 22-D11 | The demo clip is the unprocessed recording: no limiter, no gain | It has -22 LUFS, live answers of the same service have -21 to -24 LUFS. Both sound equally loud |
| 22-D12 | Nothing in this phase changes the 3D picture: no camera, light, material or face weight | audit D-09, visual lock with 10 frames |

## Contract with Phase 21

Read `21-01-SUMMARY.md` and `21-02-SUMMARY.md` first; they name the final files. The names in `03-lead-audit.md`, section "Interface contract between Phase 21 and Phase 22", are fixed. This phase also relies on:

| ID | What Phase 21 delivers |
|---|---|
| C1 | `speech:interruption` means: queued sound was cut before it was heard. Only `SpeechOutput` emits it, for every reason (Skip, the voice of the visitor, End, Stop demo, another claim), and never when everything was heard |
| C2 | `audio:chunk` comes for every chunk of the owners `live`, `demo` and `studio`, with its start in seconds of the audio clock (`startTime`), and not for a replay by Compare |
| C3 | A correction by the server goes only to the embedding page, not into `transcript:agent` |
| C4 | The connection is lost while the avatar speaks: `phase` is `reconnecting`, the sound that has arrived is heard to its end, mute survives, the microphone sends nothing until the new metadata |
| C5 | The agent hangs up: `voice:session` is `off` at once, the last sentence is heard to its end, no `speech:interruption` |
| C6 | `services.compare.cancel()` is safe at any time |

When a conversation fails, `voice:session` reports `phase: 'off'` first, then `voice:error` follows. It carries a code (`mic-denied`, `mic-missing`, `unreachable`, `rejected`), never a sentence.

This phase adds:

```ts
// app/app-types.ts
interface UiModeService { onChange(listener: (mode: 'user' | 'studio') => void): () => void }  // 22-01
'mic:level': number;                                        // 22-02: 0 to 1, about 10 per second, only while the visitor can speak
'demo:state': 'off' | 'loading' | 'playing';                // 22-06: the first 'off' says that a clip exists
'caption:line': { text: string; spokenChars: number } | null;  // 22-04: null = nothing to show
interface ConversationService {
  hasAgent(): boolean;                                      // 22-02: an agent id is known (address, settings or build)
  playDemo(): Promise<void>;                                // 22-06
  stopDemo(): void;                                         // 22-06
}
```

## What the screen shows

| State | Chip: label (hint) | Dock | Captions |
|---|---|---|---|
| idle: `off` and demo `off` | empty, transparent | Play demo (if a clip exists), Start conversation (if `hasAgent()`); both disabled until the avatar is loaded | hidden |
| demo `loading` or `playing` | Demo | Stop demo, Start conversation (if `hasAgent()`) | the demo text |
| `mic-prompt` | Allow the microphone to start | End | hidden |
| `connecting` | Connecting… | End | hidden |
| `live`, turn `user` | Your turn (Say something), level bar | End, Mute, Skip without effect | the last answer, until 3 s after its last word |
| the same, muted | Microphone off (Press Unmute to talk) | End, Unmute, Skip without effect | the same |
| `live`, turn `thinking` | Thinking… | as above | the sentence of the visitor |
| `live`, turn `agent` | Speaking (Talk to interrupt) | End, Mute, Skip | the answer, word by word |
| `reconnecting` | Reconnecting… (The connection was lost) | End, Mute, Skip without effect | as in "your turn" |
| `off` after `live` or `reconnecting` | Conversation ended, for 3 s | as idle | as in "your turn" |
| `off`, then `voice:error` | empty | as idle | hidden; the banner gives the reason |

While muted, the hint in `thinking` and `agent` is "Microphone off". The text of the first screen is visible when conversation and demo are `off`; at all other times and in the Studio only screen readers find it, because it holds the only `h1` of the page. In presentation mode it is hidden completely.

## Layout

Measured with a prototype on the real build at 1440x900, 1152x648, 1024x768, 390x844, 844x390 and 360x640, dark and light, in the states idle, idle without agent, speaking and error: no overlap, nothing over the face. Not measured: 932x430 (22-03 looks at it) and the page without any button (22-07 checks it). Prototype and pictures: `L:\tmp\claude\s\484526048109\scratchpad\tmp-func\proto\layout\` (`layout.css` uses the tokens of `src/style.css`; `node run.mjs` measures again).

| Element | Wide | Narrow: `(max-width: 900px)`, and as a base every landscape phone | Landscape phone: `(max-height: 480px) and (orientation: landscape)` |
|---|---|---|---|
| dock (62 px high) | bottom 24, centred | same | right 16, bottom 16 |
| chip (32 px high) | bottom 94 = 24 + 62 + 8, centred | same, without hint | right 16, bottom 86 |
| captions (3 lines) | bottom 134 = 94 + 32 + 8, centred | same | left 16, bottom 16, left of the face |
| banner | top 64, centred, one row, at most 760 wide | top 56 %, 16 from both sides, button below the text | left 16, bottom 16, left of the face |
| first screen text | left 32, middle of the height, at most 380 wide | top 16, left 16, ends before the gear | same, one column left of the face |
| loader | at 72 % of the height, centred | same | same |
| toasts | bottom 24, right 24 | top 72, 16 from both sides | same as narrow |

The acceptance probe calls this the face: x = middle ± 0.1 of the window height, y = 0.24 to 0.53 of the window height.

## Order of the plans

| Wave | Plans | How |
|---|---|---|
| 4 | 22-01, then 22-02, then 22-06 | one implementer, one worktree, one commit series after the other |
| 5 | 22-03, then 22-04 | one implementer, one worktree |
| 6 | 22-05 and 22-07 | two implementers at the same time; they share no file |

Inside waves 4 and 5 the plans share `copy.ts`, `style.css`, `container.ts`, `app-types.ts`, `ARCHITECTURE.md` and some tests, so they must not run at the same time. Each plan lists its copy slots under "Copy".

## Traps for every plan of this phase

- The probes and the smoke check find buttons in `.user-layer` by their accessible name: `Start conversation`, `End conversation`, `Skip…`, `Mute…`, `Play demo…`. The accessible name must begin with the visible text ("label in name").
- The call button stays `.user-dock .btn-call` with a `.btn-label` inside. The caption box stays `.user-captions`.
- A slot that leaves `src/app/copy.ts` also leaves `PHASE15_SLOTS` in `tests/copy.test.ts`. `t()` accepts only existing slots, so `npm run typecheck` finds every forgotten place.
- `ARCHITECTURE.md` has a catalogue of all events with the files that emit them and listen to them. `tests/architecture-doc.test.ts` compares it with the code. Whoever adds or removes a `.emit('x'` or `.on('x'` changes the row in the same commit.
- Files in `src/ui/` may import only `types`, `scene`, `lipsync` and the contracts of `app` (`tests/layering.test.ts` and ESLint).
- Hide a button with the class `hidden`, not with the attribute: `.dock-btn` sets `display`, which wins over the attribute.
- Every panel stands in a container of its own (plan 20-06), so `ctx.container` holds only this panel. When a control with the focus disappears, call `placeFocus()` (`src/ui/shared/focus.ts`, plan 22-02); never give the focus to something hidden.
- When the avatar cannot be loaded, `document.body` has the class `avatar-missing` and the dock is hidden by the style sheet (plan 20-08). No plan of this phase adds a second rule for that case, except the one line in 22-03.
- `src/style.css` holds only the standard property `backdrop-filter`; the build adds the prefix (plan 19-04). Colours only in the token blocks (`:root`, `body.theme-light`).
- `voice:state` keeps its four values for pages that embed the avatar. New code in `src/ui/user/` listens to `voice:session`.

## Out of scope

- The look of the avatar: skin, framing, gaze during a conversation, breathing, a smaller file (audit D-09, owner branch).
- A chat log, a tour, more panels for visitors, other languages, a UI framework.
- Sound without a click.
- The Pages workflow and the deployment (owner, plan 18-05).
