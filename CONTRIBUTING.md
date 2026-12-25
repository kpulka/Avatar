# Contributing

Thanks for your interest. This project is **All Rights Reserved** (see [LICENSE](LICENSE)). Contributions are accepted at the owner's discretion, and no contributor license terms are defined yet, so open an issue before starting any larger change.

## Prerequisites

- Node.js 20.19 or newer (ESLint 10 sets that floor; CI runs Node 22).
- A WebGL-capable browser for manual checks.

## Setup and commands

Run these from the repository root:

```bash
npm install          # or `npm ci` for a reproducible install from package-lock.json
npm run dev          # dev server on http://localhost:5310 (port pinned in vite.config.ts)
npm test             # vitest: unit tests plus the language gate
npm run build        # tsc (strict) followed by the Vite production build
npm run build:public # the page for visitors: no agent ID inside, address /Avatar/, checks its own result
npm run typecheck    # tsc over src AND tests (tsconfig.test.json)
npm run lint         # ESLint, zero warnings, includes the import-layer rule
npm run format:check # Prettier (npm run format rewrites)
npm run verify       # all of the above in one chain
npm run smoke        # opens the build in Google Chrome and talks to a scripted voice agent (build first)
npm run acceptance   # the browser probes: what a visitor should experience (build first)
npm run check:size   # fails when the scripts or styles of a build got too heavy (build first)
```

The build runs `tsc` over `src` only; `npm run typecheck` also covers the tests.

`npm run smoke` needs an installed Google Chrome and never talks to the real voice agent. It prints one line per check: `ok` (passes), `known` (fails today, and the named plan fixes it), `FAILED` (should pass) or `NOW PASSES` (a known failure is fixed, so remove its line from `KNOWN_FAILURES` in `scripts/smoke/run.mjs`). The last two make the command fail.

## When to run which check

| You changed | Run |
|---|---|
| Anything | `npm run verify` |
| Code that runs in the page | `npm run build`, then `npm run smoke` (seconds) |
| What a visitor sees or does: a call, sound, captions, layout, the demo, the frame | `npm run build`, then `npm run acceptance` (a few minutes) |
| The public build, or a dependency of the page | `npm run build:public -- --at-root`, then `npm run check:size` and the probes that CI runs on it (`.github/workflows/ci.yml`) |

While you work, run only the probes of your change: `npm run acceptance -- --only play-demo` or `-- --group captions`. The probes are in `scripts/acceptance/probes/`, one file for each group. A failed probe runs once more, alone, and the output says so (`--no-retry` turns that off).

The probe `sub-path-build` needs a second build for `/Avatar/` and is skipped without it. `npm run build:public` writes that build to `dist/`; keep a copy and build again:

```bash
npm run build:public && mv dist dist-pages
npm run build
npm run acceptance -- --pages dist-pages
```

On Windows the probes use the graphics card. With the variable `CI` set they run with software rendering, as on GitHub. `ACCEPTANCE_PATIENCE=3` gives a slow computer three times as long for what has to happen; a limit that a probe states stays.

## Gates a change must pass

Before you open a pull request, run locally:

1. `npm run verify` exits 0 (typecheck, tests, build, lint, format check).
2. Within it, `npm test` exits 0. This includes the language gate in `tests/language.test.ts`, which requires English text in the enforced scopes (README, `docs/`, root documents) and resolves relative `.md` links.

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run build` and `npm run smoke` on every push to `master` and every pull request. A second job then builds the public page, checks its size and runs the probes that fit it. Run the same commands locally before you push.

## Language

All documentation, code comments, UI strings and test names are in English. Phases 1 to 11 are kept in Polish as a historical record. Do not translate them unless the owner asks for it.

## Process

The project is planned and tracked with GSD (Get Shit Done). The decision log and phase map are in [`.planning/README.md`](.planning/README.md). You do not need the planning tooling to contribute. If you change behaviour, say which phase or issue it relates to in the commit message.

## Pull request rules

- Keep each commit focused, and use the Conventional Commits style that the history uses, for example `fix(lipsync): ...` or `docs(readme): ...`.
- Write commit messages and pull request text in English.
- Keep the gates above green.
- Do not commit local-only or generated artifacts. The following are already ignored in `.gitignore` and must stay out of the repository: `a2f/sdk/` (the NVIDIA Audio2Face SDK clone), `a2f/.venv/`, `node_modules/`, `dist/`, and `.env*` files with secrets.
- Do not add model or binary assets (other than the committed `public/models/avatar.glb`) without discussing them first.

## Security

Report vulnerabilities as described in [SECURITY.md](SECURITY.md), not in a public issue.
