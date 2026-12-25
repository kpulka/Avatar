/**
 * What the probes use: the built page in the installed Chrome, the scripted voice agent and a recorder inside the page.
 * `start()` comes first; `run.mjs` calls it.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { message, mockAgent } from '../smoke/mock-agent.mjs';
import { readFace } from '../smoke/read-face.mjs';
import { serveDist } from './serve.mjs';

export const AXE = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

/** How much longer a slow computer may take for what has to happen. Limits that a probe states are never stretched. */
const PATIENCE = Number(process.env.ACCEPTANCE_PATIENCE ?? 1);

/**
 * With a graphics card on Windows, as the probes were written. A CI machine has no card and no sound card, so it gets the
 * flags of the smoke check. Elsewhere Chrome chooses, and may fall back to software.
 */
function chromeFlags() {
  const media = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
  if (process.env.CI) return ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-audio-output', ...media];
  const picture =
    process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--enable-unsafe-swiftshader'];
  return [...picture, '--mute-audio', ...media];
}

export let dist;
export let pagesDist;
let server;
let face;
let browser;
/** A browser that, like the one of a visitor, plays nothing before the first click. Started only when a probe needs it. */
let strictBrowser = null;

const launch = (autoplay) =>
  chromium.launch({ channel: 'chrome', headless: true, args: [...chromeFlags(), `--autoplay-policy=${autoplay}`] });

/** Serves the build in `folder` and starts Chrome. */
export async function start(folder, pagesFolder) {
  dist = folder;
  pagesDist = pagesFolder;
  face = readFace(await readFile(join(dist, 'models/avatar.glb')));
  browser = await launch('no-user-gesture-required');
  server = await serveDist(dist);
}

export async function stop() {
  await browser.close();
  if (strictBrowser) await (await strictBrowser).close();
  await server.close();
}

/** Records scheduled audio, microphone tracks and prompt timing; runs in the page before any app code. */
function instrument(opts) {
  const R = (globalThis.__rec = {
    starts: [],
    stops: 0,
    mic: 0,
    tracks: [],
    ctx: null,
    contexts: [],
    loader: [],
    jaw: 0,
    jawNow: 0,
    faces: 0,
  });
  // Every context of the app, the one of the microphone too: a probe suspends them like a phone call does.
  globalThis.AudioContext = class extends globalThis.AudioContext {
    constructor(...args) {
      super(...args);
      R.contexts.push(this);
    }
  };
  const P = globalThis.AudioContext.prototype;
  const orig = P.createBufferSource;
  P.createBufferSource = function () {
    R.ctx = this;
    const src = orig.call(this);
    const start = src.start.bind(src);
    const stop = src.stop.bind(src);
    src.start = (t = 0, ...rest) => {
      R.starts.push({ at: t, dur: src.buffer?.duration ?? 0, now: this.currentTime, wall: performance.now(), stopped: false });
      src.__rec = R.starts.at(-1);
      return start(t, ...rest);
    };
    src.stop = (...a) => {
      R.stops++;
      if (src.__rec) src.__rec.stopped = true;
      return stop(...a);
    };
    return src;
  };
  // three.js sends all shape weights of the face in one call; so the mouth is visible without a hook in the app.
  const { uniform1fv } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.uniform1fv = function (location, values, ...rest) {
    if (values.length === opts.face.shapes) {
      R.faces++;
      R.jawNow = values[opts.face.jaw];
      R.jaw = Math.max(R.jaw, R.jawNow);
    }
    return uniform1fv.call(this, location, values, ...rest);
  };
  const md = navigator.mediaDevices;
  if (md) {
    const gum = md.getUserMedia.bind(md);
    md.getUserMedia = async (...args) => {
      R.mic++;
      if (opts.micDelay) await new Promise((r) => setTimeout(r, opts.micDelay));
      if (opts.micError && (!opts.micErrorOnce || R.mic === 1)) throw new DOMException('denied by the test', opts.micError);
      const s = await gum(...args);
      R.tracks.push(...s.getTracks());
      return s;
    };
  }
  new MutationObserver(() => {
    const l = document.querySelector('.loader-overlay');
    const text = l?.textContent?.trim();
    if (text && text !== R.loader.at(-1)) R.loader.push(text);
  }).observe(document, { subtree: true, childList: true, characterData: true });
}

/** A chunk of the voice. `extra.is_final` sets the end marker, which is left out otherwise. */
export const audio = (eventId, ms, extra = {}, text = 'Hello') => message.audio(eventId, ms, { text, isLast: extra.is_final ?? null });
export const agentText = message.agentResponse;
export const userText = message.userTranscript;

/** Waits until the condition is true, at most `ms`. Returns false when that does not happen. The limit is not stretched. */
export async function within(condition, ms) {
  const from = Date.now();
  for (;;) {
    if (await condition()) return true;
    if (Date.now() - from > ms) return false;
    await new Promise((r) => setTimeout(r, 40));
  }
}

/** The same for something that only has to happen: a slow computer gets more time. */
export const until = (condition, ms = 4000) => within(condition, ms * PATIENCE);

/** Browser contexts of the running probe; closed when it ends (each one holds a WebGL context and the model). */
const opened = new AsyncLocalStorage();

