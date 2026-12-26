// @vitest-environment jsdom
/**
 * Captions through the real conversation: server events go in, and the visible lines and the log come out.
 * `VoiceSession` says where an answer ends; the captions never guess it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CaptionTimeline } from '../src/features/caption-timeline';
import { ConversationController } from '../src/features/conversation-controller';
import { StudioSamples } from '../src/features/studio-samples';
import type { EmbedBridgeCallbacks } from '../src/prod/embed-bridge';
import type { VoiceBackendEvents } from '../src/types/voice';
import { createCaptions } from '../src/ui/user/captions';
import { defined } from './helpers/defined';
import { letters, RATE, sound, speechFixture } from './helpers/speech-fixture';
import { createUiFixture } from './helpers/ui-fixtures';

const FRAME_MS = 20;
/** Time of one letter in `letters()`. */
const LETTER_MS = 50;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function page() {
  const { ctx, events, host } = createUiFixture();
  createCaptions().mount(ctx);
  const speech = speechFixture({ events, onSounding: () => controller.onSounding() });
  const timeline = new CaptionTimeline(events, () => speech.engine.ctx.currentTime);
  const samples = new StudioSamples({
    output: speech.output,
    events,
    hasFace: () => true,
    getA2fUrl: () => '',
    decode: () => Promise.reject(new Error('not used')),
  });
  let server: VoiceBackendEvents | undefined;
  let parent: EmbedBridgeCallbacks = {};
  const controller: ConversationController = new ConversationController({
    backend: { connect: (to) => void (server = to), sendMic: () => undefined, sendToolResult: () => undefined },
    mic: { start: async () => undefined, stop: () => undefined, setMuted: () => undefined } as never,
    output: speech.output,
    tools: [],
    embedBridge: {
      setCallbacks: (callbacks: EmbedBridgeCallbacks) => (parent = callbacks),
      notifyStateChange: () => undefined,
      notifyPhase: () => undefined,
      notifyConversation: () => undefined,
      notifyTranscript: () => undefined,
      notifyError: () => undefined,
    } as never,
    events,
    say: (text) => void samples.say(text),
    hasAvatar: () => true,
    getAgent: () => ({ id: 'agent_test', source: 'settings' }),
  });
  const send = (pcm: Uint8Array, text: string | null, isLast: boolean): void =>
    defined(server).audio({ pcm, sampleRate: RATE, alignment: text === null ? null : letters(text), eventId: 1, isLast });
  /** Everything that was visible in any frame, each state once. */
  const history: Array<string | null> = [];
  const shown = (): string | null => {
    const lines = [...host.querySelectorAll('.user-captions:not(.hidden) .transcript-line:not(.hidden)')];
    return lines.length === 0 ? null : lines.map((line) => line.textContent).join(' + ');
  };
  const p = {
    history,
    shown,
    spoken: () => host.querySelector('.caption-spoken')?.textContent,
    log: () => [...host.querySelectorAll('[role="log"] p')].map((entry) => entry.textContent),
    /** Runs the frames of the page. */
    run(ms: number): void {
      for (let done = 0; done < ms; done += FRAME_MS) {
        vi.advanceTimersByTime(FRAME_MS);
        timeline.update();
        if (history.at(-1) !== shown()) history.push(shown());
      }
    },
    start: async () => {
      void controller.start();
      await vi.advanceTimersByTimeAsync(0);
      defined(server).ready();
    },
    get server() {
      return defined(server);
    },
    /** A chunk with letters. */
    say: (text: string, isLast = false) => send(sound(text.length * LETTER_MS), text, isLast),
    /** A chunk without letters. */
    hum: (ms: number, isLast = false) => send(sound(ms), null, isLast),
    text: (text: string) => defined(server).agentText(text, false),
    parentSays: (text: string) => parent.onSay?.(text),
    skip: () => controller.skip(),
  };
  await p.start();
  return p;
}

