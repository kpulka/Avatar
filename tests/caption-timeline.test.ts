import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Answer, AppEvents } from '../src/app/app-types';
import { TypedEventBus } from '../src/app/events';
import { CaptionTimeline } from '../src/features/caption-timeline';
import type { DemoScript } from '../src/audio/demo-clip';
import type { CharAlignment } from '../src/types/avatar';
import type { SessionState } from '../src/types/voice';

const RATE = 16000;
const FRAME = 1 / 60;
/** Speed of the letters in these tests, seconds. */
const LETTER = 0.05;

type Line = AppEvents['caption:line'];

function timeline() {
  const events = new TypedEventBus<AppEvents>();
  let time = 0;
  const captions = new CaptionTimeline(events, () => time);
  const lines: Line[] = [];
  let answer: Answer = { text: '', isOver: true };
  events.on('caption:line', (line) => lines.push(line));

  /** Moves the clock frame by frame. */
  const runTo = (sec: number): void => {
    while (time + FRAME < sec) {
      time += FRAME;
      captions.update();
    }
    time = sec;
    captions.update();
  };
  const send = (alignment: CharAlignment, startTime: number, soundSec: number): number => {
    events.emit('audio:chunk', {
      bytes: new Uint8Array(Math.round(soundSec * RATE) * 2),
      alignment,
      epoch: 0,
      startTime,
      sampleRate: RATE,
      owner: 'live',
      answer,
    });
    return startTime + soundSec;
  };
  /** A chunk with letters. Returns the end of its sound. */
  const say = (text: string, startTime = time): number => {
    const chars = [...text];
    return send(
      {
        chars,
        char_start_times_ms: chars.map((_, i) => i * LETTER * 1000),
        char_durations_ms: chars.map(() => LETTER * 1000),
        source: 'elevenlabs',
      },
      startTime,
      chars.length * LETTER
    );
  };
  /** A chunk without letters, as `energy-fallback.ts` makes it. */
  const hum = (soundSec: number, startTime = time): number =>
    send(
      { chars: ['A'], char_start_times_ms: [0], char_durations_ms: [70], source: 'energy-fallback', energies: [0.5] },
      startTime,
      soundSec
    );
  /** The chunks that follow belong to a new answer. */
  const begin = (text = ''): Answer => (answer = { text, isOver: true });
  const session = (state: Partial<SessionState>): void =>
    events.emit('voice:session', { phase: 'live', turn: 'user', muted: false, ...state });
  const last = (): Line => lines.at(-1) ?? null;
  return {
    events,
    captions,
    lines,
    runTo,
    say,
    hum,
    begin,
    answer: () => answer,
    session,
    last,
    /** What has been heard so far. */
    heard: () => last()?.text.slice(0, last()?.spokenChars) ?? null,
    jump: (sec: number) => void (time = sec),
  };
}

describe('CaptionTimeline: an answer with letters', () => {
  it('has the text before the sound and moves on word by word, with one event per word', () => {
    const t = timeline();
    t.say('One two, three.', 1);
    expect(t.lines).toEqual([{ text: 'One two, three.', spokenChars: 0 }]);
    t.runTo(0.99);
    expect(t.lines).toHaveLength(1);
    t.runTo(1.01);
    expect(t.heard()).toBe('One');
    t.runTo(1 + 4.5 * LETTER);
    expect(t.heard()).toBe('One two,');
    t.runTo(1 + 15 * LETTER);
    expect(t.heard()).toBe('One two, three.');
    expect(t.lines).toHaveLength(4);
  });

  it('goes 3 s after the last letter, once', () => {
    const t = timeline();
    const end = t.say('One two.');
    t.runTo(end + 2.9);
    expect(t.last()).not.toBeNull();
    t.runTo(end + 10);
    expect(t.lines.filter((line) => line === null)).toHaveLength(1);
    expect(t.last()).toBeNull();
  });

  it('joins chunks, also in the middle of a word, and makes several blanks one', () => {
    const t = timeline();
    const end = t.say('  Good mor');
    t.runTo(end - 0.01);
    expect(t.heard()).toBe('Good mor');
    t.say('ning,   you ', end);
    expect(t.last()).toEqual({ text: 'Good morning, you ', spokenChars: 'Good morning,'.length });
  });

  it('a character of two UTF-16 units is never cut in half', () => {
    const t = timeline();
    t.say('a \u{1F600}b c');
    t.runTo(2.5 * LETTER);
    expect(t.heard()).toBe('a \u{1F600}b');
    t.runTo(5.5 * LETTER);
    expect(t.heard()).toBe('a \u{1F600}b c');
  });

  it('a chunk without letters adds nothing, and the text of the service is ignored', () => {
    const t = timeline();
    const end = t.say('One two.');
    t.answer().text = 'Something else entirely.';
    t.hum(0.5, end);
    expect(t.last()?.text).toBe('One two.');
  });

  it('the whole recorded demo: every word once, to the end', () => {
    const script = JSON.parse(readFileSync('public/demo/demo-hello.json', 'utf8')) as DemoScript;
    const t = timeline();
    const seconds = Math.max(...script.alignment.char_start_times_ms) / 1000 + 0.2;
    t.events.emit('audio:chunk', {
      bytes: new Uint8Array(Math.round(seconds * RATE) * 2),
      alignment: script.alignment,
      epoch: 0,
      startTime: 0.05,
      sampleRate: RATE,
      owner: 'demo',
    });
    t.runTo(seconds + 0.1);
    expect(t.heard()).toBe(script.text);
    expect(t.lines).toHaveLength(script.text.split(' ').length + 1); // + the text before the first word
    t.events.emit('demo:state', 'off');
    expect(t.heard()).toBe(script.text);
  });

  it('a hidden tab: after a jump the whole answer is reported before it goes', () => {
    const t = timeline();
    t.say('One. Two. Three.');
    t.jump(60);
    t.events.emit('transcript:user', 'And now?');
    expect(t.lines.slice(-2)).toEqual([{ text: 'One. Two. Three.', spokenChars: 16 }, null]);
  });
});

