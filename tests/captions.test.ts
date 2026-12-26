// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createCaptions } from '../src/ui/user/captions';
import { createUiFixture, session } from './helpers/ui-fixtures';

function captions() {
  const { ctx, events, host } = createUiFixture();
  const panel = createCaptions().mount(ctx);
  const find = (selector: string): HTMLElement => host.querySelector(selector) as HTMLElement;
  /** Texts of the visible lines, `null` when the box is hidden. */
  const shown = (): string[] | null =>
    find('.user-captions').classList.contains('hidden')
      ? null
      : [...host.querySelectorAll('.transcript-line:not(.hidden)')].map((line) => line.textContent ?? '');
  return {
    events,
    host,
    panel,
    find,
    shown,
    line: (text: string, spokenChars: number) => events.emit('caption:line', { text, spokenChars }),
    log: () => [...find('[role="log"]').children].map((entry) => entry.textContent),
  };
}

describe('captions: what is visible', () => {
  it('at rest there is no box', () => {
    expect(captions().shown()).toBeNull();
  });

  it('shows only the question, then only the answer, split at the spoken word', () => {
    const { events, shown, line, find } = captions();
    events.emit('transcript:user', 'What else?');
    expect(shown()).toEqual(['YouWhat else?']);
    line('Green turtles sing.', 13);
    expect(shown()).toEqual(['AvatarGreen turtles sing.']);
    expect(find('.caption-spoken').textContent).toBe('Green turtles');
    expect(find('.caption-pending').textContent).toBe(' sing.');
    events.emit('caption:line', null);
    expect(shown()).toBeNull();
    events.emit('transcript:user', 'And then?');
    expect(shown()).toEqual(['YouAnd then?']);
  });

  it('the text of the service alone shows nothing', () => {
    const { events, shown } = captions();
    events.emit('transcript:agent', 'Comes 1.2 s after the sound.');
    expect(shown()).toBeNull();
  });

  it('a hang-up takes the question away, but the answer is shown to its end', () => {
    const { events, shown, line } = captions();
    events.emit('transcript:user', 'Bye.');
    events.emit('voice:session', session({ turn: 'thinking' }));
    expect(shown()).toEqual(['YouBye.']);
    events.emit('voice:session', session({ phase: 'off' }));
    expect(shown()).toBeNull();
    line('Goodbye, my friend.', 8);
    events.emit('voice:session', session({ phase: 'off' }));
    expect(shown()).toEqual(['AvatarGoodbye, my friend.']);
  });

  it('an error hides everything, also the rest of that answer; the next answer is shown again', () => {
    const { events, shown, line } = captions();
    line('One two three.', 3);
    events.emit('voice:error', 'unreachable');
    expect(shown()).toBeNull();
    line('One two three.', 7);
    expect(shown()).toBeNull(); // on a small screen the banner stands there now
    events.emit('caption:line', null);
    line('A new one.', 1);
    expect(shown()).toEqual(['AvatarA new one.']);

    events.emit('caption:line', null);
    events.emit('voice:error', 'mic-denied'); // nothing was shown
    line('The demo.', 3);
    expect(shown()).toEqual(['AvatarThe demo.']);
  });

  it('destroy() removes the box and the log', () => {
    const { panel, host, events } = captions();
    panel.destroy();
    expect(host.childElementCount).toBe(0);
    expect(events.handlerCount()).toBe(0);
  });
});

describe('captions: the log for screen readers', () => {
  it('the moving box is hidden from them; the log stands outside of it', () => {
    const { find } = captions();
    expect(find('.transcript-box').getAttribute('aria-hidden')).toBe('true');
    expect(find('[role="log"]').closest('.user-captions')).toBeNull();
  });

  it('gets each sentence once, when it has been heard', () => {
    const { events, line, log } = captions();
    const text = 'It costs 3.5 euros. "Really?" Yes… and more';
    events.emit('transcript:user', 'How much?');
    line(text, 0);
    line(text, 'It costs 3.5'.length);
    expect(log()).toEqual(['You: How much?']);
    line(text, 'It costs 3.5 euros.'.length);
    line(text, 'It costs 3.5 euros.'.length);
    expect(log()).toEqual(['You: How much?', 'Avatar: It costs 3.5 euros.']);
    line(text, text.length);
    expect(log().slice(2)).toEqual(['Avatar: "Really?"', 'Avatar: Yes…']);
    events.emit('caption:line', null);
    expect(log().slice(4)).toEqual(['Avatar: and more']);
    line('Again.', 6);
    expect(log().slice(5)).toEqual(['Avatar: Again.']);
  });

  it('one event can cross three sentences', () => {
    const { line, log } = captions();
    line('One. Two! Three?', 16);
    expect(log()).toEqual(['Avatar: One.', 'Avatar: Two!', 'Avatar: Three?']);
  });

  it('after a cut only the words that were heard, and nothing when none was', () => {
    const { events, line, log } = captions();
    line('One two three.', 7);
    line('One two', 7);
    events.emit('caption:line', null);
    line('Never heard.', 0);
    events.emit('caption:line', null);
    expect(log()).toEqual(['Avatar: One two']);
  });

  it('keeps the last 50 entries', () => {
    const { events, log } = captions();
    for (let i = 1; i <= 60; i++) events.emit('transcript:user', `${i}`);
    expect(log()).toHaveLength(50);
    expect(log()[0]).toBe('You: 11');
  });
});