it.each(['before', 'after'] as const)(
  'R03: the late text of an answer that is over is never shown with the next one, its own text %s its sound',
  async (when) => {
    const p = await page();
    p.say('Hello.', true);
    p.run(500);
    p.text('Hello.');
    p.run(100);
    if (when === 'before') p.text('Nice to see you.');
    p.hum(2000, true);
    p.run(200);
    expect(p.shown()).toBe(when === 'before' ? 'AvatarNice to see you.' : null);
    if (when === 'after') p.text('Nice to see you.');
    p.run(100);
    expect(p.shown()).toBe('AvatarNice to see you.');
  }
);

it('R03: the late text comes when the next answer is already heard', async () => {
  const p = await page();
  p.hum(300, true);
  p.run(400);
  p.hum(2000, true);
  p.run(100);
  p.text('The first.');
  p.run(100);
  expect(p.shown()).toBeNull();
  p.text('The second.');
  p.run(100);
  expect(p.shown()).toBe('AvatarThe second.');
  expect(p.history).not.toContain('AvatarThe first.');
});

it('R04: two answers of which the second comes while the first is heard stay two, each at its own time', async () => {
  const p = await page();
  p.say('Hello.', true); // 300 ms
  p.run(100);
  p.say('Goodbye.', true);
  p.run(160);
  expect(p.shown()).toBe('AvatarHello.');
  p.run(100);
  expect(p.shown()).toBe('AvatarGoodbye.');
  expect(p.spoken()).toBe('Goodbye.');
  p.run(5000);
  expect(p.history.filter((state) => state !== null)).toEqual(['AvatarHello.', 'AvatarGoodbye.']);
  expect(p.log()).toEqual(['Avatar: Hello.', 'Avatar: Goodbye.']);
});

it('R04: the same with "agent_response_complete" instead of the mark on the sound, and without letters', async () => {
  const p = await page();
  p.text('One.');
  p.hum(400);
  p.server.replyDone();
  p.text('Two.');
  p.hum(400);
  p.server.replyDone();
  p.run(5000);
  expect(p.history.filter((state) => state !== null)).toEqual(['AvatarOne.', 'AvatarTwo.']);
});

it('R05: the connection is lost while sound is queued: that answer to its end, then the greeting with its text', async () => {
  const p = await page();
  p.say('One two three four.'); // 950 ms, no end mark
  p.run(100);
  p.server.reconnecting();
  p.run(100);
  p.server.ready();
  p.text('Hello again.');
  p.hum(1500, true);
  p.run(700);
  expect(p.shown()).toBe('AvatarOne two three four.');
  p.run(200);
  expect(p.shown()).toBe('AvatarHello again.');
  p.run(5000);
  expect(p.log()).toEqual(['Avatar: One two three four.', 'Avatar: Hello again.']);
});

it('R08: the question goes when the answer is heard, also when its text is late or never comes', async () => {
  const p = await page();
  p.server.userText('How are you?');
  p.run(400);
  expect(p.shown()).toBe('YouHow are you?');
  p.hum(1500, true);
  p.run(100);
  expect(p.shown()).toBeNull();
  p.text('Fine.');
  p.run(100);
  expect(p.shown()).toBe('AvatarFine.');

  p.server.userText('And now?');
  p.run(1500);
  p.hum(500, true);
  p.run(6000);
  expect(p.history.slice(-2)).toEqual(['YouAnd now?', null]);
});

it('R09: a full stop at the end of a chunk is the end of a sentence only when the next character shows it', async () => {
  const p = await page();
  p.say('It costs 3.');
  p.run(560); // everything was heard, inside the wait for more
  p.say('50 euros.');
  p.run(200);
  expect(p.log()).toEqual([]);
  p.run(400);
  expect(p.log()).toEqual([]); // the answer can still go on
  p.server.replyDone();
  p.run(20);
  expect(p.log()).toEqual(['Avatar: It costs 3.50 euros.']);
});

it('R10: a text of the embedding page: the stage direction is not shown and not announced, digits stay', async () => {
  const p = await page();
  p.server.ended('agent');
  p.parentSays('[laughs] It costs 42.');
  p.run(6000);
  expect(p.history.filter((state) => state !== null)).toEqual(['AvatarIt costs 42.']);
  expect(p.log()).toEqual(['Avatar: It costs 42.']);
});

