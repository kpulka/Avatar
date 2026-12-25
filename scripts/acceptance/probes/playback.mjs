// The voice: interruptions, late audio and gaps.
import { agentText, audio, open, until, userText, within } from '../harness.mjs';

export default {
  'server-barge-in': [
    'playback',
    'after the user interrupts, late audio of the interrupted answer is not played',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(audio(10, 600));
      await until(async () => (await a.starts()) === 1);
      a.sockets[0].send({ type: 'interruption', interruption_event: { event_id: 12 } });
      await a.page.waitForTimeout(100);
      a.sockets[0].send(audio(11, 600));
      await a.page.waitForTimeout(400);
      const late = (await a.starts()) - 1;
      a.sockets[0].send(audio(13, 400));
      const next = await until(async () => (await a.starts()) >= 2 + late, 1500);
      return [late === 0 && next, `late chunks played: ${late}; next answer played: ${next}`];
    },
  ],
  'interrupt-button': [
    'playback',
    'the Interrupt button silences the current answer until the next turn',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(agentText('A long answer.', 9));
      a.sockets[0].send(audio(10, 8000)); // still sounds after the click, also on a slow computer
      await until(async () => (await a.starts()) === 1);
      await a.interrupt.first().click();
      const cut = await within(() => a.rec(() => globalThis.__rec.starts[0].stopped), 500);
      const rest = await a.rec(() => {
        const R = globalThis.__rec;
        return R.starts[0].at + R.starts[0].dur - R.ctx.currentTime;
      });
      a.sockets[0].send(audio(10, 800));
      a.sockets[0].send(audio(11, 800));
      a.sockets[0].send(audio(12, 800, { is_final: true }));
      await a.page.waitForTimeout(400);
      const resumed = (await a.starts()) - 1;
      a.sockets[0].send(userText('Next question', 20));
      a.sockets[0].send(audio(22, 400));
      const next = await until(async () => (await a.starts()) >= 2 + resumed, 1500);
      return [
        cut && rest > 0 && resumed === 0 && next,
        `sound stopped: ${cut}, ${rest.toFixed(1)} s before its end; chunks played after Interrupt: ${resumed}; next answer played: ${next}`,
      ];
    },
  ],
  'interrupt-then-late-text': [
    'playback',
    'the text of a skipped answer that arrives late does not bring the answer back',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send(audio(10, 800));
      await until(async () => (await a.starts()) === 1);
      await a.interrupt.first().click();
      a.sockets[0].send(agentText('A long answer.', 10));
      a.sockets[0].send(audio(10, 800));
      await a.page.waitForTimeout(400);
      const resumed = (await a.starts()) - 1;
      return [resumed === 0, `chunks played after Interrupt: ${resumed}`];
    },
  ],
  'no-gap-on-tight-delivery': [
    'playback',
    'a chunk that arrives shortly before the previous one ends continues without a gap',
    async () => {
      const a = await open('');
      await a.live();
      for (let tryNo = 0; tryNo < 6; tryNo++) {
        const base = await a.starts();
        a.sockets[0].send(audio(10 + tryNo, 500));
        await until(async () => (await a.starts()) === base + 1);
        await a.page.waitForFunction(
          (i) => {
            const s = globalThis.__rec.starts[i];
            return s.at + s.dur - globalThis.__rec.ctx.currentTime < 0.065;
          },
          base,
          { polling: 2 }
        );
        a.sockets[0].send(audio(10 + tryNo, 300));
        await until(async () => (await a.starts()) === base + 2);
        const [x, y] = await a.page.evaluate(
          (i) => globalThis.__rec.starts.slice(i, i + 2).map(({ at, dur, now }) => ({ at, dur, now })),
          base
        );
        const tail = x.at + x.dur;
        if (y.now < tail - 0.002)
          return [
            y.at - tail < 0.005,
            `arrived ${((tail - y.now) * 1000).toFixed(0)} ms before the end; gap ${((y.at - tail) * 1000).toFixed(1)} ms`,
          ];
        await a.page.waitForTimeout(500);
      }
      return [false, 'inconclusive: the second chunk never arrived in time'];
    },
  ],
};