describe('CaptionTimeline: an answer without letters follows the text', () => {
  const TEXT = '[laughs] Hello  there, visitor.';
  const SHOWN = 'Hello there, visitor.';

  it.each(['before', 'after'] as const)('text %s the first chunk: even speed from the start of the sound, no stage direction', (when) => {
    const t = timeline();
    if (when === 'before') t.answer().text = TEXT;
    expect(t.lines).toEqual([]);
    t.hum(2, 0.5);
    if (when === 'after') {
      t.runTo(0.6);
      t.answer().text = TEXT;
      t.captions.update();
    }
    expect(t.last()?.text).toBe(SHOWN);
    t.runTo(0.5 + 6.5 / 15);
    expect(t.heard()).toBe('Hello there,');
    t.runTo(0.5 + SHOWN.length / 15);
    expect(t.heard()).toBe(SHOWN);
  });

  it('takes the text once and ignores letters that come later', () => {
    const t = timeline();
    t.begin('First text.');
    const end = t.hum(0.5);
    t.say('Letters.', end);
    t.answer().text = 'Second text.';
    t.captions.update();
    expect(t.last()?.text).toBe('First text.');
  });

  it('Skip, a late text, a question, a new answer: the late text is not shown', () => {
    const t = timeline();
    t.hum(3);
    t.runTo(0.5);
    t.events.emit('speech:interruption', 'client_interrupted');
    t.answer().text = 'The late one.';
    t.events.emit('transcript:user', 'And you?');
    t.begin();
    t.hum(1);
    t.runTo(1);
    expect(t.lines).toEqual([{ text: '', spokenChars: 0 }, null, { text: '', spokenChars: 0 }]); // heard, without words
    t.answer().text = 'The new one.';
    t.captions.update();
    expect(t.last()?.text).toBe('The new one.');
  });

  it('A-5: a text that is longer than its sound is complete when the sound ends, and goes 3 s later', () => {
    const t = timeline();
    const text = 'word '.repeat(18).trim(); // 5.9 s at the guessed speed
    t.begin(text);
    const end = t.hum(4);
    t.runTo(end - 0.1);
    expect(t.heard()?.length).toBeLessThan(text.length);
    t.runTo(end + 0.02);
    expect(t.heard()).toBe(text);
    const count = t.lines.length;
    t.runTo(end + 2.9);
    expect(t.lines).toHaveLength(count);
    t.runTo(end + 3.1);
    expect(t.last()).toBeNull();
  });

  it('A-5: while the answer is open, a pause in the sound does not finish it; its end does', () => {
    const t = timeline();
    const text = 'word '.repeat(18).trim();
    t.begin(text).isOver = false;
    const end = t.hum(2);
    t.runTo(end + 0.1);
    expect(t.heard()?.length).toBeLessThan(text.length);
    t.answer().isOver = true;
    t.captions.update();
    expect(t.heard()).toBe(text);
  });

  it('a sound that goes on longer than its text keeps the text', () => {
    const t = timeline();
    t.begin('Short.');
    const end = t.hum(8);
    t.runTo(end + 2.9);
    expect(t.heard()).toBe('Short.');
    t.runTo(end + 3.1);
    expect(t.last()).toBeNull();
  });
});

