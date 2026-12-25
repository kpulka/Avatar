// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chipView, createStateChip } from '../src/ui/user/state-chip';
import { t, type CopySlot } from '../src/app/copy';
import type { SessionState } from '../src/types/voice';
import { createUiFixture, session } from './helpers/ui-fixtures';

type Row = [Partial<SessionState>, string, CopySlot | null, CopySlot | null, boolean];

const TABLE: Row[] = [
  [{ phase: 'off' }, 'off', null, null, false],
  [{ phase: 'mic-prompt' }, 'mic-prompt', 'status.micPrompt', null, false],
  [{ phase: 'connecting' }, 'connecting', 'status.connecting', null, false],
  [{}, 'your-turn', 'status.listening', 'status.listeningHint', true],
  [{ muted: true }, 'muted', 'status.muted', 'status.mutedHint', false],
  [{ turn: 'thinking' }, 'thinking', 'status.thinking', null, false],
  [{ turn: 'thinking', muted: true }, 'thinking', 'status.thinking', 'status.muted', false],
  [{ turn: 'agent' }, 'speaking', 'status.speaking', 'status.speakingHint', false],
  [{ turn: 'agent', muted: true }, 'speaking', 'status.speaking', 'status.muted', false],
  [{ phase: 'reconnecting' }, 'reconnecting', 'status.reconnecting', 'status.reconnectingHint', false],
  [{ phase: 'reconnecting', turn: 'agent' }, 'reconnecting', 'status.reconnecting', 'status.reconnectingHint', false],
];

const text = (slot: CopySlot | null): string => (slot ? t(slot) : '');

function mount() {
  const fixture = createUiFixture();
  const handle = createStateChip().mount(fixture.ctx);
  const root = fixture.host.querySelector('.state-chip') as HTMLElement;
  const part = (name: string): HTMLElement => root.querySelector(`.chip-${name}`) as HTMLElement;
  return { ...fixture, handle, root, part };
}

describe('state chip', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each(TABLE)('%j shows %s', (state, name, label, hint, meter) => {
    expect(chipView(session(state))).toEqual({ state: name, label: text(label), hint: text(hint), meter });

    const { events, root, part } = mount();
    events.emit('voice:session', session(state));
    expect(root.dataset.state).toBe(name);
    expect(part('label').textContent).toBe(text(label));
    expect(part('hint').textContent).toBe(text(hint));
    expect(part('meter').classList.contains('hidden')).toBe(!meter);
  });

  it('the demo has a name of its own while it loads and plays', () => {
    expect(chipView(session({ phase: 'off' }), true)).toEqual({ state: 'demo', label: t('status.demo'), hint: '', meter: false });
    expect(chipView(session({ phase: 'mic-prompt' }), true).state).toBe('mic-prompt'); // a call counts more

    const { events, root } = mount();
    events.emit('demo:state', 'off');
    expect(root.dataset.state).toBe('off');
    events.emit('demo:state', 'loading');
    expect(root.dataset.state).toBe('demo');
    events.emit('demo:state', 'playing');
    expect(root.dataset.state).toBe('demo');
    events.emit('demo:state', 'off');
    expect(root.dataset.state).toBe('off');
  });

  it('is in the page before the first text, with one polite status region', () => {
    const { root, part } = mount();
    expect(root.dataset.state).toBe('off');
    expect(part('label').getAttribute('role')).toBe('status');
    expect(part('label').getAttribute('aria-live')).toBe('polite');
    expect(part('dot').getAttribute('aria-hidden')).toBe('true');
    expect(part('meter').getAttribute('aria-hidden')).toBe('true');
  });

  it.each(['live', 'reconnecting'] as const)('after "%s" it says for 3 s that the conversation has ended', (phase) => {
    const { events, root, part } = mount();
    events.emit('voice:session', session({ phase }));
    events.emit('voice:session', session({ phase: 'off' }));
    expect(root.dataset.state).toBe('ended');
    expect(part('label').textContent).toBe(t('status.ended'));
    vi.advanceTimersByTime(2999);
    expect(root.dataset.state).toBe('ended');
    vi.advanceTimersByTime(1);
    expect(root.dataset.state).toBe('off');
    expect(part('label').textContent).toBe('');
  });

  // R12
  it('the late answer about the demo clip leaves "Conversation ended" alone', () => {
    const { events, root } = mount();
    events.emit('voice:session', session());
    events.emit('voice:session', session({ phase: 'off' }));
    events.emit('demo:state', 'off');
    expect(root.dataset.state).toBe('ended');
    vi.advanceTimersByTime(3000);
    expect(root.dataset.state).toBe('off');
  });

  it('a call that never went live has not ended', () => {
    const { events, root } = mount();
    events.emit('voice:session', session({ phase: 'connecting' }));
    events.emit('voice:session', session({ phase: 'off' }));
    expect(root.dataset.state).toBe('off');
  });

  it('an error or a new call takes "Conversation ended" away at once', () => {
    const { events, root } = mount();
    events.emit('voice:session', session());
    events.emit('voice:session', session({ phase: 'off' }));
    events.emit('voice:error', 'unreachable');
    expect(root.dataset.state).toBe('off');

    events.emit('voice:session', session());
    events.emit('voice:session', session({ phase: 'off' }));
    events.emit('voice:session', session({ phase: 'mic-prompt' }));
    vi.advanceTimersByTime(3000);
    expect(root.dataset.state).toBe('mic-prompt'); // the old timer does not hide the new call
  });

  it('the same state twice does not write the text again: screen readers would read it twice', () => {
    const { events, part } = mount();
    events.emit('voice:session', session());
    const written = part('label').firstChild;
    events.emit('voice:session', session());
    expect(part('label').firstChild).toBe(written);
  });

  it('the bar follows the microphone', () => {
    const { events, root } = mount();
    events.emit('voice:session', session());
    events.emit('mic:level', 0.4);
    expect((root.querySelector('.chip-meter > span') as HTMLElement).style.transform).toBe('scaleX(0.4)');
  });

  it('destroy() leaves no timer and no element behind', () => {
    const { events, handle, host } = mount();
    events.emit('voice:session', session());
    events.emit('voice:session', session({ phase: 'off' }));
    handle.destroy();
    expect(vi.getTimerCount()).toBe(0);
    expect(events.handlerCount()).toBe(0);
    expect(host.querySelector('.state-chip')).toBeNull();
  });
});