/** Runs one probe and closes what it opened. */
export async function withPages(run) {
  const contexts = [];
  try {
    return await opened.run(contexts, run);
  } finally {
    await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  }
}

/** Opens the app; `o.server(s, n)` scripts the voice agent for the n-th connection. */
export async function open(path = '', o = {}) {
  const from = o.strictSound ? await (strictBrowser ??= launch('document-user-activation-required')) : browser;
  const ctx = await from.newContext({
    viewport: { width: o.width ?? 1280, height: o.height ?? 800 },
    permissions: ['microphone'],
    reducedMotion: o.calm ? 'reduce' : 'no-preference',
  });
  opened.getStore()?.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000 * PATIENCE);
  const logs = [];
  const requests = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(`[${m.type()}] ${m.text()}`.slice(0, 300)));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('request', (r) => requests.push(r.url()));
  await page.addInitScript(instrument, { micDelay: o.micDelay ?? 0, micError: o.micError ?? null, micErrorOnce: !!o.micErrorOnce, face });
  if (o.theme)
    await page.addInitScript(
      (theme) => localStorage.setItem('avatar_settings_v1', JSON.stringify({ schemaVersion: 1, user: { theme } })),
      o.theme
    );
  if (o.route) await o.route(page);
  // With `noOpen` the socket never opens; with `server` the probe says what the agent does.
  const sockets = await mockAgent(page, o.noOpen ? () => new Promise(() => {}) : o.server);
  await page.goto(`${o.base ?? server.url}/${path}`, { waitUntil: 'load' });
  if (o.wait !== false) {
    await page.waitForFunction(
      () => {
        const l = document.querySelector('.loader-overlay');
        return (
          document.querySelector('.user-dock') &&
          (!l || l.classList.contains('hidden') || getComputedStyle(l).display === 'none' || getComputedStyle(l).visibility === 'hidden')
        );
      },
      undefined,
      { timeout: 60_000 * PATIENCE }
    );
    await page.waitForTimeout(350);
  }
  const btn = (re) => page.locator('.user-layer').getByRole('button', { name: re });
  const a = {
    page,
    ctx,
    logs,
    requests,
    sockets,
    start: btn(/start conversation/i),
    end: btn(/end conversation/i),
    interrupt: btn(/interrupt|skip|take your turn/i),
    mute: btn(/mute/i),
    demo: btn(/play demo|play a short demo/i),
    /** Text of every visible status element of the user layer. */
    status: () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.user-layer [role=status], .user-layer .state-chip')]
          .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
          .map((e) => e.textContent.trim())
          .join(' | ')
      ),
    alerts: () =>
      page.evaluate(() =>
        [...document.querySelectorAll('[role=alert]')]
          .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && e.textContent.trim())
          .map((e) => e.textContent.trim().slice(0, 90))
      ),
    rec: (f) => page.evaluate(f),
    starts: () => page.evaluate(() => globalThis.__rec.starts.length),
    openMics: () => page.evaluate(() => globalThis.__rec.tracks.filter((t) => t.readyState === 'live').length),
    mic: (n = 0) => (sockets[n]?.received ?? []).filter((m) => m.user_audio_chunk).length,
    caption: () =>
      page.evaluate(() => {
        const c = document.querySelector('.user-captions');
        if (!c || !c.getClientRects().length || getComputedStyle(c).visibility === 'hidden' || getComputedStyle(c).opacity === '0')
          return '';
        return c.innerText.trim();
      }),
    close: () => ctx.close(),
  };
  /** Starts a conversation and waits until the server has received the first message. */
  a.live = async () => {
    const n = sockets.length;
    await a.start.first().click();
    const ok = await until(
      () => sockets.length > n && sockets.at(-1).received.some((m) => m.type === 'conversation_initiation_client_data'),
      9000
    );
    if (!ok) throw new Error(`no conversation after the click on Start (connections: ${sockets.length})`);
    return ok;
  };
  a.sample = () =>
    page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Sample speech \(EN\)/.test(b.textContent)).click());
  return a;
}

/** The app inside an iframe of a page with the same origin. The host records what the widget tells it. */
export async function openHost(route, { width = 1000, height = 700, src = '/' } = {}) {
  const html =
    '<!doctype html><title>host</title><script>globalThis.__msg=[];addEventListener("message",(e)=>{if(e.data&&e.data.source==="avatar_widget")__msg.push(e.data.action)})</script>' +
    `<iframe src="${src}" width="${width}" height="${height}" allow="microphone; autoplay"></iframe>`;
  const a = await open('host.html', {
    wait: false,
    route: async (page) => {
      await page.route('**/host.html', (r) => r.fulfill({ contentType: 'text/html', body: html }));
      if (route) await route(page);
    },
  });
  return Object.assign(a, {
    messages: () => a.page.evaluate(() => globalThis.__msg),
    tell: (type) => a.page.evaluate((t) => document.querySelector('iframe').contentWindow.postMessage({ type: t }, '*'), type),
    frame: () => a.page.frames()[1],
    frameMics: () => a.page.frames()[1].evaluate(() => globalThis.__rec.tracks.filter((t) => t.readyState === 'live').length),
  });
}
