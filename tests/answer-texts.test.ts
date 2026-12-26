/**
 * Which text belongs to which answer (docs/2). A table plays every order in which the text (T), the sound (S) and the end
 * (E) of three answers can come, with a cut at each point, and looks at the text that each answer has at the end.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer } from '../src/app/app-types';
import { VoiceSession } from '../src/features/voice-session';
import type { VoiceBackendEvents } from '../src/types/voice';
import { defined } from './helpers/defined';
import { letters, RATE, sound, speechFixture } from './helpers/speech-fixture';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

async function call() {
  const speech = speechFixture();
  let server: VoiceBackendEvents | undefined;
  const onUnheard = vi.fn();
  const session = new VoiceSession({
    backend: { connect: (events) => void (server = events), sendMic: () => undefined, sendToolResult: () => undefined },
    output: speech.output,
    tools: [],
    openMic: async () => undefined,
    muteMic: () => undefined,
    onState: () => undefined,
    onError: () => undefined,
    onText: () => undefined,
    onUnheard,
    onConversation: () => undefined,
  });
  /** The answer of each sound, by the number of the answer. */
  const answers = new Map<number, Answer>();
  let sounding = 0;
  speech.events.on('audio:chunk', ({ answer }) => void (answer && answers.set(sounding, answer)));
  void session.start();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  const agent = defined(server);
  agent.ready();
  return {
    session,
    agent,
    onUnheard,
    T: (n: number) => agent.agentText(`text ${n}`, false),
    S(n: number): void {
      sounding = n;
      agent.audio({ pcm: sound(100), sampleRate: RATE, alignment: letters(), eventId: n, isLast: false });
    },
    E: (n: number) => agent.audio({ pcm: new Uint8Array(0), sampleRate: RATE, alignment: null, eventId: n, isLast: true }),
    ask: () => agent.userText('And you?'),
    cut: (firstValid: number) => agent.interrupted(firstValid),
    /** The text of an answer; `undefined` when it had no sound. */
    textOf: (n: number) => answers.get(n)?.text,
  };
}

type Step = ['T' | 'S' | 'E', number];
const COUNT = 3;

/** Every order of the steps that keeps the texts in order and the sounds in order. */
function orders(texts: number, sounds: number): Step[][] {
  if (texts === COUNT && sounds === 2 * COUNT) return [[]];
  const next: Step[][] = [];
  if (texts < COUNT) next.push(...orders(texts + 1, sounds).map((rest): Step[] => [['T', texts + 1], ...rest]));
  if (sounds < 2 * COUNT) {
    const step: Step = [sounds % 2 === 0 ? 'S' : 'E', Math.floor(sounds / 2) + 1];
    next.push(...orders(texts, sounds + 1).map((rest) => [step, ...rest]));
  }
  return next;
}
const ORDERS = orders(0, 0);
const nameOf = (steps: Step[]): string => steps.map((step) => step.join('')).join(' ');
/** The text comes before the end of its own sound. */
const isInTime = (steps: Step[], n: number): boolean =>
  steps.findIndex(([kind, of]) => kind === 'T' && of === n) < steps.findIndex(([kind, of]) => kind === 'E' && of === n);

