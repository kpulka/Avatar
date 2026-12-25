/**
 * Browser probes: what a visitor should experience on a PRODUCTION build, with a scripted voice agent. Labels are
 * matched loosely, so a reworded button does not break a probe and a wrong behaviour does. The probes are in probes/.
 *
 *   npm run build && npm run acceptance
 *   npm run acceptance -- --only id,id   (also: --skip id,id  --group session,shell  --dist <build>
 *                                         --pages <build for /Avatar/>  --pages-at-once 3  --no-retry)
 *
 * It needs the installed Google Chrome. It never calls the real voice agent.
 * ACCEPTANCE_PATIENCE=3 gives a slow computer three times as long for what has to happen.
 *
 * Exit code 0: every probe that ran passes.
 *           1: a probe failed.
 *           2: nothing could run: no build, no Chrome, or a name that no probe has.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { start, stop, withPages } from './harness.mjs';
import captions from './probes/captions.mjs';
import embed from './probes/embed.mjs';
import pages from './probes/pages.mjs';
import playback from './probes/playback.mjs';
import protocol from './probes/protocol.mjs';
import session from './probes/session.mjs';
import shell from './probes/shell.mjs';
import studio from './probes/studio.mjs';

const probes = { ...session, ...protocol, ...playback, ...captions, ...shell, ...studio, ...embed, ...pages };

const opt = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? '') : fallback;
};
const list = (name) => opt(name, '').split(',').filter(Boolean);

function cannotRun(why) {
  console.error(`acceptance: ${why}`);
  process.exit(2);
}

const only = list('only');
const skip = list('skip');
const groups = list('group');
// A misspelled name would run nothing and still say that all is well.
const unknown = [
  ...[...only, ...skip].filter((id) => !probes[id]),
  ...groups.filter((group) => !Object.values(probes).some(([g]) => g === group)),
];
if (unknown.length) cannotRun(`no probe or group is called ${unknown.join(', ')}`);
const ids = Object.keys(probes).filter(
  (id) => (only.length === 0 || only.includes(id)) && !skip.includes(id) && (groups.length === 0 || groups.includes(probes[id][0]))
);
if (!ids.length) cannotRun('these options leave no probe to run');

const dist = resolve(opt('dist', 'dist'));
if (!existsSync(join(dist, 'index.html'))) cannotRun(`no build in ${dist}. Run "npm run build" first.`);
const pagesDist = opt('pages', '') && resolve(opt('pages'));
if (pagesDist && !existsSync(join(pagesDist, 'index.html'))) cannotRun(`no build in ${pagesDist}`);

const t0 = Date.now();
try {
  await start(dist, pagesDist);
} catch (error) {
  cannotRun(`could not start. Is Google Chrome installed?\n${error.message.split('\n')[0]}`);
}

const runProbe = async (id) => {
  const [, text, run] = probes[id];
  let ok = false;
  let info;
  try {
    [ok, info] = await withPages(run);
  } catch (e) {
    info = `probe error: ${String(e.message).split('\n')[0]}`;
  }
  return { id, ok, text, info };
};
// Several pages at a time: each page holds a WebGL context and a 12 MB model.
const results = [];
const queue = [...ids];
await Promise.all(
  Array.from({ length: Number(opt('pages-at-once', '3')) }, async () => {
    while (queue.length) results.push(await runProbe(queue.shift()));
  })
);
// Several probes measure time, and the computer may be busy. A failed probe runs once more, alone.
// The output says so: a probe that passes only the second time is a hint, not a proof.
if (!process.argv.includes('--no-retry')) {
  for (const r of results.filter((x) => x.ok === false)) {
    const again = await runProbe(r.id);
    if (again.ok) Object.assign(r, { ok: true, second: true, info: `${again.info}\n     SECOND RUN; the first one failed: ${r.info}` });
  }
}
await stop();
for (const id of ids) {
  const r = results.find((x) => x.id === id);
  console.log(`${r.ok === null ? 'SKIP' : r.ok ? 'PASS' : 'FAIL'} ${r.id.padEnd(34)} ${r.text}\n     ${r.info}`);
}
const failed = results.filter((r) => r.ok === false).length;
const passed = results.filter((r) => r.ok === true).length;
const second = results.filter((r) => r.second).length;
console.log(
  `\nACCEPTANCE: ${passed}/${passed + failed} pass${second ? ` (${second} only in the second run)` : ''} in ${((Date.now() - t0) / 1000).toFixed(0)}s`
);
process.exit(failed ? 1 : 0);
