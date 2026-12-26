---
phase: 19-safety-net
type: context
milestone: v1.3
created: "2026-12-25"
base_commit: e0075ce
---

# Phase 19 context: safety net and true documents

Source: `.planning/research/v1.3/01-architecture-analysis.md` (findings A-xx), `02-functional-analysis.md`, and `03-lead-audit.md` (decisions D-01 to D-15). Where they differ, the audit counts.

Four plans: 19-01 (preparation) and 19-04 (toolchain, written by the lead) run first and one after the other, in wave 0. 19-02 (browser check) and 19-03 (documents) belong to wave 1 and run next to the plans of Phase 20.

## Why this phase exists

Phases 20 to 22 change the code that makes the avatar speak. Three things are missing today to do that safely:

1. **Nothing runs the real app.** 855 unit tests pass, and still the app plays audio after "Interrupt" and calls the agent again after a hang-up. The test doubles repeat our own wrong assumptions, so they cannot see it (A-53).
2. **The compiler does not check names.** A misspelled event or an unknown text slot compiles and fails silently at run time (audit note L-08).
3. **Documents claim things that the code does not do.** Three requirements are marked "Complete" without any code, and 13 of 26 checked line references in `ARCHITECTURE.md` no longer point at the right place (A-50, A-51).

## What is true today

| Fact | Where |
|---|---|
| 19 `console.log` calls, each with an `eslint-disable` line above it | `src/app/container.ts`, `src/audio/*`, `src/features/scene-controller.ts`, `src/features/compare-controller.ts`, `src/lipsync/face-controller.ts` |
| `keyof AppEvents` is `string`, because the interface extends `Record<string, unknown>` | `src/app/app-types.ts`, `AppEvents` |
| `t(slot: string)` accepts every string | `src/app/copy.ts`, `t` and `COPY` |
| 21 lines in 16 files are Polish without Polish letters, so the language gate does not see them. One is shown to users: `Import odrzucony:` | `src/app/store/settings-store.ts`, `importProfile`; the list is in plan 19-01 |
| No script opens the app in a browser. `playwright-core` is not installed (plan 19-04 installs it) | `package.json` |
| `index.html` names no icon, so a browser asks for `/favicon.ico` and gets a 404 | `index.html` |
| ROB-03, ROB-04 and ROB-05 are ticked, but there is no signer, no agent configuration in the repo and no tool handling | `.planning/REQUIREMENTS.md`, `src/audio/raw-wss-client.ts` |

## Decisions

| ID | Decision | Reason |
|---|---|---|
| 19-D1 | The trace channel is `console.debug`. `console.log` stays forbidden by ESLint. | Chrome hides it unless "Verbose" is switched on, and 19 disable comments go away. |
| 19-D2 | Event names and copy slots are checked by `tsc`, not by a test at run time (audit D-12). | The lead has tried the exact change: 5 lines in 3 files. |
| 19-D3 | The browser check uses the same flags on every computer: software rendering and a fake sound device. | One path to keep stable. Measured with the prototype: 25 s on all cores of this computer, 35 to 39 s when it may use only one or two. It needs no graphics card and no sound card. |
| 19-D4 | The browser check uses the installed Google Chrome through `playwright-core`. Nothing is downloaded (audit D-11). | `ubuntu-latest` has Google Chrome installed. A contributor without Chrome gets one clear sentence and exit code 2. |
| 19-D5 | A check that is known to fail is listed in the script with the plan that fixes it. The run fails when an unlisted check fails **and** when a listed check starts to pass. | The list cannot become stale. |
| 19-D6 | `npm run verify` stays free of a browser. `npm run smoke` is separate and needs a build. | Verify must work on every computer. |
| 19-D7 | `ARCHITECTURE.md` cites a file and a name, in the form `` `src/audio/audio-engine.ts#playChunk` ``, never a line number. | A test can check a name. Line numbers were wrong in half of the cases after one month. |
| 19-D8 | Documents do not repeat numbers that every change makes wrong (number of tests, modules, lines, kB). They name the command that prints them. | Same reason. |

## Who owns which document in wave 1

Phase 19 and Phase 20 run at the same time, so each document has one owner:

| Document | Owner |
|---|---|
| `ARCHITECTURE.md`, `README.md`, `SECURITY.md`, `.planning/REQUIREMENTS.md`, `docs/0-roadmap-poc-mvp.md`, `tests/architecture-doc.test.ts` | 19-03 |
| `CONTRIBUTING.md` | 19-02 |
| `docs/2-elevenlabs-wss-integration.md` | 20-01 |
| `docs/4-audio-and-barge-in.md` | 20-01, then 20-02 (they run one after the other in one worktree) |
| `docs/3-lip-sync-and-coarticulation.md` | 20-02 |
| `docs/1-architecture-and-3d-models.md` | 20-08 |

Plan 19-04 changes `package.json`, `package-lock.json` and `THIRD-PARTY-NOTICES.md` before this wave starts.

Two rules follow for all other plans of wave 1:

- They must not add or remove a file that calls `.emit('x'` or `.on('x'` for any event. The document test compares the event catalogue in `ARCHITECTURE.md` with the code.
- If they add a module or change a structure that `ARCHITECTURE.md` describes, they write the sentence for it into their summary under the heading `## For ARCHITECTURE.md`. The integrator adds it when 19-03 is merged, as the last plan of the wave.

## Traps

- `tests/language.test.ts` must stay ASCII. It would find its own word list, so the new word check has to skip this one file.
- The visual check of the integrator waits for the console text `Successfully loaded the rigged MetaPerson`. Keep the text. The level does not matter.
- `tests/language.test.ts` also checks every relative `.md` link in `docs/`, `README.md`, `ARCHITECTURE.md` and the `.md` files directly in `.planning/`.
- The smoke check must count drawn frames, not time. On two cores, 1.5 s passed without a single frame while the shaders compiled.

## Out of scope

- Screenshots or picture comparison in the repo. The visual lock stays a tool of the integrator.
- Checks on a real phone or in Firefox and Safari.
- A size limit for the bundle in CI. The build already warns above 700 kB, and the lazy studio is a candidate for the second iteration.
- A signed URL (audit D-13) and agent configuration in the repo (AP-13, second iteration).
