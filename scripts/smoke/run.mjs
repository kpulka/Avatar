/**
 * Browser smoke check. Opens the production build in the installed Google Chrome, talks to a scripted voice agent
 * (mock-agent.mjs) and looks at what a visitor would notice: does the avatar load, speak and stop?
 *
 *   npm run build && npm run smoke        (or: node scripts/smoke/run.mjs <folder with a build>)
 *
 * It needs no graphics card, no sound card and no network, and it never calls the real voice agent.
 *
 * Exit code 0: everything is as expected.
 *           1: a check failed, a known failure passes now, or the run took too long.
 *           2: it could not run, because there is no build or no Chrome.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { chromium } from 'playwright-core';
import { message, mockAgent } from './mock-agent.mjs';

/** Checks that fail today, with the plan that fixes them. A plan that fixes one removes its line. */
const KNOWN_FAILURES = {
  'demo-is-not-a-call': '21-02',
};

/** Limit for everything that has to happen. It is long because a busy computer is slow, not broken. */
const PATIENCE_MS = 30_000;
const TOTAL_LIMIT_MS = 180_000;

/** The same on every computer, so a run in CI and a run at your desk see the same page. */
const CHROME_FLAGS = [
  '--use-angle=swiftshader', // WebGL without a graphics card
  '--enable-unsafe-swiftshader', // Chrome wants this next to the line above
  '--disable-audio-output', // a silent sound device: the audio clock runs without a sound card
  '--autoplay-policy=no-user-gesture-required', // the audio clock runs from the start
  '--use-fake-device-for-media-stream', // a test tone as microphone
  '--use-fake-ui-for-media-stream', // no question whether the page may use it
];

const CONTENT_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

// ---- Start

const dist = resolve(process.argv[2] ?? 'dist');
if (!existsSync(join(dist, 'index.html'))) cannotRun(`no build in ${dist}. Run "npm run build" first.`);

const startedAt = Date.now();
setTimeout(() => {
  console.error(`smoke: stopped after ${TOTAL_LIMIT_MS / 1000} s, the next check did not end`);
  process.exit(1);
}, TOTAL_LIMIT_MS);

const face = readFace(readFileSync(join(dist, 'models/avatar.glb')));
const server = await serve(dist);
const browser = await startChrome();
let asExpected = true;

// ---- First visit: a conversation with the agent

const call = await visit('/');

await check('loads-clean', async () => {
  await call.waitForAvatar();
  assertClean(call);
});

await check('mouth-rests', async () => {
  // Drawn faces count, not only time: a small computer can need more than a second for one picture.
  const from = Date.now();
  await until(async () => (await call.look()).facesDrawn >= 40 && Date.now() - from > 1500);
  const { facesDrawn, widestJaw } = await call.look();
  assert(facesDrawn >= 40, `only ${facesDrawn} faces drawn`);
  assert(widestJaw < 0.05, `jaw ${widestJaw.toFixed(2)}`);
});

await check('start-reaches-live', async () => {
  await call.button(/start conversation/i).click();
  const chunks = () => (call.connections[0]?.received ?? []).filter((body) => body.user_audio_chunk).length;
  assert(await until(() => chunks() >= 3), `${call.connections.length} connections, ${chunks()} microphone chunks`);
});

await check('mouth-follows-speech', async () => {
  const agent = call.agent();
  agent.send(message.agentResponse('Hello there, nice to meet you.', 1));
  // 30 s, so that the sound cannot end by itself before the next check stops it.
  agent.send(message.audio(1, 30_000, { text: 'Hello there, nice to meet you. '.repeat(12) }));
  await until(async () => (await call.look()).widestJaw > 0.2);
  const { widestJaw } = await call.look();
  const captions = await call.captions();
  assert(widestJaw > 0.2 && captions.includes('nice to meet you'), `jaw ${widestJaw.toFixed(2)}, captions "${captions}"`);
});

await check('interrupt-stops-speech', async () => {
  const agent = call.agent();
  assert((await call.look()).soundsPlaying > 0, 'no sound was playing before the click');
  await call.button(/interrupt|skip/i).click();
  assert(await until(async () => (await call.look()).soundsPlaying === 0, 10_000), 'the sound goes on after the click');

  // The rest of the old answer was already on its way. The app reads its messages in order, so when it shows the
  // question of the visitor, it has read the two late chunks too.
  const { soundsStarted } = await call.look();
  agent.send(message.audio(1, 500));
  agent.send(message.audio(1, 500, { isLast: true }));
  agent.send(message.userTranscript('What can you do?', 2));
  assert(await until(async () => (await call.captions()).includes('What can you do?')), 'the captions do not show the question');
  await sleep(700);
  const late = (await call.look()).soundsStarted - soundsStarted;
  assert(late === 0, `${late} of 2 late chunks played after the click`);

  agent.send(message.audio(2, 500));
  assert(await until(async () => (await call.look()).soundsStarted > soundsStarted), 'the next answer is silent');
});

