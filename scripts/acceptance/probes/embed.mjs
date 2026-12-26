// The avatar on the page of a customer: the guide (docs/8-embedding.md), and what a frame does not do.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { dist, open, openHost, until } from '../harness.mjs';
import { serveDist } from '../serve.mjs';

const AGENT = 'agent_of_the_customer';
const settings = (values) => (page) =>
  page.addInitScript((v) => localStorage.setItem('avatar_settings_v1', JSON.stringify({ schemaVersion: 1, ...v })), values);

/** What the guide says: copy the page and change the two lines at the top of its script. */
async function customerPage(avatar) {
  const example = await readFile(join(dist, 'embed-example.html'), 'utf8');
  const lines = [
    [/const AVATAR = .*/, `const AVATAR = '${avatar}/';`],
    [/const AGENT_ID = .*/, `const AGENT_ID = '${AGENT}';`],
  ];
  return lines.reduce((page, [from, to]) => {
    if (!from.test(page)) throw new Error(`the example page has no line ${from}`);
    return page.replace(from, to);
  }, example);
}

export default {
  'embed-guide-works': [
    'embed',
    'the page of the guide, on another origin, starts a call with one click and learns its phases, its start and its end with a length',
    async () => {
      const avatar = await serveDist(dist);
      const body = await customerPage(avatar.url);
      // A server of its own, no intercepted request: Chrome shows no frame of this computer in a page of unknown origin.
      const customer = createServer((_q, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(body));
      await new Promise((r) => customer.listen(0, '127.0.0.1', r));
      let a;
      try {
        a = await open('', {
          base: `http://localhost:${customer.address().port}`, // another port is another origin, another name another site
          wait: false,
          strictSound: true, // as for a visitor: the click on the page of the customer has to unlock the sound in the frame
          route: async (page) => {
            await page.addInitScript(() => {
              globalThis.__events = [];
              addEventListener(
                'message',
                (e) => e.data?.source === 'avatar_widget' && globalThis.__events.push({ origin: e.origin, ...e.data })
              );
            });
          },
        });
        const events = (action) => a.page.evaluate((name) => globalThis.__events.filter((e) => e.action === name), action);
        const button = a.page.locator('#call');
        const ready = await until(() => button.isEnabled(), 40000);
        await button.click();
        const live = await until(() => a.sockets[0]?.received.some((m) => m.user_audio_chunk), 8000);
        await a.page.waitForTimeout(1200);
        await button.click();
        await until(async () => (await events('avatar:conversation')).length === 2, 4000);
        const talks = (await events('avatar:conversation')).map((e) => e.payload);
        const phases = (await events('avatar:phase')).map((e) => e.payload.phase).join(' ');
        const [first] = await events('avatar:ready');
        const [begin, end] = talks;
        const news = await a.page.locator('#news').textContent();
        const ok =
          ready &&
          live &&
          first?.origin === avatar.url &&
          first.payload.version === 1 &&
          first.payload.config.agentId === AGENT &&
          phases === 'mic-prompt connecting live off' &&
          talks.length === 2 &&
          begin.state === 'started' &&
          begin.conversationId === 'smoke' &&
          end.state === 'ended' &&
          end.conversationId === 'smoke' &&
          end.reason === 'host' &&
          end.durationSec >= 1 &&
          end.durationSec < 60 &&
          /^Ended by: host/.test(news);
        const told = a.logs.filter((l) => /EmbedBridge|\[pageerror\]|smoke/.test(l));
        return [
          ok && told.length === 0,
          `ready: ${ready}; voice reached the server: ${live}; phases: ${phases}; conversations: ${JSON.stringify(talks)}; page says "${news}"; console: ${told.join(' || ') || 'nothing'}`,
        ];
      } finally {
        await a?.close(); // first: a server waits for its last connection
        await avatar.close();
        await new Promise((r) => customer.close(r));
      }
    },
  ],
  'embed-needs-an-own-agent': [
    'embed',
    'a frame without an agent id in its address calls nobody, although the build and the browser know one, and says why',
    async () => {
      const a = await openHost(settings({ studio: { agentId: 'agent_saved_in_this_browser' } }));
      const ready = await until(async () => (await a.messages()).includes('avatar:ready'), 40000);
      await a.tell('avatar:connect');
      await a.page.waitForTimeout(1500);
      const mics = await a.frame().evaluate(() => globalThis.__rec.mic);
      const start = await a
        .frame()
        .getByRole('button', { name: /start conversation/i })
        .count();
      const demo = await a
        .frame()
        .getByRole('button', { name: /play demo/i })
        .count();
      const why = a.logs.filter((l) => /agent_id/.test(l)).length;
      const refused = (await a.messages()).includes('avatar:error');
      return [
        ready && mics === 0 && a.sockets.length === 0 && start === 0 && demo === 1 && why === 1 && refused,
        `microphone requests: ${mics}; connections: ${a.sockets.length}; Start offered: ${start}; demo offered: ${demo}; hints in the console: ${why}; the host hears an error: ${refused}`,
      ];
    },
  ],
  'embed-has-no-studio': [
    'embed',
    'in a frame no visitor can open the Studio, unless the address of the frame opens it',
    async () => {
      const seen = async (src) => {
        const a = await openHost(settings({ user: { uiMode: 'studio' } }), { src });
        await until(async () => (await a.messages()).includes('avatar:ready'), 40000);
        const frame = a.frame();
        const studio = () => frame.locator('.studio-shell .right-drawer').isVisible();
        const atStart = await studio();
        const shortcut = async () => {
          await frame.locator('.user-settings-btn').press('Control+Shift+D'); // on a button, so that the frame has the focus
          await a.page.waitForTimeout(300);
          return studio();
        };
        if (atStart) return { atStart, byShortcut: [await shortcut(), await shortcut()] }; // the keys do reach the frame
        await frame.locator('.user-settings-btn').click();
        await frame.locator('.user-settings-form').waitFor();
        const inSettings = await frame.locator('.settings-studio-row').count();
        await a.page.keyboard.press('Escape');
        await frame.locator('.user-settings-form').waitFor({ state: 'hidden' });
        return { atStart, inSettings, byShortcut: await shortcut() };
      };
      const closed = await seen(`/?agent_id=${AGENT}`);
      const opened = await seen(`/?agent_id=${AGENT}&studio=1`);
      return [
        !closed.atStart && closed.inSettings === 0 && !closed.byShortcut && opened.atStart && opened.byShortcut?.join() === 'false,true',
        `without studio=1: ${JSON.stringify(closed)}; with it: ${JSON.stringify(opened)}`,
      ];
    },
  ],
};
