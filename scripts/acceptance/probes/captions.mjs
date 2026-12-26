// The words on the screen.
import { agentText, audio, open, until, userText } from '../harness.mjs';

const LONG =
  'I was built to show how a digital person can hold a natural conversation. My lips follow every sound that I make. You can stop me at any moment and ask something else. ' +
  'I listen while I speak, so there is no need to wait for the end of a sentence. My face reacts to the meaning of the words. Everything you see is drawn live in your browser. What would you like to talk about today?';

export default {
  'caption-follows-the-voice': [
    'captions',
    'in a long answer the words that are being spoken are visible in the caption',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(agentText(LONG, 9));
      const parts = LONG.match(/.{1,40}/g);
      parts.forEach((p, i) => a.sockets[0].send(audio(10, p.length * 12, i === parts.length - 1 ? { is_final: true } : {}, p)));
      await until(async () => (await a.starts()) === parts.length, 4000);
      const bad = [];
      for (const share of [0.3, 0.8]) {
        const idx = Math.floor(LONG.length * share);
        await a.page.waitForFunction(
          ([ms]) => {
            const R = globalThis.__rec;
            return (R.ctx.currentTime - R.starts[0].at) * 1000 >= ms;
          },
          [idx * 12],
          { polling: 10 }
        );
        // The three words around the spoken position, as one phrase (single words occur more than once).
        const before = LONG.slice(0, idx).split(' ').slice(-3, -1).join(' ');
        const seen = await a.page.evaluate((phrase) => {
          const box = document.querySelector('.user-captions');
          if (!box || !box.getClientRects().length) return 'no caption';
          const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
          let all = '';
          const map = [];
          for (let n = w.nextNode(); n; n = w.nextNode())
            for (let i = 0; i < n.data.length; i++) {
              all += n.data[i];
              map.push([n, i]);
            }
          const at = all.replace(/\s/g, ' ').indexOf(phrase);
          if (at < 0) return `"${phrase}" is not in the caption`;
          const r = document.createRange();
          const [node, i] = map[at + phrase.length - 1];
          r.setStart(node, i);
          r.setEnd(node, i + 1);
          const q = r.getBoundingClientRect();
          // Clipped by any ancestor up to the caption root (line clamp uses overflow: hidden)?
          for (let e = node.parentElement; e && e !== box.parentElement; e = e.parentElement) {
            const c = e.getBoundingClientRect();
            if (getComputedStyle(e).overflowY !== 'visible' && (q.bottom > c.bottom + 2 || q.top < c.top - 2))
              return `"${phrase}" is cut off`;
          }
          return q.height > 0 ? null : `"${phrase}" has no size`;
        }, before);
        if (seen) bad.push(`${share * 100} %: ${seen}`);
      }
      return [bad.length === 0, bad.join('; ') || 'visible at 30 % and 80 %'];
    },
  ],
  'caption-not-stale': [
    'captions',
    'the caption does not show the previous answer while a new one is spoken',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(agentText('Purple elephants dance.', 1));
      a.sockets[0].send(audio(1, 400, { is_final: true }, 'Purple elephants dance.'));
      await a.page.waitForTimeout(900);
      a.sockets[0].send(userText('What else?', 2));
      await a.page.waitForTimeout(150);
      a.sockets[0].send(audio(3, 900, {}, 'Green turtles sing.'));
      await a.page.waitForTimeout(450);
      const c = await a.caption();
      return [!/elephants/i.test(c) && /turtles/i.test(c), `caption while the new answer plays: "${c.replace(/\s+/g, ' ').slice(0, 120)}"`];
    },
  ],
  'no-empty-caption-box': [
    'captions',
    'without text there is no empty caption box over the avatar',
    async () => {
      const a = await open('');
      const c = await a.caption();
      return [c === '', `caption at idle: "${c.replace(/\s+/g, ' ')}"`];
    },
  ],
};