await check('hang-up-is-final', async () => {
  call.agent().hangUp();
  await until(async () => (await call.look()).openMicrophones === 0, 5000);
  await sleep(2500); // the app calls again one second after a lost connection, and this one is not lost
  const { openMicrophones } = await call.look();
  const isOver = call.connections.length === 1 && openMicrophones === 0;
  assert(isOver, `${call.connections.length} connections, ${openMicrophones} open microphones`);
});

await staysClean(call);

await call.page.close();

// ---- Second visit: somebody tries the studio, without a call

const studio = await visit('/?studio=1');

await check('studio-opens', async () => {
  await studio.waitForAvatar();
  const tabs = await studio.page.getByRole('tab').all();
  assert(tabs.length >= 4, `${tabs.length} tabs`);
  for (const tab of tabs) {
    await tab.click();
    const isOpen = (await tab.getAttribute('aria-selected')) === 'true';
    const errors = await studio.page.locator('.panel-error').count();
    assert(isOpen && errors === 0, `the tab "${await tab.innerText()}" ${isOpen ? 'shows an error' : 'does not open'}`);
  }
});

await check('demo-is-not-a-call', async () => {
  await studio.page.getByRole('tab', { name: 'Animation' }).click();
  // The page clicks and watches by itself: on a slow computer the short sentence could be over before a question
  // from here arrives.
  const offeredEnd = await studio.page.evaluate(async () => {
    const find = (area, name) =>
      [...document.querySelectorAll(`${area} button`)].find((button) => name.test(`${button.ariaLabel} ${button.textContent}`));
    find('.studio-shell', /sample speech \(en\)/i).click();
    for (let i = 0; i < 40; i++) {
      if (find('.user-layer', /end conversation/i)?.checkVisibility()) return true;
      await new Promise((done) => setTimeout(done, 50));
    }
    return false;
  });
  const spoke = await until(async () => (await studio.look()).widestJaw > 0.2);
  assert(spoke && !offeredEnd, `the mouth ${spoke ? 'moved' : 'did not move'}, the dock offered ${offeredEnd ? 'End' : 'Start'}`);
});

await staysClean(studio);

console.log(`SMOKE: ${asExpected ? 'as expected' : 'NOT as expected'}, ${((Date.now() - startedAt) / 1000).toFixed(0)} s`);
await browser.close();
process.exit(asExpected ? 0 : 1);

// ---- Helpers

function cannotRun(why) {
  console.error(`smoke: ${why}`);
  process.exit(2);
}

/** No error in the console and no failed request on this page, and no 404 since the start. */
function assertClean(visited) {
  const problems = [...visited.problems, ...server.notFound.map((path) => `404 for ${path}`)];
  assert(problems.length === 0, problems.join(' | '));
}

/** The last check of a visit: what went wrong after the page had loaded. */
function staysClean(visited) {
  return check('stays-clean', () => assertClean(visited));
}