it('an answer that is only text leaves nothing for the next answer', async () => {
  const p = await page();
  p.server.userText('Write it down.');
  p.text('Written.');
  p.server.replyDone();
  p.hum(1000, true);
  p.run(500);
  expect(p.shown()).toBeNull();
});

it('an interruption: the late text of the cut answer does not come back, and the next answer has its own', async () => {
  const p = await page();
  p.hum(2000);
  p.run(200);
  p.server.interrupted(1);
  p.text('The late one.');
  p.run(200);
  expect(p.shown()).toBeNull();
  p.text('The new one.');
  p.hum(1000, true);
  p.run(200);
  expect(p.shown()).toBe('AvatarThe new one.');
});

/** An answer without letters and without its text is cut in the middle of its sound. */
async function cutAnswer(how: 'the server' | 'Skip') {
  const p = await page();
  p.hum(2000, true);
  p.run(200);
  if (how === 'Skip') p.skip();
  else p.server.interrupted(1);
  return p;
}

it.each(['the server', 'Skip'] as const)(
  '23-03 R03: cut by %s, then a question: its late text is not the caption of the next answer',
  async (how) => {
    const p = await cutAnswer(how);
    p.server.userText('And you?');
    p.text('The cut one.');
    p.text('The new one.');
    p.hum(1000, true);
    p.run(200);
    expect(p.shown()).toBe('AvatarThe new one.');
  }
);

it('23-03 R03: an answer that was heard keeps its place over a question too', async () => {
  const p = await page();
  p.hum(300, true);
  p.run(700);
  p.server.userText('And you?');
  p.text('The old one.');
  p.text('The new one.');
  p.hum(1000, true);
  p.run(200);
  expect(p.shown()).toBe('AvatarThe new one.');
});

it('23-04 F05: the text of a skipped answer never comes: the next answer has no caption, the one after it has its own', async () => {
  const p = await cutAnswer('Skip');
  p.text('B.');
  p.hum(1000, true);
  p.run(200);
  p.text('C.');
  p.run(200);
  expect(p.shown()).toBeNull();
  p.run(1000);
  p.hum(1000, true);
  p.run(200);
  expect(p.shown()).toBe('AvatarC.');
});

it('23-03 R04: when all texts have come before the next question, the late texts count again', async () => {
  const p = await cutAnswer('Skip');
  p.text('The cut one.');
  p.hum(1000, true);
  p.run(200);
  p.text('Perhaps B, perhaps C.');
  p.run(200);
  expect(p.shown()).toBeNull();
  p.server.userText('And you?');
  p.hum(1000, true);
  p.run(200);
  p.text('Surely this one.');
  p.run(100);
  expect(p.shown()).toBe('AvatarSurely this one.');
});

it('23-04: a skipped answer had its text, so one that comes while its rest is dropped is that of the next answer', async () => {
  const p = await page();
  p.text('A.');
  p.hum(1000);
  p.run(100);
  p.skip();
  p.text('B.');
  p.server.replyDone();
  p.hum(1000, true);
  p.run(100);
  p.text('C.');
  p.run(100);
  expect(p.shown()).toBe('AvatarB.');
});

it('23-03: a correction replaces the text of the interrupted answer, so its place is free', async () => {
  const p = await cutAnswer('the server');
  p.server.agentText('The cut', true);
  p.hum(1000, true);
  p.run(200);
  p.text('The new one.');
  p.run(100);
  expect(p.shown()).toBe('AvatarThe new one.');
});

it('23-03: a correction of an answer that had its text frees no other place', async () => {
  const p = await cutAnswer('Skip');
  p.text('The skipped one.');
  p.text('The interrupted one.');
  p.hum(1000);
  p.run(100);
  p.server.interrupted(1);
  p.hum(1000, true);
  p.run(100);
  p.skip();
  p.server.agentText('The interrupted', true);
  p.text('The late one.');
  p.text('The new one.');
  p.hum(1000, true);
  p.run(200);
  expect(p.shown()).toBe('AvatarThe new one.');
});
