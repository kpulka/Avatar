import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationController } from '../src/features/conversation-controller';
import type { VoiceBackend, VoiceBackendEvents } from '../src/types/voice';
import { letters, RATE, sound, speechFixture } from './helpers/speech-fixture';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function app(options: { avatar?: boolean; micError?: string } = {}) {
  const speech = speechFixture({ onSounding: () => controller.onSounding() });
  let server: VoiceBackendEvents | undefined;
  const backend = {
    connect: vi.fn((events: VoiceBackendEvents) => void (server = events)),
    sendMic: vi.fn(),
    sendToolResult: vi.fn(),
  } satisfies VoiceBackend;
  const mic = {
    onLost: (_error: unknown): void => undefined,
    setMuted: vi.fn(),
    start: vi.fn(async () => {
      if (options.micError) throw Object.assign(new Error('x'), { name: options.micError });
    }),
    stop: vi.fn(),
    setDeviceId: vi.fn(),
    listDevices: vi.fn(async () => []),
  };
  const log: string[] = [];
  let page: Record<string, ((...args: string[]) => void) | undefined> = {};
  const embedBridge = {
    setCallbacks: (callbacks: typeof page) => (page = { ...page, ...callbacks }),
    notifyStateChange: (state: string) => log.push(`page: ${state}`),
    notifyError: (code: string) => log.push(`page: error ${code}`),
    notifyTranscript: vi.fn(),
  };
  speech.events.on('voice:session', ({ phase }) => log.push(`session: ${phase}`));
  speech.events.on('voice:state', (state) => log.push(`state: ${state}`));
  speech.events.on('voice:error', (code) => log.push(`error: ${code}`));
  const say = vi.fn();
  const controller: ConversationController = new ConversationController({
    backend,
    mic: mic as never,
    output: speech.output,
    tools: [],
    embedBridge: embedBridge as never,
    events: speech.events,
    say,
    hasAvatar: () => options.avatar !== false,
  });
  return {
    ...speech,
    controller,
    backend,
    mic,
    log,
    say,
    embedBridge,
    page: () => page,
    server: () => server as VoiceBackendEvents,
  };
}

describe('ConversationController', () => {
  it('without an avatar nothing starts: no microphone, no connection, also not for an embedding page', async () => {
    const a = app({ avatar: false });
    await a.controller.start();
    a.page().onConnect?.();
    await flush();
    expect(a.mic.start).not.toHaveBeenCalled();
    expect(a.backend.connect).not.toHaveBeenCalled();
    expect(a.log).toEqual([]);
  });

  it('voice:state follows the session, only when it changes', async () => {
    const a = app();
    void a.controller.start();
    await flush();
    a.server().ready();
    a.controller.toggleMute();
    expect(a.mic.setMuted).toHaveBeenCalledWith(true);
    a.server().audio({ pcm: sound(100), sampleRate: RATE, alignment: letters(), eventId: 1, isLast: true });
    vi.advanceTimersByTime(200);
    a.server().userText('Hi');
    a.server().reconnecting();
    a.server().ready();
    await a.controller.stop();
    expect(a.log.filter((line) => line.startsWith('state'))).toEqual(
      ['thinking', 'listening', 'speaking', 'listening', 'thinking', 'listening', 'idle'].map((state) => `state: ${state}`)
    );
    expect(a.log.filter((line) => line.startsWith('page'))).toHaveLength(7);
  });

  it('a failure: session off, state idle, then the code, in this order', async () => {
    const a = app({ micError: 'NotAllowedError' });
    await a.controller.start();
    expect(a.log.slice(-5)).toEqual(['session: off', 'state: idle', 'page: idle', 'error: mic-denied', 'page: error mic-denied']);
  });

  it('a sample without a call reports speaking and idle, a comparison and a sample in a call report nothing', async () => {
    const a = app();
    a.output.claim('studio').play(sound(100), RATE, null);
    vi.advanceTimersByTime(200);
    expect(a.log).toEqual(['state: speaking', 'page: speaking', 'state: idle', 'page: idle']);
    a.output.claim('compare').play(sound(100), RATE, null);
    expect(a.log).toHaveLength(4);
    void a.controller.start();
    await flush();
    a.server().ready();
    a.log.length = 0;
    a.output.claim('studio').play(sound(100), RATE, null);
    expect(a.log).toEqual([]);
  });

  it('skip stops the answer in a call, and a sample without a call', async () => {
    const a = app();
    const interrupted = vi.fn();
    a.events.on('speech:interruption', interrupted);
    a.controller.skip();
    expect(interrupted).not.toHaveBeenCalled();
    const sample = a.output.claim('studio');
    sample.play(sound(100), RATE, null);
    a.page().onInterrupt?.();
    expect(sample.active).toBe(false);
    expect(interrupted).toHaveBeenCalledTimes(1);
  });

  it('after a hang-up the session is off at once, and voice:state speaks until the sentence was heard', async () => {
    const a = app();
    void a.controller.start();
    await flush();
    a.server().ready();
    a.server().audio({ pcm: sound(500), sampleRate: RATE, alignment: letters(), eventId: 1, isLast: true });
    a.log.length = 0;
    a.server().ended('agent');
    expect(a.log).toEqual(['session: off']);
    vi.advanceTimersByTime(520);
    expect(a.log).toEqual(['session: off', 'state: idle', 'page: idle']);
  });

  it('a correction goes only to the embedding page', async () => {
    const a = app();
    const seen = vi.fn();
    a.events.on('transcript:agent', seen);
    void a.controller.start();
    await flush();
    a.server().agentText('Hello there', false);
    a.server().agentText('Hello', true);
    expect(seen.mock.calls).toEqual([['Hello there']]);
    expect(a.embedBridge.notifyTranscript.mock.calls).toEqual([
      ['agent', 'Hello there'],
      ['agent', 'Hello'],
    ]);
  });

  it.each([
    ['NotAllowedError', 'mic-denied'],
    ['NotFoundError', 'mic-missing'],
  ])('the microphone is gone during a call (%s): %s', async (name, code) => {
    const a = app();
    void a.controller.start();
    await flush();
    a.server().ready();
    a.log.length = 0;
    a.mic.onLost(Object.assign(new Error('x'), { name }));
    expect(a.log).toEqual(['session: off', 'state: idle', 'page: idle', `error: ${code}`, `page: error ${code}`]);
    expect(a.mic.stop).toHaveBeenCalledTimes(1);
  });

  it('a phrase of the embedding page is spoken without the agent', () => {
    const a = app();
    a.page().onSay?.('Hello');
    expect(a.say).toHaveBeenCalledWith('Hello');
  });

  it('dispose() ends the call and lets go of the embedding page', async () => {
    const a = app();
    void a.controller.start();
    await flush();
    a.controller.dispose();
    expect(a.mic.stop).toHaveBeenCalledTimes(1);
    expect(a.log.at(-1)).toBe('page: idle');
    expect(a.page().onConnect).toBeUndefined();
    a.log.length = 0;
    a.server().ready();
    a.server().ended('unreachable');
    a.mic.onLost(new Error('late'));
    expect(a.log).toEqual([]);
  });
});