describe('CaptionTimeline: only an interruption cuts', () => {
  it('to the end of the last word that has begun, and that stays for 3 s', () => {
    const t = timeline();
    t.say('One two three four.');
    t.runTo(4.5 * LETTER);
    t.events.emit('speech:interruption', 'user_interrupted');
    expect(t.last()).toEqual({ text: 'One two', spokenChars: 7 });
    t.runTo(3);
    expect(t.last()?.text).toBe('One two');
    t.runTo(3.4);
    expect(t.last()).toBeNull();
  });

  it('to nothing when no word has begun', () => {
    const t = timeline();
    t.say('One two.', 1);
    t.events.emit('speech:interruption', 'user_interrupted');
    expect(t.last()).toBeNull();
  });

  it('the next chunk begins a new answer, also while the clock is still inside the old sound', () => {
    const t = timeline();
    t.session({ turn: 'agent' });
    t.say('One two three.');
    t.runTo(0.1);
    t.events.emit('speech:interruption', 'client_interrupted');
    t.begin();
    t.say('New.');
    expect(t.lines.slice(-2)).toEqual([null, { text: 'New.', spokenChars: 3 + 1 }]);
  });

  it.each([
    ['a hang-up', { phase: 'off' }],
    ['a lost connection', { phase: 'reconnecting', turn: 'user' }],
    ['the end of the turn', { turn: 'user' }],
  ] as const)('%s cuts nothing: the queued sound is heard and shown to its end', (_name, state) => {
    const t = timeline();
    t.session({ turn: 'agent' });
    const end = t.say('One two three.');
    t.runTo(0.1);
    t.session(state);
    t.runTo(end);
    expect(t.heard()).toBe('One two three.');
  });

  it('answers that are queued behind another one wait for their sound, and a cut takes them away', () => {
    const t = timeline();
    let end = t.say('One two.');
    t.begin();
    end = t.say('Three', end);
    end = t.say(' four.', end);
    t.begin();
    t.say('Five.', end);
    t.runTo(0.3);
    expect(t.last()?.text).toBe('One two.');
    t.runTo(0.45);
    expect(t.last()).toEqual({ text: 'Three four.', spokenChars: 5 });
    t.events.emit('speech:interruption', 'client_interrupted');
    t.runTo(3);
    expect(t.last()?.text).toBe('Three');
    t.runTo(4);
    expect(t.last()).toBeNull();
  });

  it('a hidden tab: after a jump over two answers each was shown to its end', () => {
    const t = timeline();
    const end = t.say('One two.');
    t.begin();
    t.say('Three.', end);
    t.jump(60);
    t.captions.update();
    expect(t.lines.slice(1)).toEqual([{ text: 'One two.', spokenChars: 8 }, null, { text: 'Three.', spokenChars: 6 }, null]);
  });

  it('the end of the demo during a live answer changes nothing', () => {
    const t = timeline();
    t.session({ turn: 'agent' });
    t.say('One two three.');
    const count = t.lines.length;
    t.events.emit('demo:state', 'off');
    expect(t.lines).toHaveLength(count);
  });
});

describe('CaptionTimeline: when a new answer begins', () => {
  it('a pause in the sound does not end the answer, and an open answer says that more can follow', () => {
    const t = timeline();
    t.begin().isOver = false;
    const end = t.say('One two.');
    t.runTo(end + 1);
    t.say(' Three.');
    expect(t.last()).toEqual({ text: 'One two. Three.', spokenChars: 8, isOpen: true });
    t.answer().isOver = true;
    t.captions.update();
    expect(t.last()).toEqual({ text: 'One two. Three.', spokenChars: 8 });
  });

  it('a second answer without a question', () => {
    const t = timeline();
    t.runTo(t.say('The first.') + 0.05);
    t.begin();
    const end = t.say('The second');
    t.say(' one.', end);
    expect(t.last()?.text).toBe('The second one.');
    expect(t.lines.filter((line) => line === null)).toHaveLength(1);
  });

  it.each([
    ['at rest', { phase: 'off' }],
    ['during a call', { turn: 'user' }],
  ] as const)('two samples of the Studio within 3 s, %s', (_name, state) => {
    const t = timeline();
    t.session(state);
    t.runTo(t.say('First sample.') + 1);
    t.begin();
    t.say('Second sample.');
    expect(t.last()?.text).toBe('Second sample.');
  });

  it.each([
    ['a question', (t: ReturnType<typeof timeline>) => t.events.emit('transcript:user', 'And?')],
    ['a new call', (t: ReturnType<typeof timeline>) => t.session({ phase: 'mic-prompt' })],
  ])('%s forgets the old answer at once', (_name, act) => {
    const t = timeline();
    t.runTo(t.say('The old one.'));
    act(t);
    expect(t.last()).toBeNull();
  });
});

it('CaptionTimeline: after dispose() it says nothing and listens to nothing', () => {
  const t = timeline();
  t.captions.dispose();
  expect(t.events.handlerCount()).toBe(1); // the listener of this test
  t.say('One.');
  t.runTo(5);
  expect(t.lines).toEqual([]);
});
