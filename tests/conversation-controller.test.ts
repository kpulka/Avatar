import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationController } from '../src/features/conversation-controller';
import { t } from '../src/app/copy';
import type { VoiceBackend, VoiceBackendEvents } from '../src/types/voice';
import { PAUSE_NOTICE_MS, SOUND_LOST_MS } from '../src/features/sound-watch';
import { letters, pageStub, RATE, sound, speechFixture } from './helpers/speech-fixture';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function app(options: { avatar?: boolean; agent?: boolean; micError?: string } = {}) {
  const speech = speechFixture({ onSounding: () => controller.onSounding() });
  let server: VoiceBackendEvents | undefined;
  const backend = {
    connect: vi.fn((events: VoiceBackendEvents) => void (server = events)),
    sendMic: vi.fn(),
    sendToolResult: vi.fn(),
  } satisfies VoiceBackend;
  const mic = {
    onLost: (_error: unknown): void => undefined,
    onDropped: (): void => undefined,
    setMuted: vi.fn(),
    start: vi.fn(async (_onPcm: (pcm: Int16Array) => void) => {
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
    notifyError: vi.fn((code: string, _message: string) => void log.push(`page: error ${code}`)),
    notifyTranscript: vi.fn(),
    notifyPhase: vi.fn(),
    notifyConversation: vi.fn(),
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
    getAgent: () => (options.agent === false ? { id: '', source: 'none' } : { id: 'agent_test', source: 'settings' }),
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

  it('without an agent id nothing is opened: the page and an embedding page hear the reason', async () => {
    const a = app({ agent: false });
    expect(a.controller.hasAgent()).toBe(false);
    await a.controller.start();
    expect(a.log).toEqual(['error: rejected', 'page: error rejected']);
    a.log.length = 0;
    a.page().onConnect?.();
    await flush();
    expect(a.log).toEqual(['error: rejected', 'page: error rejected']);
    expect(a.mic.start).not.toHaveBeenCalled();
    expect(a.backend.connect).not.toHaveBeenCalled();
  });

  it('mic:level comes only while the visitor can speak, and ends with one 0', async () => {
    const a = app();
    const levels: number[] = [];
    a.events.on('mic:level', (level) => levels.push(Math.round(level * 100) / 100));
    const speak = (): void => {
      // 100 ms at 16 kHz, in the blocks of the worklet
      for (let i = 0; i < 4; i++) a.mic.start.mock.calls[0]?.[0](new Int16Array(400).fill(5828));
    };
    void a.controller.start();
    await flush();
    speak(); // the connection does not stand yet
    expect(levels).toEqual([]);

    a.server().ready();
    speak();
    speak();
    expect(levels).toEqual([1, 1]);
    a.server().reconnecting();
    speak();
    expect(levels).toEqual([1, 1, 0]);

    a.server().ready();
    a.controller.toggleMute();
    speak();
    expect(levels).toEqual([1, 1, 0, 0]);
    a.controller.toggleMute();
    speak();
    a.server().audio({ pcm: sound(100), sampleRate: RATE, alignment: letters(), eventId: 1, isLast: true });
    speak();
    expect(levels).toEqual([1, 1, 0, 0, 1, 0]);
    expect(a.backend.sendMic).toHaveBeenCalled(); // the meter only listens
  });

  // R10
  it('mic:level is 0 as soon as the microphone is lost, while another one is opened', async () => {
    const a = app();
    const levels: number[] = [];
    a.events.on('mic:level', (level) => levels.push(level));
    void a.controller.start();
    await flush();
    a.server().ready();
    for (let i = 0; i < 4; i++) a.mic.start.mock.calls[0]?.[0](new Int16Array(400).fill(5828));
    expect(levels.at(-1)).toBeGreaterThan(0);
    a.mic.onDropped();
    expect(levels.at(-1)).toBe(0);
  });

  it('the browser stops the sound: the level is 0, after 20 s both pages hear the reason', async () => {
    pageStub();
    const a = app();
    const levels: number[] = [];
    a.events.on('mic:level', (level) => levels.push(level));
    void a.controller.start();
    await flush();
    a.server().ready();
    a.setRunning(false);
    vi.advanceTimersByTime(PAUSE_NOTICE_MS);
    expect(levels).toEqual([0]);
    vi.advanceTimersByTime(SOUND_LOST_MS);
    expect(a.log.slice(-5)).toEqual(['session: off', 'state: idle', 'page: idle', 'error: sound-lost', 'page: error sound-lost']);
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

  it('an embedding page hears every phase once, and a sentence with every code', async () => {
    const a = app();
    void a.controller.start();
    await flush();
    a.server().ready();
    a.controller.toggleMute();
    a.server().reconnecting();
    a.server().ready();
    a.server().ended('unreachable');
    const phases = a.embedBridge.notifyPhase.mock.calls.map(([phase]) => phase as string);
    expect(phases).toEqual(['mic-prompt', 'connecting', 'live', 'reconnecting', 'live', 'off']);
    expect(a.embedBridge.notifyError.mock.calls).toEqual([['unreachable', t('errors.agent.unreachable')]]);
  });

  it('the sentence of an error names the button that the visitor sees', async () => {
    const a = app();
    void a.controller.start();
    await flush();
    a.mic.onLost(new Error('gone'));
    void a.controller.start();
    await flush();
    a.server().ready();
    a.mic.onLost(new Error('gone'));
    const sentences = a.embedBridge.notifyError.mock.calls.map(([, sentence]) => sentence);
    expect(sentences[0]).toContain(`press ${t('panel.retry')}`);
    expect(sentences[1]).toContain(`press ${t('errors.connection.startAgain')}`);
  });

  it.each([
    ['visitor', (a: ReturnType<typeof app>) => void a.controller.stop()],
    ['host', (a: ReturnType<typeof app>) => a.page().onDisconnect?.()],
    ['agent', (a: ReturnType<typeof app>) => a.server().ended('agent')],
  ])('an embedding page learns who has ended the conversation: %s', async (reason, end) => {
    const a = app();
    void a.controller.start();
    await flush();
    a.server().ready('conv_1');
    vi.advanceTimersByTime(2500);
    end(a);
    expect(a.embedBridge.notifyConversation.mock.calls).toEqual([
      [{ state: 'started', conversationId: 'conv_1' }],
      [{ state: 'ended', conversationId: 'conv_1', reason, durationSec: 2.5 }],
    ]);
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

  // 23-03 R10
  it('without an avatar a phrase of the embedding page is not spoken, as a call is not started', () => {
    const a = app({ avatar: false });
    a.page().onSay?.('Hello');
    expect(a.say).not.toHaveBeenCalled();
    a.page().onConnect?.();
    expect(vi.mocked(console.warn).mock.calls).toEqual([
      ['[Conversation] Not started: there is no avatar on the stage.'],
      ['[Conversation] Not started: there is no avatar on the stage.'],
    ]);
  });

  // 23-03 R06
  it('an interruption before any sound reaches the bus', async () => {
    const a = app();
    const unheard = vi.fn();
    a.events.on('answer:unheard', unheard);
    void a.controller.start();
    await flush();
    a.server().ready();
    a.server().interrupted(1);
    expect(unheard).toHaveBeenCalledTimes(1);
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
