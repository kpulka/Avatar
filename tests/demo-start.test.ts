// @vitest-environment jsdom
/** Demo and conversation through the real dock, the real `ConversationController` and the real `SpeechOutput`. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationController } from '../src/features/conversation-controller';
import { createConversationDock } from '../src/ui/user/conversation-dock';
import { speechFixture } from './helpers/speech-fixture';
import { avatarLoaded, createUiFixture } from './helpers/ui-fixtures';

const file = (name: string): Response => new Response(new Uint8Array(readFileSync(`public/demo/${name}`)));

async function page(hasAvatar = true) {
  let answerSound = (): void => undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn((address: string) =>
      address.endsWith('.json')
        ? Promise.resolve(file('demo-hello.json'))
        : new Promise<Response>((resolve) => (answerSound = () => resolve(file('demo-hello.wav'))))
    )
  );
  const ui = createUiFixture();
  const speech = speechFixture({ events: ui.events });
  const backend = { connect: vi.fn(), sendMic: vi.fn(), sendToolResult: vi.fn() };
  const mic = { start: vi.fn(async () => undefined), stop: vi.fn(), setMuted: vi.fn() };
  const controller = new ConversationController({
    backend,
    mic: mic as never,
    output: speech.output,
    tools: [],
    embedBridge: {
      setCallbacks: vi.fn(),
      notifyStateChange: vi.fn(),
      notifyPhase: vi.fn(),
      notifyConversation: vi.fn(),
      notifyTranscript: vi.fn(),
      notifyError: vi.fn(),
    } as never,
    events: ui.events,
    say: vi.fn(),
    hasAvatar: () => hasAvatar,
    getAgent: () => ({ id: 'agent_test', source: 'settings' }),
  });
  ui.ctx.services.conversation = controller;
  createConversationDock().mount(ui.ctx);
  ui.events.emit('avatar:loaded', avatarLoaded());
  const states: string[] = [];
  ui.events.on('demo:state', (state) => states.push(state));
  await controller.prepareDemo();
  const click = (name: string): void => (ui.host.querySelector(`.btn-${name}`) as HTMLButtonElement).click();
  return { ...speech, controller, backend, states, click, answerSound: () => answerSound() };
}

/** The clip is read from a `Response`, which needs a few turns of the event loop. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(1);
  await new Promise<void>((resolve) => setImmediate(resolve));
  for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(1);
};

describe('a conversation starts during the demo', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('while it loads: the late file does not bring it back', async () => {
    const p = await page();
    p.click('demo');
    expect(p.states).toEqual(['off', 'loading']);
    p.click('call');
    expect(p.states).toEqual(['off', 'loading', 'off']);
    p.answerSound();
    await settle();
    expect(p.engine.playChunk).not.toHaveBeenCalled();
    expect(p.states).toHaveLength(3);
    expect(p.output.owner()).toBe('live');
    p.controller.dispose();
  });

  it('while it plays: it is silent at once and stays so', async () => {
    const p = await page();
    p.click('demo');
    p.answerSound();
    await settle();
    expect(p.states.at(-1)).toBe('playing');
    expect(p.output.owner()).toBe('demo');
    expect(p.output.sounding).toBe(true);

    p.click('call');
    expect(p.output.sounding).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000); // longer than the clip
    expect(p.states).toEqual(['off', 'loading', 'playing', 'off']);
    expect(p.engine.playChunk).toHaveBeenCalledTimes(1);
    p.controller.dispose();
  });

  it('playDemo() does nothing before the avatar stands there', async () => {
    const p = await page(false);
    void p.controller.playDemo();
    expect(p.states).toEqual(['off']);
    expect(p.engine.unlock).not.toHaveBeenCalled();
  });

  it('dispose() ends a demo', async () => {
    const p = await page();
    p.click('demo');
    p.controller.dispose();
    expect(p.states.at(-1)).toBe('off');
  });
});
