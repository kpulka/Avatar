// A call from Start to the end: status, microphone, connection, hang-up, and the widget inside a frame.
import { agentText, audio, open, openHost, until, userText, within } from '../harness.mjs';

/** The page in a frame, with an invented agent in the address: these probes are about a frame that may call. */
const CALLABLE = '/?agent_id=agent_of_the_probes';

export default {
  'no-listening-before-connected': [
    'session',
    'the status does not claim to listen while the voice server has not answered yet',
    async () => {
      const a = await open('', { noOpen: true });
      await a.start.first().click();
      await a.page.waitForTimeout(900);
      const s = await a.status();
      return [!/listening|your turn/i.test(s), `status while connecting: "${s}"`];
    },
  ],
  'silent-server-fails-fast': [
    'session',
    'a voice server that never answers leads to a clear error within 11 s, with a way to start again',
    async () => {
      const a = await open('', { noOpen: true });
      await a.start.first().click();
      const t = Date.now();
      const ok = await within(async () => (await a.alerts()).length > 0, 11000);
      return [
        ok && (await a.start.count()) > 0 && (await a.openMics()) === 0,
        `alert after ${((Date.now() - t) / 1000).toFixed(1)} s: ${ok}; status "${await a.status()}"; open microphones: ${await a.openMics()}`,
      ];
    },
  ],
  'server-without-greeting-fails-fast': [
    'session',
    'a server that opens the socket but never sends the metadata also leads to an error within 11 s',
    async () => {
      const a = await open('', { server: () => {} });
      await a.start.first().click();
      const ok = await within(async () => (await a.alerts()).length > 0, 11000);
      return [ok, `alert: ${ok}; status "${await a.status()}"`];
    },
  ],
  'agent-hangup': [
    'session',
    'when the agent ends the call the app does not call it again, and the microphone is released',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(audio(1, 300, { is_final: true }));
      await a.page.waitForTimeout(500);
      await a.sockets[0].close(1000, 'agent ended the call');
      await a.page.waitForTimeout(2800);
      const mics = await a.openMics();
      return [
        a.sockets.length === 1 && mics === 0 && (await a.start.count()) > 0,
        `conversations opened: ${a.sockets.length}; open microphones: ${mics}; Start offered: ${(await a.start.count()) > 0}`,
      ];
    },
  ],
  'reconnect-visible': [
    'session',
    'when the connection drops the user sees that the app is reconnecting',
    async () => {
      const a = await open('');
      await a.live();
      await a.sockets[0].close(1011, 'drop');
      const seen = await within(async () => /connect/i.test(await a.status()), 900);
      const back = await until(() => a.sockets.length === 2, 4000);
      return [seen && back, `status after the drop: "${await a.status()}"; reconnected: ${back}`];
    },
  ],
  'listening-after-answer': [
    'session',
    'when the answer has been spoken the status returns to the user on its own',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(audio(10, 500, { is_final: true }));
      const spoke = await until(async () => /speaking/i.test(await a.status()), 1500);
      const back = await until(async () => /listening|your turn/i.test(await a.status()), 3000);
      return [spoke && back, `speaking shown: ${spoke}; back to the user: ${back} (now "${await a.status()}")`];
    },
  ],
  'listening-after-answer-without-flag': [
    'session',
    'the same without the is_final flag',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(audio(10, 500));
      const spoke = await until(async () => /speaking/i.test(await a.status()), 1500);
      const back = await until(async () => /listening|your turn/i.test(await a.status()), 3000);
      return [spoke && back, `speaking shown: ${spoke}; back to the user: ${back}`];
    },
  ],
  'no-flicker-inside-an-answer': [
    'session',
    'the status stays "speaking" while one answer arrives in several chunks',
    async () => {
      const a = await open('');
      await a.live();
      await a.page.evaluate(() => {
        globalThis.__st = [];
        setInterval(() => {
          const s = [...document.querySelectorAll('.user-layer [role=status], .user-layer .state-chip')]
            .map((e) => e.textContent.trim())
            .join('|');
          if (s !== globalThis.__st.at(-1)) globalThis.__st.push(s);
        }, 15);
      });
      for (let i = 0; i < 6; i++) {
        a.sockets[0].send(audio(10 + i, 300, i === 5 ? { is_final: true } : {}));
        await a.page.waitForTimeout(260);
      }
      const seq = (await a.page.evaluate(() => globalThis.__st))
        .map((s) => (/speaking/i.test(s) ? 'S' : /listening|your turn/i.test(s) ? 'L' : 'x'))
        .join('');
      return [/S/.test(seq) && !/S[^S]+S/.test(seq), `sequence: ${seq}`];
    },
  ],
  'mute-reset': [
    'session',
    'a new conversation after a muted one sends the microphone again',
    async () => {
      const a = await open('');
      await a.live();
      await a.mute.first().click();
      await a.page.waitForTimeout(150);
      await a.end.first().click();
      await a.page.waitForTimeout(200);
      await a.live();
      const ok = await until(() => a.mic(1) > 2, 2500);
      return [ok, `microphone chunks in the second conversation: ${a.mic(1)}`];
    },
  ],
  'mute-stops-the-voice': [
    'session',
    'while muted no voice reaches the server',
    async () => {
      const a = await open('');
      await a.live();
      await until(() => a.mic(0) > 1, 2500);
      await a.mute.first().click();
      await a.page.waitForTimeout(200);
      const from = a.sockets[0].received.length;
      await a.page.waitForTimeout(900);
      const loud = a.sockets[0].received
        .slice(from)
        .filter((m) => m.user_audio_chunk && Buffer.from(m.user_audio_chunk, 'base64').some((b) => b !== 0)).length;
      return [loud === 0, `non-silent chunks sent while muted: ${loud}`];
    },
  ],
  'demo-does-not-open-mic': [
    'session',
    'a sample phrase in Studio never turns the call button into something that opens the microphone',
    async () => {
      const a = await open('?studio=1');
      await a.sample();
      await a.page.waitForTimeout(400);
      const offered = (await a.end.count()) > 0 && (await a.end.first().isEnabled());
      if (offered) await a.end.first().click();
      await a.page.waitForTimeout(500);
      const mic = await a.rec(() => globalThis.__rec.mic);
      const played = await a.starts();
      return [mic === 0 && played > 0, `sound started: ${played}; "End conversation" offered: ${offered}; microphone requests: ${mic}`];
    },
  ],
  'demo-in-session-keeps-end': [
    'session',
    'a sample phrase during a live conversation does not make the app look disconnected',
    async () => {
      const a = await open('?studio=1');
      await a.live();
      await a.page.waitForTimeout(300);
      await a.sample();
      await a.page.waitForTimeout(3400);
      const before = a.mic(0); // of the first connection
      const sending = await until(() => a.mic(0) > before + 2, 2000);
      const end = (await a.end.count()) > 0;
      const played = await a.starts();
      return [
        end && sending && played > 0 && a.sockets.length === 1,
        `sample played: ${played > 0}; microphone still sending: ${sending}; End offered: ${end}; conversations: ${a.sockets.length}`,
      ];
    },
  ],
  'start-stop-start-in-prompt': [
    'session',
    'Start, cancel, Start while the browser asks for the microphone ends in one live conversation',
    async () => {
      const a = await open('', { micDelay: 700 });
      const primary = a.page.locator('.user-dock .btn-call');
      for (let i = 0; i < 3; i++) {
        await primary.first().click();
        await a.page.waitForTimeout(90);
      }
      const live = await until(() => a.sockets.some((s) => s.received.length > 0), 3000);
      await a.page.waitForTimeout(500);
      const mics = await a.openMics();
      return [
        live && a.sockets.length === 1 && mics === 1 && (await a.end.count()) > 0,
        `connected: ${live}; conversations: ${a.sockets.length}; open microphones: ${mics}`,
      ];
    },
  ],
  'mic-prompt-is-named': [
    'session',
    'while the browser asks for the microphone the screen says so',
    async () => {
      const a = await open('', { micDelay: 1200 });
      await a.start.first().click();
      await a.page.waitForTimeout(350);
      const s = await a.status();
      return [/microphone/i.test(s), `status during the prompt: "${s}"`];
    },
  ],
  'mic-denied-one-message': [
    'session',
    'a blocked microphone gives exactly one message, and it is gone after the next success',
    async () => {
      const a = await open('', { micError: 'NotAllowedError' });
      await a.start.first().click();
      await until(async () => (await a.alerts()).length > 0, 3000);
      await a.page.waitForTimeout(300);
      const n = await a.alerts();
      return [n.length === 1 && /microphone/i.test(n[0]), `visible messages: ${n.length} ${JSON.stringify(n)}`];
    },
  ],
  'mic-retry-works': [
    'session',
    'blocked microphone, then allowed: Try again starts one conversation, the message is gone, End frees the microphone',
    async () => {
      const a = await open('', { micError: 'NotAllowedError', micErrorOnce: true });
      await a.start.first().click();
      const told = await until(async () => (await a.alerts()).length > 0, 3000);
      const again = a.page.locator('[role=alert]').getByRole('button', { name: /try again|start again/i });
      if (!(await again.count())) return [false, `message shown: ${told}; no button to try again in it`];
      await again.first().click();
      const live = await until(() => a.mic(0) > 1, 5000);
      const open1 = await a.openMics();
      const left = await a.alerts();
      if (await a.end.count()) await a.end.first().click();
      const freed = await until(async () => (await a.openMics()) === 0, 2000);
      return [
        told && live && a.sockets.length === 1 && open1 === 1 && left.length === 0 && freed,
        `voice reached the server after Try again: ${live}; conversations: ${a.sockets.length}; open microphones: ${open1}; messages left: ${left.length}; released by End: ${freed}`,
      ];
    },
  ],
  'hangup-heard-to-the-end': [
    'session',
    'when the agent says goodbye and hangs up, the last sentence is heard and its caption stays until it is over',
    async () => {
      const a = await open('');
      await a.live();
      const bye = 'It was nice to talk to you. Goodbye, my friend.';
      a.sockets[0].send(agentText(bye, 1));
      a.sockets[0].send(audio(1, 2600, { is_final: true }, bye));
      await until(async () => (await a.starts()) === 1);
      await a.page.waitForTimeout(300);
      await a.sockets[0].close(1000, 'agent ended the call');
      await a.page.waitForFunction(
        () => {
          const R = globalThis.__rec;
          return R.ctx.currentTime - R.starts[0].at > 2.35;
        },
        undefined,
        { polling: 10 }
      );
      const c = (await a.caption()).replace(/\s+/g, ' ');
      const cut = await a.rec(() => globalThis.__rec.starts[0].stopped);
      return [!cut && /goodbye, my/i.test(c), `sound cut: ${cut}; caption near the end: "${c.slice(0, 120)}"`];
    },
  ],
  'embed-conversation-works': [
    'session',
    'an embedding page is told "ready" and can then start and end a conversation',
    async () => {
      const a = await openHost(undefined, { src: CALLABLE });
      const ready = await until(async () => (await a.messages()).includes('avatar:ready'), 40000);
      await a.tell('avatar:connect');
      const live = await until(() => a.sockets[0]?.received.some((m) => m.user_audio_chunk), 6000);
      await a.tell('avatar:disconnect');
      const closed = await until(async () => (await a.frameMics()) === 0, 3000);
      return [
        ready && live && closed && a.sockets.length === 1,
        `ready: ${ready}; voice reached the server: ${live}; microphone released: ${closed}; conversations: ${a.sockets.length}`,
      ];
    },
  ],
  'embed-without-avatar-starts-nothing': [
    'session',
    'while the avatar is missing an embedding page is not told "ready" and cannot start a conversation',
    async () => {
      const a = await openHost(
        (page) => page.route('**/avatar.glb', (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'missing' })),
        { src: CALLABLE }
      );
      await until(async () => (await a.messages()).length > 0, 8000);
      await a.page.waitForTimeout(700);
      await a.tell('avatar:connect');
      await a.page.waitForTimeout(1500);
      const said = await a.messages();
      const mics = await a.frame().evaluate(() => globalThis.__rec.mic);
      return [
        !said.includes('avatar:ready') && mics === 0 && a.sockets.length === 0,
        `messages to the host: ${said.join(', ') || 'none'}; microphone requests: ${mics}; conversations: ${a.sockets.length}`,
      ];
    },
  ],
  'suspended-sound-recovers': [
    'session',
    'when the system suspends the sound in an answer, a click brings it back: the answer goes on and the microphone sends again',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(audio(1, 8000, { is_final: true }));
      await until(async () => (await a.starts()) === 1);
      await a.page.waitForTimeout(500);
      // This browser plays without a click, so the app could bring the sound back by itself. Like a telephone call,
      // the page holds the sound until a real click comes.
      await a.rec(() => {
        const { resume } = AudioContext.prototype;
        let isHeld = true;
        AudioContext.prototype.resume = function () {
          return isHeld ? new Promise(() => {}) : resume.call(this);
        };
        const release = (e) => {
          if (e.isTrusted) isHeld = false;
        };
        addEventListener('pointerdown', release, { capture: true });
        return Promise.all(globalThis.__rec.contexts.map((c) => c.suspend()));
      });
      await a.page.waitForTimeout(300); // what was on its way has arrived
      const sent = a.mic(0);
      const heard = await a.rec(() => globalThis.__rec.ctx.currentTime);
      await a.page.waitForTimeout(700);
      const stood = a.mic(0) === sent && (await a.rec(() => globalThis.__rec.ctx.currentTime)) === heard;
      await a.page.mouse.click(640, 200);
      const goesOn = await until(() => a.page.evaluate((t) => globalThis.__rec.ctx.currentTime > t + 0.5, heard), 3000);
      const sends = await until(() => a.mic(0) > sent + 2, 3000);
      const cut = await a.rec(() => globalThis.__rec.starts[0].stopped);
      return [
        stood && goesOn && sends && !cut,
        `sound and microphone stood: ${stood}; after the click: the sound goes on: ${goesOn}; the answer was cut: ${cut}; the microphone sends again: ${sends}`,
      ];
    },
  ],
  'no-answer-is-said': [
    'session',
    'when no answer comes for 15 s the screen says that it still waits, and the call stays open',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(userText('What can you do?', 2));
      const said = await within(async () => /still waiting|no answer|taking long/i.test(`${await a.status()} ${await a.alerts()}`), 15000);
      const stays = (await a.end.count()) > 0 && a.sockets.length === 1;
      return [said && stays, `said within 15 s: ${said}; call still open: ${stays}; status "${await a.status()}"`];
    },
  ],
};
