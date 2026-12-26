// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chipView, createStateChip } from '../src/ui/user/state-chip';
import { t, type CopySlot } from '../src/app/copy';
import { SessionRecorder } from '../src/audio/session-recorder';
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

  it('says so when the time limit of the service has ended the conversation', () => {
    const { events, root, part } = mount();
    events.emit('voice:session', session());
    events.emit('voice:session', session({ phase: 'off', timeUp: true }));
    expect(root.dataset.state).toBe('ended');
    expect(part('label').textContent).toBe(`${t('status.ended')} ${t('status.timeUp')}`);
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

  describe('something is in the way', () => {
    const PAUSED = ['paused', 'status.paused', 'status.pausedHint'] as const;
    it.each([
      [{ paused: true }, ...PAUSED],
      [{ paused: true, phase: 'mic-prompt' }, ...PAUSED],
      [{ paused: true, phase: 'reconnecting' }, ...PAUSED],
      [{ paused: true, turn: 'agent' }, ...PAUSED],
      [{ paused: true, muted: true }, ...PAUSED],
      [{ paused: true, turn: 'thinking', slow: true }, ...PAUSED],
      [{ paused: true, turn: 'thinking', slow: true, muted: true }, ...PAUSED],
      [{ turn: 'thinking', slow: true }, 'slow', 'status.slow', 'status.slowHint'],
      // "You can go on speaking" would be wrong while the microphone is off.
      [{ turn: 'thinking', slow: true, muted: true }, 'slow', 'status.slow', 'status.muted'],
    ] as Array<[Partial<SessionState>, string, CopySlot, CopySlot]>)('%j shows and reads out %s', (state, name, label, notice) => {
      const { events, root, part } = mount();
      events.emit('voice:session', session(state));
      expect(root.dataset.state).toBe(name);
      expect(part('label').getAttribute('role')).toBe('status');
      expect(part('label').textContent).toBe(`${t(label)} ${t(notice)}`);
      expect(part('notice').textContent).toBe(t(notice));
      expect(part('hint').textContent).toBe(''); // a small screen hides it
      expect(part('meter').classList.contains('hidden')).toBe(true);
      expect(root.classList.contains('has-notice')).toBe(true);

      events.emit('voice:session', session({ phase: 'connecting' }));
      expect(part('label').textContent).toBe(t('status.connecting'));
      expect(root.classList.contains('has-notice')).toBe(false);
    });
  });

  describe('after a reconnect', () => {
    const FORGOTTEN = t('status.reconnected');
    const reconnected = (state: Partial<SessionState> = {}) => {
      const chip = mount();
      chip.events.emit('voice:session', session({ phase: 'reconnecting' }));
      chip.events.emit('voice:session', session(state));
      return chip;
    };
    const notice = ({ root }: ReturnType<typeof mount>): string => root.querySelector('.chip-notice')?.textContent ?? '';

    it('it says for 6 s that the avatar may have forgotten what was said', () => {
      const chip = reconnected();
      expect(chip.part('label').textContent).toBe(`${t('status.listening')} ${FORGOTTEN}`);
      vi.advanceTimersByTime(3000);
      chip.events.emit('voice:session', session({ turn: 'agent' }));
      expect(chip.part('label').textContent).toBe(`${t('status.speaking')} ${FORGOTTEN}`);
      vi.advanceTimersByTime(2999);
      expect(notice(chip)).toBe(FORGOTTEN);
      vi.advanceTimersByTime(1);
      expect(notice(chip)).toBe('');
      expect(chip.part('hint').textContent).toBe(t('status.speakingHint'));
    });

    it('a pause of the sound counts more', () => {
      expect(notice(reconnected({ paused: true }))).toBe(t('status.pausedHint'));
    });

    it('it is over when the connection is lost again or the call ends, and a first greeting does not say it', () => {
      for (const phase of ['reconnecting', 'off'] as const) {
        const chip = reconnected();
        chip.events.emit('voice:session', session({ phase }));
        expect(notice(chip)).toBe('');
        chip.events.emit('voice:session', session({ phase: 'connecting' }));
        chip.events.emit('voice:session', session());
        expect(notice(chip)).toBe('');
        chip.handle.destroy();
      }
      expect(vi.getTimerCount()).toBe(0);
    });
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

  // R11
  it('says that the call is being recorded, for as long as it is', () => {
    const fixture = createUiFixture();
    const recorder = new SessionRecorder();
    Object.assign(fixture.ctx.services, { recorder });
    const handle = createStateChip().mount(fixture.ctx);
    const sign = fixture.host.querySelector('.recording-sign') as HTMLElement;
    const isShown = (): boolean => !sign.classList.contains('hidden');
    expect(sign.textContent).toBe('Recording');
    expect(isShown()).toBe(false);
    recorder.setArmed(true);
    expect(isShown()).toBe(false);
    const tap = recorder.begin('agent_of_a_test');
    expect(isShown()).toBe(true);
    fixture.events.emit('voice:session', session({ turn: 'agent' })); // whatever the chip says besides
    expect(isShown()).toBe(true);
    tap?.ended('page');
    expect(isShown()).toBe(false);

    handle.destroy();
    recorder.setArmed(true);
    recorder.begin('agent_of_a_test');
    expect(isShown()).toBe(false);
  });

  it('has no such sign where nothing can be recorded', () => {
    const fixture = createUiFixture();
    Object.assign(fixture.ctx.services, { recorder: null });
    createStateChip().mount(fixture.ctx);
    expect(fixture.host.querySelector('.recording-sign')).toBeNull();
  });
});
