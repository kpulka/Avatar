# Third-party notices

This file lists the third-party software that this project depends on, with the license each one declares. The project's own license is in [LICENSE](LICENSE) (All Rights Reserved). Third-party components keep their own licenses.

## How the licenses were verified

- Audit date: 2026-12-25, for the lock file of plan 19-04; `axe-core` added and checked with plan 25-01.
- Source of truth: the `license` field in each package's own `package.json` under `node_modules/`, compared with the `license` field recorded in `package-lock.json` (lockfileVersion 3).
- Result: all 190 installed packages match their lockfile entry. No mismatches.

Re-audit the counts (Node.js, from the repository root; prints the count per declared license):

```bash
node -e "const l=require('./package-lock.json');const c={};for(const[k,m]of Object.entries(l.packages)){if(!k)continue;const v=typeof m.license==='string'?m.license:JSON.stringify(m.license);c[v]=(c[v]||0)+1}console.log(c)"
```

## Direct dependencies

| Package | Version | Scope | License | Declared in |
|---|---|---|---|---|
| `three` | 0.174.0 | runtime | MIT | `dependencies` |
| `cmu-pronouncing-dictionary` | 3.0.0 | build time and tests | ISC | `devDependencies` (data is used to build `src/lipsync/g2p/dict-en-pruned.json`) |
| `@types/three` | 0.174.0 | development | MIT | `devDependencies` |
| `@types/node` | 22.20.5 | development | MIT | `devDependencies` |
| `typescript` | 6.0.3 | development | Apache-2.0 | `devDependencies` |
| `vite` | 8.4.6 | development | MIT | `devDependencies` |
| `vitest` | 4.1.12 | development | MIT | `devDependencies` |
| `jsdom` | 29.1.1 | development | MIT | `devDependencies` |
| `playwright-core` | 1.66.1 | development | Apache-2.0 | `devDependencies` (browser checks; it downloads no browser) |
| `axe-core` | 4.14.1 | development | MPL-2.0 | `devDependencies` (accessibility rules in the browser probes) |
| `eslint` | 10.15.0 | development | MIT | `devDependencies` |
| `@eslint/js` | 10.0.1 | development | MIT | `devDependencies` |
| `typescript-eslint` | 8.74.0 | development | MIT | `devDependencies` |
| `jiti` | 2.7.0 | development | MIT | `devDependencies` (loads the TypeScript ESLint config) |
| `prettier` | 3.10.1 | development | MIT | `devDependencies` |

Only `three` is a runtime dependency. Every other direct dependency is used for building, linting, formatting or testing.

## Transitive dependencies

`package-lock.json` has 216 package entries (all direct and transitive packages, runtime and development), with these declared licenses:

| License | Entries |
|---|---|
| MIT | 159 |
| Apache-2.0 | 17 |
| MPL-2.0 | 13 |
| ISC | 9 |
| BSD-2-Clause | 8 |
| BSD-3-Clause | 4 |
| BlueOak-1.0.0 | 3 |
| MIT-0 | 2 |
| CC0-1.0 | 1 |

- 190 entries were installed and checked against their own `package.json`.
- 26 entries are platform-specific optional binaries (`@rolldown/binding-*`, `lightningcss-*`, `fsevents`) that were not installed on the audit machine. Their licenses were checked against the lockfile only (MIT, and MPL-2.0 for `lightningcss-*`).
- Flagged license: MPL-2.0 for `lightningcss` 1.33.0 and its 11 platform binaries. Vite 8 uses it to minimise the CSS. It runs only at build time, it is unmodified, and none of its code is in the production bundle. The MPL-2.0 asks for the source of changed MPL files only, so it does not affect the code of this project.
- Flagged license: MPL-2.0 for `axe-core`. The browser probes run it inside the page under test, unmodified. It is not part of the production bundle and not of the repository.
- No other copyleft license (GPL, LGPL, AGPL, EPL, or similar) and no unknown, missing or UNLICENSED license appears in the lockfile.

## Data and assets

| Item | Origin | License and status |
|---|---|---|
| `src/lipsync/g2p/dict-en-pruned.json` | Derived by `scripts/build-dict-en.mjs` from the `cmu-pronouncing-dictionary` package | The npm package is ISC. Its readme states that the underlying CMU Pronouncing Dictionary is public domain, created by Carnegie Mellon University. The upstream data license was not re-checked beyond that readme. |
| `public/models/avatar.glb` | MetaPerson avatar model, committed in the repository | Third-party asset. The terms of use were not verified in this repository. The owner accepted responsibility for the model license on 2026-11-19 (recorded in `.planning/phases/18-ci-security-hygiene/18-CONTEXT.md`). |

## Not distributed by this repository

These are used for local experiments only. They are gitignored and not part of the shipped project.

| Item | Location | Terms (from `a2f/README.md`) |
|---|---|---|
| NVIDIA Audio2Face-3D SDK | `a2f/sdk/` (cloned locally) | MIT for the SDK code |
| Audio2Face-3D model weights | downloaded locally into the SDK tree | NVIDIA Open Model License |
| Audio2Emotion v2.2 (A2E) | downloaded locally, gated | Click-through license from the model provider |
| Python virtual environment | `a2f/.venv/` | Depends on the installed packages |

NIM and NGC (NVIDIA AI Enterprise EULA) are not used.
