// The page for the public: no agent id inside, "Play demo" instead of a conversation that nobody pays for.
//   npm run build:public                  for GitHub Pages, address /Avatar/ (or the value of BASE_PATH)
//   npm run build:public -- --at-root     for "npm run preview" and for browser checks
// Writes dist/, then reads it again and fails when something in it is not fit for the public.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');

/** Words of index.html, and what the public page says instead. It must not promise a conversation. */
const WORDS = [
  ['Talk to a 3D avatar in your browser', 'Meet a 3D avatar in your browser'],
  [
    'A 3D AI avatar you can talk to in the browser: live voice, matching lips, and you can interrupt it.',
    'A 3D AI avatar in your browser. It speaks a short recording made by AI, with matching lips and captions.',
  ],
];

const stop = (message) => {
  console.error(`build:public: ${message}`);
  process.exit(1);
};

const base = process.argv.includes('--at-root') ? '/' : (process.env.BASE_PATH ?? '/Avatar/');
if (!/^\/([\w.-]+\/)*$/.test(base))
  stop(`the base path must begin and end with a slash, got "${base}". Git Bash changes such values; use PowerShell.`);

// At least 20 characters: 'agent_response' in the same file is the name of an event.
const agentId = /'(agent_[A-Za-z0-9]{20,})'/.exec(readFileSync(join(ROOT, 'src/audio/agent-config.ts'), 'utf8'))?.[1];
if (!agentId) stop('no agent id found in src/audio/agent-config.ts, so this check would prove nothing.');

process.env.BASE_PATH = base;
process.env.VITE_PUBLIC_DEMO = '1';
await build({
  root: ROOT,
  logLevel: 'warn',
  plugins: [
    {
      name: 'public-words',
      transformIndexHtml: (html) =>
        WORDS.reduce((page, [from, to]) => {
          if (page.split(from).length !== 3) stop(`index.html must contain "${from}" exactly twice.`);
          return page.replaceAll(from, to);
        }, html),
    },
  ],
});

const files = readdirSync(DIST, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));
const problems = [];
let bytes = 0;
for (const file of files) {
  const content = readFileSync(file);
  bytes += content.length;
  // The message names the file, never the id.
  if (content.includes(agentId) || /agent_[A-Za-z0-9]{20,}/.test(content.toString('latin1')))
    problems.push(`${relative(DIST, file)} contains an agent id`);
}
const page = readFileSync(join(DIST, 'index.html'), 'utf8');
for (const [from, to] of WORDS) if (page.includes(from) || page.split(to).length !== 3) problems.push(`index.html does not say "${to}"`);
for (const [, address] of page.matchAll(/(?:src|href)="([^"]+)"/g))
  if (!address.startsWith(base)) problems.push(`index.html asks for ${address}`);
for (const name of ['models/avatar.glb', 'demo/demo-hello.wav', 'demo/demo-hello.json']) {
  const [from, to] = [join(ROOT, 'public', name), join(DIST, name)];
  if (!existsSync(from) || !existsSync(to) || !readFileSync(from).equals(readFileSync(to)))
    problems.push(`${name} is missing or different`);
}
if (problems.length) stop(`dist/ is not fit for the public:\n  ${problems.join('\n  ')}`);
console.log(`build:public: ok, for ${base}, ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB, no agent id`);