/** Runs one check and prints its line. A check passes when it throws no error. The error says what was seen instead. */
async function check(id, run) {
  const from = Date.now();
  let seen = null;
  try {
    await run();
  } catch (error) {
    seen = stripVTControlCharacters(error.message).replace(/\s+/g, ' ').slice(0, 300);
  }
  const seconds = ((Date.now() - from) / 1000).toFixed(1);

  const plan = KNOWN_FAILURES[id];
  let verdict = 'ok';
  let note = '';
  if (seen !== null) {
    verdict = plan ? 'known' : 'FAILED';
    note = plan ? `${seen} (plan ${plan})` : seen;
  } else if (plan) {
    verdict = 'NOW PASSES';
    note = `remove it from KNOWN_FAILURES (plan ${plan})`;
  }
  if (verdict === 'FAILED' || verdict === 'NOW PASSES') asExpected = false;
  console.log(`${verdict.padEnd(12)}${id.padEnd(24)}${seconds.padStart(5)} s  ${note}`);
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

/** Asks again until the condition is true. Returns false when that does not happen within `limitMs`. */
async function until(condition, limitMs = PATIENCE_MS) {
  const end = Date.now() + limitMs;
  while (!(await condition())) {
    if (Date.now() > end) return false;
    await sleep(50);
  }
  return true;
}

async function startChrome() {
  try {
    return await chromium.launch({ channel: 'chrome', headless: true, args: CHROME_FLAGS });
  } catch (error) {
    const reason = error.message.split('\n')[0];
    return cannotRun(`Google Chrome could not be started. Install it, or run the other checks with "npm run verify".\n${reason}`);
  }
}

/** Serves the build on a free port of this computer. `notFound` collects the addresses that do not exist. */
async function serve(folder) {
  const notFound = [];
  const http = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const file = join(folder, pathname === '/' ? 'index.html' : pathname);
    try {
      const body = readFileSync(file);
      response.setHeader('content-type', CONTENT_TYPES[extname(file)] ?? 'application/octet-stream');
      response.end(body);
    } catch {
      notFound.push(pathname);
      response.writeHead(404).end();
    }
  });
  await new Promise((done) => http.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${http.address().port}`, notFound };
}

/**
 * The face is the mesh with the most shapes. Returns how many it has and which one opens the jaw.
 * A .glb file begins with 12 bytes of header, the length of its JSON part, 4 bytes for the type, and the JSON.
 */
function readFace(glb) {
  const jsonLength = glb.readUInt32LE(12);
  const { meshes } = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength));
  const shapeNames = meshes.map((mesh) => mesh.extras?.targetNames ?? []).sort((a, b) => b.length - a.length)[0];
  return { shapes: shapeNames.length, jaw: shapeNames.indexOf('jawOpen') };
}

/** Runs in the page before the app and writes down what a visitor hears and sees. The product needs no test hook. */
function record(face) {
  const log = { soundsStarted: 0, soundsEnded: 0, microphones: [], facesDrawn: 0, widestJaw: 0 };
  globalThis.__smoke = log;

  const { start } = AudioBufferSourceNode.prototype;
  AudioBufferSourceNode.prototype.start = function (...args) {
    log.soundsStarted += 1;
    this.addEventListener('ended', () => (log.soundsEnded += 1));
    return start.apply(this, args);
  };

  const { getUserMedia } = MediaDevices.prototype;
  MediaDevices.prototype.getUserMedia = async function (...args) {
    const stream = await getUserMedia.apply(this, args);
    log.microphones.push(...stream.getTracks());
    return stream;
  };

  // Each time three.js draws the face, it sends the weights of all its shapes to the graphics card in one call.
  const { uniform1fv } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.uniform1fv = function (location, values, ...rest) {
    if (values.length === face.shapes) {
      log.facesDrawn += 1;
      log.widestJaw = Math.max(log.widestJaw, values[face.jaw]);
    }
    return uniform1fv.call(this, location, values, ...rest);
  };
}

/** Opens the app like a new visitor and returns what the checks need to look and to act. */
async function visit(path) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  page.setDefaultTimeout(PATIENCE_MS);

  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('requestfailed', (request) => problems.push(`failed request to ${request.url()}: ${request.failure()?.errorText}`));
  page.on('console', (entry) => {
    if (entry.type() === 'error') problems.push(entry.text());
  });
  const isForeign = (url) => url.origin !== server.origin;
  await page.route(isForeign, (route) => {
    problems.push(`request to ${route.request().url()}`);
    return route.abort();
  });

  const connections = await mockAgent(page);
  await page.addInitScript(record, face);
  await page.goto(server.origin + path);

  const look = () =>
    page.evaluate(() => {
      const { soundsStarted, soundsEnded, microphones, facesDrawn, widestJaw } = globalThis.__smoke;
      const openMicrophones = microphones.filter((track) => track.readyState === 'live').length;
      return { soundsStarted, soundsPlaying: soundsStarted - soundsEnded, openMicrophones, facesDrawn, widestJaw };
    });

  return {
    page,
    problems,
    connections,
    /** What `record` has written down so far. */
    look,
    /** The scripted agent of the first call. */
    agent() {
      assert(connections.length > 0, 'the app has not called the agent');
      return connections[0];
    },
    /** A button of the user layer, found by the words on it. */
    button: (name) => page.locator('.user-layer').getByRole('button', { name }),
    captions: () => page.locator('.user-captions').innerText(),
    async waitForAvatar() {
      const loader = page.locator('.loader-overlay');
      const isThere = await until(async () => (await look()).facesDrawn > 0 && !(await loader.isVisible()));
      assert(isThere, `no avatar, the loader says "${await loader.innerText()}"`);
    },
  };
}
