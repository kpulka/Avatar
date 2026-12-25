// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { ConversationController } from '../src/features/conversation-controller';
import type { VoiceBackendEvents } from '../src/types/voice';
import { t } from '../src/app/copy';
import { TypedEventBus } from '../src/app/events';
import { AppEvents } from '../src/app/app-types';
import { createConnectionBanner } from '../src/ui/user/connection-banner';
import { createConversationDock } from '../src/ui/user/conversation-dock';
import { createCaptions } from '../src/ui/user/captions';
import { createSessionPanel } from '../src/ui/studio/panels/session-panel';
import { createVisemesPanel } from '../src/ui/studio/panels/visemes-panel';
import { avatarLoaded, createUiFixture, session } from './helpers/ui-fixtures';
import { defined } from './helpers/defined';

/** A controller with a scripted provider and microphone, and what it says on the bus. */
function makeController(options: { micError?: string } = {}) {
  const events = new TypedEventBus<AppEvents>();
  let server: VoiceBackendEvents | undefined;
  const playback = { active: true, unlocked: Promise.resolve(), play: vi.fn(() => 0), cancel: vi.fn() };
  const mic = {
    start: vi.fn(async () => {
      if (options.micError) throw Object.assign(new Error('x'), { name: options.micError });
    }),
    stop: vi.fn(),
    setMuted: vi.fn(),
  };
  const controller = new ConversationController({
    backend: { connect: (serverEvents: VoiceBackendEvents) => (server = serverEvents), sendMic: vi.fn(), sendToolResult: vi.fn() },
    mic: mic as never,
    output: { claim: () => playback, cancel: vi.fn(), owner: () => null, sounding: false, watch: () => () => undefined } as never,
    tools: [],
    embedBridge: {
      setCallbacks: vi.fn(),
      notifyStateChange: vi.fn(),
      notifyPhase: vi.fn(),
      notifyConversation: vi.fn(),
      notifyTranscript: vi.fn(),
      notifyError: vi.fn(),
    } as never,
    events,
    say: vi.fn(),
    hasAvatar: () => true,
    getAgent: () => ({ id: 'agent_test', source: 'settings' }),
  });
  const seen: Array<[string, unknown]> = [];
  for (const name of ['toast', 'voice:error', 'voice:session', 'voice:state', 'transcript:agent'] as const) {
    events.on(name, (payload: unknown) => seen.push([name, payload]));
  }
  return { controller, seen, server: () => defined(server) };
}

