// The page around the avatar: first screen, demo, layout, keyboard and accessibility.
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { agentText, audio, AXE, dist, open, openHost, until } from '../harness.mjs';
import { serveDist } from '../serve.mjs';

export default {
  'clean-load': [
    'shell',
    'the page loads without console errors and without calling a server on this computer',
    async () => {
      const a = await open('');
      await a.page.waitForTimeout(2200);
      const local = a.requests.filter((u) => /127\.0\.0\.1:8000|localhost:8000/.test(u));
      const errs = a.logs.filter((l) => /^\[(error|pageerror)\]/.test(l));
      return [local.length === 0 && errs.length === 0, `local requests: ${local.length}; errors: ${errs.join(' || ') || 'none'}`];
    },
  ],
  'no-dead-compare-panel': [
    'shell',
    'the visitor sees no comparison panel that cannot work in this build',
    async () => {
      const a = await open('');
      const n = await a.page.locator('.user-layer .user-algo').count();
      return [n === 0, `comparison panels in the user layer: ${n}`];
    },
  ],
  'esc-keeps-ui': [
    'shell',
    'pressing Escape on the main screen does not hide the whole interface',
    async () => {
      const a = await open('');
      await a.page.keyboard.press('Escape');
      await a.page.waitForTimeout(150);
      const hidden = await a.page.evaluate(() => document.body.classList.contains('presentation-mode'));
      return [!hidden, `presentation mode after Esc: ${hidden}`];
    },
  ],
  'presentation-focus': [
    'shell',
    'in presentation mode the keyboard never lands on an invisible control',
    async () => {
      const a = await open('');
      await a.page.keyboard.press('h');
      await a.page.waitForTimeout(500);
      const on = await a.page.evaluate(() => document.body.classList.contains('presentation-mode'));
      const bad = [];
      for (let i = 0; i < 10; i++) {
        await a.page.keyboard.press('Tab');
        const r = await a.page.evaluate(() => {
          const e = document.activeElement;
          if (!e || e === document.body || e.tagName === 'CANVAS') return null;
          for (let n = e; n instanceof Element; n = n.parentElement) {
            const c = getComputedStyle(n);
            if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) return e.className || e.tagName;
          }
          return null;
        });
        if (r) bad.push(r);
      }
      await a.page.keyboard.press('Escape');
      await a.page.waitForTimeout(100);
      const off = !(await a.page.evaluate(() => document.body.classList.contains('presentation-mode')));
      return [
        on && off && bad.length === 0,
        `H enters: ${on}; Esc leaves: ${off}; focus on invisible controls: ${[...new Set(bad)].join(', ') || 'none'}`,
      ];
    },
  ],
  'idle-explains': [
    'shell',
    'the first screen says what this is, and that the visitor talks to an AI',
    async () => {
      const a = await open('');
      const h = await a.page.evaluate(() => {
        const e = document.querySelector('h1');
        return e && e.getClientRects().length ? e.textContent.trim() : '';
      });
      const meta = await a.page.evaluate(() => document.querySelector('meta[name=description]')?.content ?? '');
      // EU AI Act, Article 50: visible text, not only the brand name.
      const ai = await a.page.evaluate(() => /\bAI\b|artificial intelligence/i.test(document.body.innerText.replace(/avatar\s*ai/gi, '')));
      return [h.length > 8 && meta.length > 20 && ai, `h1: "${h}"; description: "${meta.slice(0, 80)}"; says that it is an AI: ${ai}`];
    },
  ],
  'idle-explains-in-iframe': [
    'shell',
    'also in a small frame of another page the first screen says what this is and what to do',
    async () => {
      const a = await openHost(undefined, { width: 400, height: 600 });
      await until(async () => (await a.messages()).includes('avatar:ready'), 40000);
      await a.page.waitForTimeout(600);
      const r = await a.frame().evaluate(() => {
        const seen = (e) =>
          e.getClientRects().length > 0 &&
          getComputedStyle(e).visibility !== 'hidden' &&
          e.getBoundingClientRect().bottom <= innerHeight + 1;
        const h = document.querySelector('h1');
        const act = [...document.querySelectorAll('.user-layer button')].some(
          (e) => seen(e) && /start conversation|play demo/i.test(e.textContent)
        );
        const how = [...document.querySelectorAll('.user-layer p')].some((e) => seen(e) && /agent/i.test(e.textContent));
        return {
          h1: h && seen(h) ? h.textContent.trim() : '',
          act,
          how,
          ai: /\bAI\b|artificial intelligence/i.test(document.body.innerText.replace(/avatar\s*ai/gi, '')),
        };
      });
      return [
        r.h1.length > 8 && r.ai && (r.act || r.how),
        `h1: "${r.h1}"; says that it is an AI: ${r.ai}; a button to begin: ${r.act}; or an instruction: ${r.how}`,
      ];
    },
  ],
  'avatar-missing-is-honest': [
    'shell',
    'when the avatar file is missing the visitor gets an error, not a faceless egg with a Start button',
    async () => {
      const a = await open('', { wait: false, route: (p) => p.route('**/avatar*.glb', (r) => r.fulfill({ status: 404, body: '' })) });
      const err = await until(
        async () =>
          /not|could|fail|error/i.test((await a.rec(() => document.querySelector('.loader-overlay:not(.hidden)')?.textContent)) ?? ''),
        8000
      );
      const enabled = (await a.start.count()) > 0 && (await a.start.first().isEnabled());
      return [err && !enabled, `error shown: ${err}; Start enabled: ${enabled}`];
    },
  ],
  'progress-is-true': [
    'shell',
    'the loading percentage never exceeds 100 on a host that compresses files',
    async () => {
      const glb = gzipSync(await readFile(join(dist, 'models/avatar.glb')), { level: 1 });
      const { createServer } = await import('node:http');
      const slow = createServer((_q, res) => {
        res.writeHead(200, {
          'content-type': 'model/gltf-binary',
          'content-encoding': 'gzip',
          'content-length': glb.length,
          'access-control-allow-origin': '*',
        });
        let i = 0;
        const tick = () => {
          if (i >= glb.length) return res.end();
          res.write(glb.subarray(i, (i += 400000)));
          setTimeout(tick, 60);
        };
        tick();
      });
      await new Promise((r) => slow.listen(0, '127.0.0.1', r));
      // The app requests its own origin; a second static server answers with the compressed, slow file.
      const front = await serveDist(dist, '/', { '/models/avatar.glb': slow.address().port });
      const a = await open('', { base: front.url });
      const texts = await a.rec(() => globalThis.__rec.loader);
      const pct = texts.map((t) => Number(/(\d+)\s*%/.exec(t)?.[1])).filter(Number.isFinite);
      slow.close();
      await front.close();
      const max = Math.max(0, ...pct);
      const monotonic = pct.every((v, i) => i === 0 || v >= pct[i - 1]);
      return [pct.length > 3 && max <= 100 && monotonic, `percentages seen: ${pct.length}, max ${max}, rising: ${monotonic}`];
    },
  ],
  'play-demo': [
    'shell',
    'a visitor without microphone and agent can make the avatar speak with one click: sound, lips and captions',
    async () => {
      const a = await open('', { strictSound: true });
      const n = await a.demo.count();
      if (!n) return [false, 'no "Play demo" button'];
      const early = await a.rec(() => globalThis.__rec.starts.length);
      const clicked = await a.rec(() => performance.now());
      await a.demo.first().click();
      // The clock of the sound must run: in a browser with the normal rules it stands still until a click unlocks it.
      const runs = await until(
        () =>
          a.rec(() => {
            const R = globalThis.__rec;
            return R.starts.length > 0 && R.ctx.state === 'running' && R.ctx.currentTime > R.starts[0].at + 1.2;
          }),
        6000
      );
      const words = (await a.caption()).replace(/\s+/g, ' ');
      const wait = (await a.rec(() => globalThis.__rec.starts[0]?.wall ?? Infinity)) - clicked;
      const jaw = await a.rec(() => globalThis.__rec.jaw);
      const mic = await a.rec(() => globalThis.__rec.mic);
      return [
        early === 0 && runs && wait <= 2500 && /digital person|hello/i.test(words) && jaw > 0.15 && mic === 0 && a.sockets.length === 0,
        `sound runs: ${runs}, ${(wait / 1000).toFixed(1)} s after the click; caption: "${words.slice(0, 80)}"; jaw opens to ${jaw.toFixed(2)}; microphone requests: ${mic}; connections: ${a.sockets.length}`,
      ];
    },
  ],
  'start-during-demo': [
    'shell',
    'while the demo plays the visitor can start a conversation; the demo stops and does not come back',
    async () => {
      const a = await open('');
      if (!(await a.demo.count())) return [false, 'no "Play demo" button'];
      await a.demo.first().click();
      const plays = await until(async () => (await a.starts()) > 0, 4000);
      const offered = (await a.start.count()) > 0 && (await a.start.first().isEnabled());
      if (!plays || !offered) return [false, `demo plays: ${plays}; Start offered meanwhile: ${offered}`];
      const before = await a.starts();
      await a.live();
      await a.page.waitForTimeout(1200);
      const r = await a.rec(() => ({
        n: globalThis.__rec.starts.length,
        stopped: globalThis.__rec.starts.every((s) => s.stopped || s.at + s.dur < globalThis.__rec.ctx.currentTime),
      }));
      return [
        r.n === before && r.stopped && a.sockets.length === 1,
        `demo silent: ${r.stopped}; demo sounds after the start: ${r.n - before}; conversations: ${a.sockets.length}`,
      ];
    },
  ],
  'labels-at-small-width': [
    'shell',
    'the dock buttons keep their text on a small laptop and on a phone',
    async () => {
      const out = [];
      for (const [width, height] of [
        [1152, 648],
        [390, 844],
      ]) {
        const a = await open('', { width, height });
        out.push(
          await a.page.evaluate(() => {
            const l = document.querySelector('.user-dock .btn-call .btn-label');
            return !!l && l.getClientRects().length > 0 && l.getBoundingClientRect().width > 10;
          })
        );
        await a.close();
      }
      return [out.every(Boolean), `label visible at 1152 and 390 px: ${out.join(', ')}`];
    },
  ],
  'no-overlap': [
    'shell',
    'status, captions, dock and messages do not cover each other or the face while the avatar speaks',
    async () => {
      const bad = [];
      for (const [width, height] of [
        [1440, 900],
        [1152, 648],
        [390, 844],
      ]) {
        const a = await open('', { width, height });
        await a.live();
        a.sockets[0].send(agentText('A short answer that is long enough to fill more than one line on a phone.', 1));
        a.sockets[0].send(audio(1, 1500, {}, 'A short answer that is long enough to fill more than one line on a phone.'));
        await a.page.waitForTimeout(500);
        const r = await a.page.evaluate(() => {
          const W = innerWidth;
          const H = innerHeight;
          const box = (n, s) =>
            [...document.querySelectorAll(s)]
              .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
              .map((e) => ({ n, r: e.getBoundingClientRect() }));
          const all = [
            ...box('status', '.user-status, .state-chip'),
            ...box('captions', '.user-captions'),
            ...box('dock', '.user-dock'),
            ...box('compare', '.user-algo'),
            ...box('banner', '.conn-error'),
            ...box('toast', '.toast'),
            ...box('gear', '.user-settings-btn'),
          ];
          const head = { left: W / 2 - 0.1 * H, right: W / 2 + 0.1 * H, top: 0.24 * H, bottom: 0.53 * H };
          const hit = (p, q) =>
            Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1;
          const res = [];
          for (let i = 0; i < all.length; i++) {
            if (all[i].r.left < -1 || all[i].r.right > W + 1 || all[i].r.bottom > H + 1) res.push(`${all[i].n} leaves the screen`);
            if (hit(all[i].r, head)) res.push(`${all[i].n} covers the face`);
            for (let j = i + 1; j < all.length; j++)
              if (all[i].n !== all[j].n && hit(all[i].r, all[j].r)) res.push(`${all[i].n}/${all[j].n}`);
          }
          return res;
        });
        if (r.length) bad.push(`${width}x${height}: ${r.join(', ')}`);
        await a.close();
      }
      return [bad.length === 0, bad.join('; ') || 'no overlap at three sizes'];
    },
  ],
  'axe-clean': [
    'shell',
    'automatic accessibility check finds nothing at idle, while speaking and with an error',
    async () => {
      const out = [];
      const check = async (a, label) => {
        await a.page.evaluate(AXE);
        const v = await a.page.evaluate(async () =>
          (await globalThis.axe.run(document, { resultTypes: ['violations'] })).violations.map((x) => `${x.id} x${x.nodes.length}`)
        );
        if (v.length) out.push(`${label}: ${v.join(', ')}`);
      };
      const a = await open('');
      await check(a, 'idle');
      await a.live();
      a.sockets[0].send(agentText('Hello there.', 1));
      a.sockets[0].send(audio(1, 2500, {}, 'Hello there.'));
      await a.page.waitForTimeout(300);
      await check(a, 'speaking');
      await a.close();
      const b = await open('', { micError: 'NotAllowedError' });
      await b.start.first().click();
      await b.page.waitForTimeout(500);
      await check(b, 'error');
      return [out.length === 0, out.join('; ') || 'no violations in three states'];
    },
  ],
};
