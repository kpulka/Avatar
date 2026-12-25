# v1.4 lead audit and decisions

Date: 2026-12-25. Inputs: `01-architecture-analysis.md` (B-xx), `02-functional-analysis.md` (P, C, D, M), `03-code-audit.md` (another model family; its defects are called A-1 to A-10 here, its architecture list W-1 to W-10). State: v1.3 at `1aa9c95`.

## Verdict

v1.3 is sound: one owner of the sound, one owner of the call, 1490 tests, 44 of 44 probes. All three reports agree on what comes next:

1. **A call must never stand still without a word.** Suspended sound (B-02, P-02), an answer that never comes (P-01), a skipped answer that swallows the next one (A-1).
2. **Everybody who uses an answer must mean the same answer.** Captions do, Compare, the face, latency and emotion do not yet (A-2, A-5, A-6, B-11, W-1).
3. **The first visit is too slow.** 3 s of standstill (B-01) and 12 MB to load (P-03; the small file is an owner decision).
4. **The proof must live in the repository** (B-16, B-15), and one real call must be recorded (B-04, D-01).
5. **A customer can almost use it.** Guide, identity of the call, end of the call, rules for the frame (B-13, B-14, C-01 to C-04, C-07, C-08).

## Decisions

| ID | Decision | Reason |
|---|---|---|
| E-01 | Name of the milestone: **v1.4 "No dead ends, ready to embed"**, Phases 23 to 27, 11 plans | |
| E-02 | A-1 and A-2 come first. The branch is handed over only with them fixed | the auditor would hold the merge for them |
| E-03 | "Thinking…" gets a message after 12 s and stays connected: the visitor may go on speaking or end the call. The call does not end by itself | a slow tool of the agent must not be cut (rank 2 of the functional report) |
| E-04 | Suspended sound: `resume()` at once and at the next click or key; the state text says what to do; after 20 s in the foreground the call ends with an error of its own. In a hidden page the 20 s begin when the page is seen again | a hidden page cannot be repaired by the visitor, but the call costs money: the limits of the agent end it |
| E-05 | Embedding: inside a frame `agent_id` is required and the Studio is closed unless the address opens it. The rules hold for the frame only | the owner must not pay for strangers (C-02). No deployment exists, so nobody loses anything |
| E-06 | Old message names of the embed bridge stay; new fields and events are added. `avatar:say` stays and is documented as a test sound, not a voice | hosts may exist |
| E-07 | The storage sentence says what is true by default: "ElevenLabs processes your voice and may store the conversation." The number of days belongs to the owner's settings | we cannot read them |
| E-08 | Agent settings as code: a file with the wished settings and a test against `client-tools.ts`. Nobody pushes it from here | needs the owner's key (ROB-04) |
| E-09 | `FaceController` is split into three modules (B-06); `voice-session.ts` is not split (B rejects it, W-2 wishes it). Its book-keeping of answers may move into a class when 23-01 needs it | two reports disagree; the numbers of report B are better founded |
| E-10 | Lazy Studio (B-10): not in v1.4 | 9 kB gain; the border matters only when a second person or a customer needs it |
| E-11 | Not in v1.4: three.js r188, Nebius or another own model, Inworld, language of the interface, a general description for several avatars, silent connection (B-03, needs a recording), text ids, `lang` setting (C-05) | reasons in the two reports; C-05 waits for the first Polish customer |
| E-12 | Every change of the look stays on `agent/visual` for the owner. The larger face needs the card of 24-02 first | as D-09 |

## Disagreements that I decided

- Suspended sound: report B ends the call after 10 s, report F offers a repair only. E-04 does both, later.
- Frame rules: report F wants `agent_id` always required; I limit it to frames, because the owner's own page uses the default agent.

## For the owner

Limits, host list and storage time in the dashboard (10 minutes, saves the most); one real call with the recorder of 25-02; small avatar file and its security rule; look options 1 to 5; link after the demo; showcase or product.