describe('conversation feedback hygiene and recovery (15-05)', () => {
  it('mic denied: start resolves, voice:error carries a code after the state, and nothing claims listening', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { controller, seen } = makeController({ micError: 'NotAllowedError' });
    await expect(controller.start()).resolves.toBeUndefined();
    expect(seen.at(-1)).toEqual(['voice:error', 'mic-denied']);
    expect(seen).not.toContainEqual(['voice:state', 'listening']);
    expect(seen.filter(([name]) => name === 'toast')).toEqual([]);
    warn.mockRestore();
  });

  it('a correction of the agent does not reach the page (C3)', async () => {
    const { controller, server, seen } = makeController();
    await controller.start();
    server().agentText('what was really said', true);
    expect(seen.filter(([name]) => name === 'transcript:agent')).toEqual([]);
  });

  it('an error of a running call reaches the banner as a code, without a toast', async () => {
    const { controller, server, seen } = makeController();
    await controller.start();
    server().ready();
    server().ended('unreachable');
    expect(seen.at(-1)).toEqual(['voice:error', 'unreachable']);
    expect(seen.filter(([name]) => name === 'toast')).toEqual([]);
  });

  it('start/stop/mute/skip produce no toasts', async () => {
    const { controller, server, seen } = makeController();
    await controller.start();
    server().ready();
    controller.toggleMute();
    controller.skip();
    await controller.stop();
    expect(seen.filter(([name]) => name === 'toast')).toEqual([]);
    expect(seen).toContainEqual(['voice:session', { phase: 'live', turn: 'user', muted: true }]);
  });

  it('connection banner: voice:error shows it with retry; retry starts again; a live session hides it', async () => {
    const fixture = createUiFixture();
    createConnectionBanner().mount(fixture.ctx);
    const banner = fixture.host.querySelector('.conn-error') as HTMLElement;
    const title = (): string => banner.querySelector('.conn-error-title')?.textContent ?? '';
    const button = banner.querySelector('button') as HTMLButtonElement;
    expect(banner.classList.contains('hidden')).toBe(true);
    expect(banner.getAttribute('role')).toBe('alert');

    for (const [code, slot] of [
      ['mic-denied', 'errors.mic.denied'],
      ['mic-missing', 'errors.mic.missing'],
      ['unreachable', 'errors.agent.unreachable'],
      ['rejected', 'errors.agent.rejected'],
      ['no-calls-left', 'errors.agent.noCallsLeft'],
      ['sound-lost', 'errors.sound.lost'],
    ] as const) {
      fixture.events.emit('voice:error', code);
      expect(banner.classList.contains('hidden')).toBe(false);
      expect(banner.textContent).toContain(t(slot, { button: t('panel.retry') }));
    }
    expect(title()).toBe(t('errors.connection.title'));
    expect(button.textContent).toBe(t('panel.retry'));

    button.click();
    expect(fixture.spies.conversationStart).toHaveBeenCalledTimes(1);
    expect(banner.classList.contains('hidden')).toBe(true);

    for (const phase of ['mic-prompt', 'connecting', 'live', 'reconnecting'] as const) {
      fixture.events.emit('voice:error', 'unreachable');
      expect(banner.classList.contains('hidden')).toBe(false);
      fixture.events.emit('voice:session', session({ phase }));
      expect(banner.classList.contains('hidden'), phase).toBe(true);
    }
  });

  it.each([
    ['connecting', false],
    ['live', true],
    ['reconnecting', true],
  ] as const)('connection banner: an error after "%s" says that a running conversation stopped: %s', (phase, wasRunning) => {
    const fixture = createUiFixture();
    createConnectionBanner().mount(fixture.ctx);
    const read = (): string[] =>
      ['.conn-error-title', 'button'].map((part) => fixture.host.querySelector(`.conn-error ${part}`)?.textContent ?? '');
    const notStarted = [t('errors.connection.title'), t('panel.retry')];
    fixture.events.emit('voice:session', session({ phase }));
    fixture.events.emit('voice:session', session({ phase: 'off' }));
    fixture.events.emit('voice:error', 'unreachable');
    expect(read()).toEqual(wasRunning ? [t('errors.connection.stoppedTitle'), t('errors.connection.startAgain')] : notStarted);
    fixture.events.emit('voice:error', 'rejected'); // the next error belongs to a new try
    expect(read()).toEqual(notStarted);
  });

  // R11
  it.each(['mic-denied', 'mic-missing', 'sound-lost'] as const)('connection banner: "%s" names the button that is there', (code) => {
    const fixture = createUiFixture();
    createConnectionBanner().mount(fixture.ctx);
    const read = (part: string): string => fixture.host.querySelector(`.conn-error ${part}`)?.textContent ?? '';
    for (const phase of ['off', 'live'] as const) {
      fixture.events.emit('voice:session', session({ phase }));
      fixture.events.emit('voice:error', code);
      expect(read('.conn-error-body')).toContain(`press ${read('button')}.`);
    }
  });

  it('connection banner: a demo that starts takes it away, the news that there is a demo does not', () => {
    const fixture = createUiFixture();
    createConnectionBanner().mount(fixture.ctx);
    const banner = fixture.host.querySelector('.conn-error') as HTMLElement;
    fixture.events.emit('voice:error', 'mic-denied');
    fixture.events.emit('demo:state', 'off');
    expect(banner.classList.contains('hidden')).toBe(false);
    fixture.events.emit('demo:state', 'loading');
    expect(banner.classList.contains('hidden')).toBe(true);
  });

  it('connection banner: when it goes away with the focus inside, the dock gets the focus', () => {
    const fixture = createUiFixture();
    createConversationDock().mount(fixture.ctx);
    createConnectionBanner().mount(fixture.ctx);
    fixture.events.emit('voice:error', 'unreachable');
    const retry = fixture.host.querySelector('.conn-error button') as HTMLButtonElement;
    retry.focus();
    retry.click();
    expect(document.activeElement).toBe(fixture.host.querySelector('.user-dock'));
  });

  describe('dock', () => {
    function dock(options: Parameters<typeof createUiFixture>[0] = {}) {
      const fixture = createUiFixture(options);
      createConversationDock().mount(fixture.ctx);
      fixture.events.emit('avatar:loaded', avatarLoaded());
      const root = fixture.host.querySelector('.user-dock') as HTMLElement;
      const button = (name: string): HTMLButtonElement => root.querySelector(`.btn-${name}`) as HTMLButtonElement;
      const label = (name: string): string => button(name).querySelector('.btn-label')?.textContent ?? '';
      /** Labels of the visible buttons; `*` is the main one, `-` one without effect. */
      const shown = (): string[] =>
        ['demo', 'call', 'mute', 'skip']
          .filter((name) => !button(name).classList.contains('hidden'))
          .map((name) => {
            const mark = button(name).classList.contains('is-primary') ? '*' : '';
            return `${label(name)}${mark}${button(name).getAttribute('aria-disabled') === 'true' ? '-' : ''}`;
          });
      return { ...fixture, root, button, shown };
    }

    it.each([
      [{ phase: 'off' }, ['Start conversation*']],
      [{ phase: 'mic-prompt' }, ['End']],
      [{ phase: 'connecting' }, ['End']],
      [{ turn: 'user' }, ['End', 'Mute', 'Skip-']],
      [{ turn: 'user', muted: true }, ['End', 'Unmute', 'Skip-']],
      [{ turn: 'thinking' }, ['End', 'Mute', 'Skip-']],
      [{ turn: 'agent' }, ['End', 'Mute', 'Skip']],
      [{ phase: 'reconnecting', turn: 'agent', muted: true }, ['End', 'Unmute', 'Skip-']],
    ] as const)('%j shows %j', (state, buttons) => {
      const { events, shown, button } = dock();
      events.emit('voice:session', session(state));
      expect(shown()).toEqual(buttons);
      expect(button('call').classList.contains('active')).toBe(buttons[0] === 'End');
      expect(button('call').getAttribute('aria-label')).toBe(buttons[0] === 'End' ? t('dock.endAria') : t('dock.start'));
      expect(button('mute').hasAttribute('aria-pressed')).toBe(false); // the name says it
    });

    it('demo: which buttons are there and which one is the main one', () => {
      const { events, shown, button, spies } = dock();
      expect(shown()).toEqual(['Start conversation*']); // no clip
      events.emit('demo:state', 'off');
      expect(shown()).toEqual(['Play demo*', 'Start conversation']);
      expect(button('demo').getAttribute('aria-label')).toBe(t('dock.demoAria'));
      expect(button('call').classList.contains('btn-subtle')).toBe(true);
      expect(button('demo').classList.contains('btn-subtle')).toBe(false);

      button('demo').click();
      expect(spies.playDemo).toHaveBeenCalledTimes(1);
      for (const state of ['loading', 'playing'] as const) {
        events.emit('demo:state', state);
        expect(shown()).toEqual(['Stop demo', 'Start conversation*']);
        expect(button('demo').classList.contains('btn-subtle')).toBe(true);
      }
      button('demo').dispatchEvent(new MouseEvent('click', { detail: 2 }));
      expect(spies.stopDemo).not.toHaveBeenCalled(); // the second click of a double click
      button('demo').click();
      expect(spies.stopDemo).toHaveBeenCalledTimes(1);

      events.emit('demo:state', 'off');
      expect(shown()).toEqual(['Play demo', 'Start conversation*']); // it was heard, now the conversation is next
      events.emit('voice:session', session());
      expect(shown()).toEqual(['End', 'Mute', 'Skip-']);
    });

    it('demo without an agent: Play demo stays the main button', () => {
      const { events, shown, button } = dock({ hasAgent: false });
      events.emit('demo:state', 'off');
      expect(shown()).toEqual(['Play demo*']);
      button('demo').click();
      events.emit('demo:state', 'loading');
      expect(shown()).toEqual(['Stop demo']);
      events.emit('demo:state', 'off');
      expect(shown()).toEqual(['Play demo*']);
    });

    it('nobody can start anything before the avatar is there', () => {
      const fixture = createUiFixture();
      createConversationDock().mount(fixture.ctx);
      fixture.events.emit('demo:state', 'off');
      const buttons = ['.btn-demo', '.btn-call'].map((name) => fixture.host.querySelector(name) as HTMLButtonElement);
      expect(buttons.map((button) => button.disabled)).toEqual([true, true]);
      fixture.events.emit('avatar:loaded', avatarLoaded());
      expect(buttons.map((button) => button.disabled)).toEqual([false, false]);
    });

    it('is one named group', () => {
      const { root } = dock();
      expect(root.getAttribute('role')).toBe('group');
      expect(root.getAttribute('aria-label')).toBe(t('dock.regionAria'));
    });

    it('the buttons call the service, also while the connection is being opened again', () => {
      const { events, button, spies } = dock();
      button('call').click();
      expect(spies.conversationStart).toHaveBeenCalledTimes(1);
      events.emit('voice:session', session({ turn: 'agent' }));
      button('skip').click();
      expect(spies.conversationSkip).toHaveBeenCalledTimes(1);

      events.emit('voice:session', session({ phase: 'reconnecting', turn: 'agent' }));
      button('skip').click();
      expect(spies.conversationSkip).toHaveBeenCalledTimes(1);
      button('mute').click();
      expect(spies.conversationToggleMute).toHaveBeenCalledTimes(1);
      button('call').click();
      expect(spies.conversationStop).toHaveBeenCalledTimes(1);
      expect(spies.conversationStart).toHaveBeenCalledTimes(1);
    });

    it('a double click does not end what it has started', () => {
      const { events, button, spies } = dock();
      button('call').dispatchEvent(new MouseEvent('click', { detail: 1 }));
      events.emit('voice:session', session({ phase: 'mic-prompt' }));
      button('call').dispatchEvent(new MouseEvent('click', { detail: 2 }));
      expect(spies.conversationStart).toHaveBeenCalledTimes(1);
      expect(spies.conversationStop).not.toHaveBeenCalled();
    });

    it('a sample phrase is not a call', () => {
      const { events, shown } = dock();
      events.emit('voice:state', 'speaking');
      expect(shown()).toEqual(['Start conversation*']);
    });

    it('when the button with the focus goes away, the dock gets the focus', () => {
      const { events, root, button } = dock();
      events.emit('voice:session', session());
      button('mute').focus();
      events.emit('voice:session', session({ turn: 'agent' }));
      expect(document.activeElement).toBe(button('mute'));
      events.emit('voice:session', session({ phase: 'off' }));
      expect(document.activeElement).toBe(root);
    });

    it('without an agent there is no "Start conversation", and an agent id in the settings brings it back', () => {
      const options = { hasAgent: false };
      const { root, shown, store } = dock(options);
      expect(shown()).toEqual([]);
      expect(root.classList.contains('hidden')).toBe(true);
      options.hasAgent = true;
      store.setStudio('agentId', 'agent_test');
      expect(shown()).toEqual(['Start conversation*']);
      expect(root.classList.contains('hidden')).toBe(false);
    });
  });

  it('captions flash on interruption', () => {
    const fixture = createUiFixture();
    createCaptions().mount(fixture.ctx);
    fixture.events.emit('speech:interruption', 'user_interrupted');
    expect(fixture.host.querySelector('.agent-line')?.classList.contains('caption-flash')).toBe(true);
    fixture.events.emit('caption:line', { text: 'what was heard', spokenChars: 14 });
    expect(fixture.host.querySelector('.agent-line .transcript-text')?.textContent).toBe('what was heard');
  });

  it('session panel: no dead mic control and no stale copy; points to user settings', () => {
    const fixture = createUiFixture();
    createSessionPanel().mount(fixture.ctx);
    expect(fixture.host.querySelector('select')).toBeNull();
    expect(fixture.host.textContent).not.toContain('11-06');
    expect(fixture.host.textContent).toContain('Settings');
  });

  it('visemes: "Reset all" goes through a confirm dialog; cancel keeps overrides, accept wipes them', () => {
    const fixture = createUiFixture();
    fixture.store.setStudio('visemeOverrides', { AA: { jawOpen: 0.5 } });
    createVisemesPanel().mount(fixture.ctx);
    const resetAll = fixture.host.querySelector('.btn-danger') as HTMLButtonElement;
    resetAll.click();
    expect(fixture.modalCalls).toHaveLength(1);
    expect(defined(fixture.modalCalls[0]).title).toContain('Reset all');
    const modalButtons = [...defined(fixture.modalCalls[0]).content.querySelectorAll<HTMLButtonElement>('button')];
    const accept = defined(modalButtons[0]);
    const cancel = defined(modalButtons[1]);

    cancel.click();
    expect(fixture.spies.modalClose).toHaveBeenCalledTimes(1);
    expect(fixture.host.querySelectorAll('.viseme-chip.modified').length).toBeGreaterThan(0);

    accept.click();
    expect(fixture.host.querySelectorAll('.viseme-chip.modified')).toHaveLength(0);
  });
});
