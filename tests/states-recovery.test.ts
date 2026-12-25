// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { ConversationController } from '../src/features/conversation-controller';
import type { VoiceBackendEvents } from '../src/types/voice';
import { t } from '../src/app/copy';
import { TypedEventBus } from '../src/app/events';
import { AppEvents } from '../src/app/app-types';
import { createConnectionBanner } from '../src/ui/user/connection-banner';
import { createConversationDock } from '../src/ui/user/conversation-dock';
import { createStatusPill } from '../src/ui/user/status-pill';
import { createCaptions } from '../src/ui/user/captions';
import { createSessionPanel } from '../src/ui/studio/panels/session-panel';
import { createVisemesPanel } from '../src/ui/studio/panels/visemes-panel';
import { createUiFixture, session } from './helpers/ui-fixtures';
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
    output: { claim: () => playback, cancel: vi.fn(), owner: () => null, sounding: false } as never,
    tools: [],
    embedBridge: { setCallbacks: vi.fn(), notifyStateChange: vi.fn(), notifyTranscript: vi.fn(), notifyError: vi.fn() } as never,
    events,
    say: vi.fn(),
    hasAvatar: () => true,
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
    expect(banner.classList.contains('hidden')).toBe(true);
    expect(banner.getAttribute('role')).toBe('alert');

    fixture.events.emit('voice:error', 'mic-denied');
    expect(banner.classList.contains('hidden')).toBe(false);
    expect(banner.textContent).toContain(t('errors.mic.denied'));

    (banner.querySelector('button') as HTMLButtonElement).click();
    expect(fixture.spies.conversationStart).toHaveBeenCalledTimes(1);
    expect(banner.classList.contains('hidden')).toBe(true);

    for (const phase of ['mic-prompt', 'connecting', 'live', 'reconnecting'] as const) {
      fixture.events.emit('voice:error', 'unreachable');
      expect(banner.classList.contains('hidden')).toBe(false);
      expect(banner.textContent).toContain(t('errors.agent.unreachable'));
      fixture.events.emit('voice:session', session({ phase }));
      expect(banner.classList.contains('hidden'), phase).toBe(true);
    }
  });

  it('dock: interrupt and mute are disabled at idle, enabled while a session runs; mute exposes aria-pressed', () => {
    const fixture = createUiFixture();
    createConversationDock().mount(fixture.ctx);
    const dockButtons = [...fixture.host.querySelectorAll<HTMLButtonElement>('.dock-btn')];
    const primary = defined(dockButtons[0]);
    const mute = defined(dockButtons[1]);
    const interrupt = defined(dockButtons[2]);
    expect(mute.disabled).toBe(true);
    expect(interrupt.disabled).toBe(true);
    fixture.events.emit('voice:state', 'speaking'); // a sample phrase is not a call
    expect(interrupt.disabled).toBe(true);
    primary.click();
    expect(fixture.spies.conversationStart).toHaveBeenCalledTimes(1);
    fixture.events.emit('voice:session', session({ phase: 'mic-prompt' }));
    expect(mute.disabled).toBe(false);
    expect(interrupt.disabled).toBe(false);
    expect(mute.getAttribute('aria-pressed')).toBe('false');
    fixture.events.emit('voice:session', session({ muted: true }));
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    interrupt.click();
    expect(fixture.spies.conversationSkip).toHaveBeenCalledTimes(1);
    primary.click();
    expect(fixture.spies.conversationStop).toHaveBeenCalledTimes(1);
    fixture.events.emit('voice:session', session({ phase: 'off' }));
    expect(interrupt.disabled).toBe(true);
    expect(primary.getAttribute('aria-label')).toBe(t('dock.start'));
  });

  it.each([
    [{ phase: 'off' }, 'status.idle'],
    [{ phase: 'mic-prompt' }, 'status.micPrompt'],
    [{ phase: 'connecting' }, 'status.connecting'],
    [{}, 'status.listening'],
    [{ muted: true }, 'status.muted'],
    [{ turn: 'thinking' }, 'status.thinking'],
    [{ turn: 'agent', muted: true }, 'status.speaking'],
    [{ phase: 'reconnecting', turn: 'agent' }, 'status.reconnecting'],
  ] as const)('status pill: %j reads %s', (state, slot) => {
    const fixture = createUiFixture();
    createStatusPill().mount(fixture.ctx);
    fixture.events.emit('voice:session', session(state));
    expect(fixture.host.querySelector('.status-pill')?.textContent).toBe(t(slot));
  });

  it('captions flash on interruption', () => {
    const fixture = createUiFixture();
    createCaptions().mount(fixture.ctx);
    fixture.events.emit('speech:interruption', 'user_interrupted');
    expect(fixture.host.querySelector('.agent-line')?.classList.contains('caption-flash')).toBe(true);
    fixture.events.emit('transcript:agent', 'corrected');
    expect(fixture.host.querySelector('.agent-line .transcript-text')?.textContent).toBe('corrected');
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
