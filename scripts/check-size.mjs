// The weight of the page that a visitor loads, as gzip sends it. The model and the demo clip are not counted.
//   node scripts/check-size.mjs [folder with a build]     (default: dist)
// Exit code 1 above a limit, 2 without a build.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

/** The English word list: a data chunk of its own that every visit loads, too. It has its own limit. */
const isWordList = (file) => /(^|[\\/])dict-en[\w-]*\.js$/.test(file);

/** In kB of 1000 bytes, as Vite prints them. Measured when the limits were set: scripts 211, word list 64, styles 6. */
const LIMITS = [
  { name: 'scripts', counts: (file) => file.endsWith('.js') && !isWordList(file), limit: 230 },
  { name: 'word list', counts: isWordList, limit: 70 },
  { name: 'styles', counts: (file) => file.endsWith('.css'), limit: 12 },
];

const dist = resolve(process.argv[2] ?? 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error(`check-size: no build in ${dist}. Run "npm run build" first.`);
  process.exit(2);
}
const files = readdirSync(dist, { recursive: true });
let tooBig = false;
for (const { name, counts, limit } of LIMITS) {
  const own = files.filter(counts);
  const kB = own.reduce((sum, file) => sum + gzipSync(readFileSync(join(dist, file))).length, 0) / 1000;
  // Nothing found means that the build looks different now, not that the page weighs nothing.
  const fails = own.length === 0 || kB > limit;
  tooBig ||= fails;
  console.log(`${fails ? 'FAIL' : 'ok  '} ${name.padEnd(10)}${kB.toFixed(1).padStart(7)} kB gzip in ${own.length} files, limit ${limit}`);
}
process.exit(tooBig ? 1 : 0);