describe('the texts of answers, in every order', () => {
  it('(1) nothing is cut: a text before or with its sound is always the right one', async () => {
    const wrong: string[] = [];
    const usual = ORDERS.filter((steps) => [1, 2, 3].every((n) => isInTime(steps, n)));
    for (const steps of usual) {
      const c = await call();
      for (const [kind, n] of steps) c[kind](n);
      const got = [1, 2, 3].map(c.textOf);
      if (got.join() !== 'text 1,text 2,text 3') wrong.push(`${nameOf(steps)}: ${got.join()}`);
    }
    expect(usual).toHaveLength(30);
    expect(wrong).toEqual([]);
  });

  /**
   * One order with a cut in front of the step `at`. The server sends nothing more of the answers that it stops; after
   * Skip it goes on. The texts of the cut answers that have not come yet come later, or never. A question ends the
   * skipped answer too: its end marker does not come after it.
   */
  async function play(steps: Step[], at: number, by: 'server' | 'Skip', isTextLost: boolean, isAsked: boolean) {
    const before = steps.slice(0, at);
    const seen = before.filter(([kind]) => kind === 'S' || (kind === 'T' && by === 'server')).map(([, n]) => n);
    const lastCut = Math.max(by === 'server' ? 1 : 0, ...seen);
    const after = steps
      .slice(at)
      .filter(
        ([kind, n]) => n > lastCut || (kind === 'T' && !isTextLost) || (kind === 'E' && by === 'Skip' && !isAsked && seen.includes(n))
      );
    const c = await call();
    c.ask();
    for (const [kind, n] of before) c[kind](n);
    if (by === 'server') c.cut(lastCut + 1);
    else c.session.skip();
    if (isAsked) c.ask();
    for (const [kind, n] of after) c[kind](n);
    const inTime = [...Array(COUNT + 1).keys()].filter((n) => n > lastCut && isInTime(after, n));
    const texts = new Map(inTime.map((n) => [n, c.textOf(n)]));
    const first = c.textOf(lastCut + 1);
    // Two usual answers later nothing is left of it.
    for (const n of [8, 9]) {
      c.ask();
      for (const kind of ['T', 'S', 'E'] as const) c[kind](n);
    }
    const name = `${nameOf(before)} | ${by}${isAsked ? ', question' : ''} | ${nameOf(after)}`;
    return { name, lastCut, first, texts, last: c.textOf(9) };
  }

  it.each(['server', 'Skip'] as const)('(2), (3) a cut by the %s costs the captions of at most the next answer', async (by) => {
    const wrong = new Set<string>();
    let played = 0;
    for (const steps of ORDERS) {
      const firstSound = steps.findIndex(([kind]) => kind === 'S');
      for (let at = by === 'Skip' ? firstSound + 1 : 0; at <= steps.length; at++) {
        for (const isTextLost of [false, true]) {
          for (const isAsked of [false, true]) {
            // A question drops a text that waits for its sound: that answer was only text.
            const lastSound = Math.max(0, ...steps.slice(0, at).map(([kind, n]) => (kind === 'S' ? n : 0)));
            if (isAsked && by === 'Skip' && steps.slice(0, at).some(([kind, n]) => kind === 'T' && n > lastSound)) continue;
            const { name, lastCut, first, texts, last } = await play(steps, at, by, isTextLost, isAsked);
            played++;
            for (const [n, text] of texts) if (n > lastCut + 1 && text === '') wrong.add(`${name}: answer ${n} has no text`);
            if (first && Number(first.slice(5)) <= lastCut) wrong.add(`${name}: the next answer has "${first}" of a cut one`);
            if (last !== 'text 9') wrong.add(`${name}: later still wrong`);
          }
        }
      }
    }
    expect(played).toBeGreaterThan(2000);
    expect([...wrong]).toEqual([]);
  });
});

describe('the texts of answers after a doubt', () => {
  it('F04: interrupted before any sound and any text: the late text is not that of the next answer', async () => {
    const c = await call();
    c.ask();
    c.cut(2);
    c.ask();
    c.T(1);
    c.T(2);
    c.S(2);
    expect(c.textOf(2)).toBe('text 2');
  });

  it('F05: the text of a skipped answer never comes: one answer without a caption, then all is as usual', async () => {
    const c = await call();
    c.S(1);
    c.E(1);
    c.session.skip();
    for (const n of [2, 3, 4]) {
      c.ask();
      c.T(n);
      c.S(n);
      c.E(n);
    }
    expect([2, 3, 4].map(c.textOf)).toEqual(['', 'text 3', 'text 4']);
  });

  it('F07: an answer that is only text ends the choice of its expression, also when its text was in doubt', async () => {
    const c = await call();
    c.S(1);
    c.E(1);
    c.session.skip();
    c.ask();
    c.T(2);
    expect(c.onUnheard).not.toHaveBeenCalled();
    c.agent.replyDone();
    expect(c.onUnheard).toHaveBeenCalledTimes(1);
    c.T(3);
    c.S(3);
    expect(c.textOf(3)).toBe('text 3');
  });

  it('v1.4 final R04: the end of an answer is said twice: the second time takes no text from the next answer', async () => {
    const c = await call();
    c.T(1);
    c.S(1);
    c.T(2);
    c.E(1);
    c.agent.replyDone();
    c.S(2);
    expect([1, 2].map(c.textOf)).toEqual(['text 1', 'text 2']);
    expect(c.onUnheard).not.toHaveBeenCalled();
  });

  it('v1.4 final R06: an answer that is only text, and its text came in doubt, ends the choice of its expression', async () => {
    const c = await call();
    c.S(1);
    c.session.skip();
    c.E(1);
    c.ask();
    c.T(2);
    c.S(2);
    c.T(3);
    c.E(2);
    c.agent.replyDone(); // the end of answer 2 again
    expect(c.onUnheard).not.toHaveBeenCalled();
    c.agent.replyDone(); // the end of answer 3, which has no sound
    expect(c.onUnheard).toHaveBeenCalledTimes(1);
  });

  it('agents that send every text after the sound: the texts count again after the next question', async () => {
    const c = await call();
    c.S(1);
    c.session.skip();
    c.E(1);
    for (const n of [2, 3]) {
      c.ask();
      c.S(n);
      c.E(n);
      c.T(n);
    }
    expect([2, 3].map(c.textOf)).toEqual(['', 'text 3']);
  });
});
