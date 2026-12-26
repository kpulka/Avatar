import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANSWER_GRACE_MS, ANSWER_WAIT_MS, SKIP_QUIET_MS, VoiceSession } from '../src/features/voice-session';
import { PAUSE_NOTICE_MS, SOUND_LOST_MS } from '../src/features/sound-watch';
import type { ClientTool, ConversationReport, VoiceBackend, VoiceBackendEvents } from '../src/types/voice';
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

/** A whole conversation without a network, a microphone or a sound card. */
function call(options: { latencySec?: number; tools?: ClientTool[]; holdMic?: boolean; onPhase?: (phase: string) => void } = {}) {
  const speech = speechFixture({ latencySec: options.latencySec });
  const connections: Array<{ events: VoiceBackendEvents; signal: AbortSignal }> = [];
  const backend = {
    connect: vi.fn((events: VoiceBackendEvents, signal: AbortSignal) => void connections.push({ events, signal })),
    sendMic: vi.fn(),
    sendToolResult: vi.fn(),
  } satisfies VoiceBackend;
  const mics: Array<{ onPcm: (pcm: Int16Array) => void; signal: AbortSignal; open: () => void; refuse: (error: unknown) => void }> = [];
  const log: string[] = [];
  const muteMic = vi.fn<(muted: boolean) => void>();
  /** Times at which the session said that nobody hears the answer in preparation. */
  const unheard: number[] = [];
  const reports: ConversationReport[] = [];
  const session = new VoiceSession({
    backend,
    output: speech.output,
    muteMic,
    openMic: (onPcm, signal) =>
      new Promise<void>((open, refuse) => {
        mics.push({ onPcm, signal, open, refuse });
        if (!options.holdMic) open();
      }),
    tools: options.tools ?? [],
    onState: ({ phase, turn, muted }) => {
      log.push(phase === 'live' ? `${turn}${muted ? ' muted' : ''}` : phase);
      options.onPhase?.(phase);
    },
    onError: (code) => log.push(`error ${code}`),
    onText: (role, text) => log.push(`${role}: ${text}`),
    onUnheard: () => void unheard.push(performance.now()),
    onConversation: (report) => void reports.push(report),
  });
  speech.events.on('speech:interruption', (reason) => log.push(reason));
  const last = <T>(list: T[]): T => list[list.length - 1] as T;
  return {
    ...speech,
    session,
    backend,
    muteMic,
    mics,
    connections,
    log,
    reports,
    unheard,
    get server() {
      return last(connections).events;
    },
    get signal() {
      return last(connections).signal;
    },
    /** The visitor says something into the microphone. */
    speak: () => last(mics).onPcm(new Int16Array(400)),
    emptyLast: () =>
      last(connections).events.audio({ pcm: new Uint8Array(0), sampleRate: RATE, alignment: null, eventId: 1, isLast: true }),
    /** A packet without sound that is not the last one. */
    empty: () => last(connections).events.audio({ pcm: new Uint8Array(0), sampleRate: RATE, alignment: null, eventId: 1, isLast: false }),
    /** One chunk of an answer. */
    say(ms: number, mark: number, more: { eventId?: number; isLast?: boolean } = {}) {
      last(connections).events.audio({
        pcm: sound(ms, mark),
        sampleRate: RATE,
        alignment: letters(),
        eventId: more.eventId ?? 1,
        isLast: more.isLast ?? false,
      });
    },
    async live() {
      void session.start();
      await flush();
      last(connections).events.ready();
    },
  };
}

describe('VoiceSession: beginning and end', () => {
  it('names each step, and listens only when the agent has answered', async () => {
    const c = call({ holdMic: true });
    void c.session.start();
    expect(c.log).toEqual(['mic-prompt']);
    expect(c.engine.unlock).toHaveBeenCalledTimes(1);
    await flush();
    c.mics[0]?.open();
    await flush();
    expect(c.log).toEqual(['mic-prompt', 'connecting']);
    c.mics[0]?.onPcm(new Int16Array(400));
    expect(c.backend.sendMic).not.toHaveBeenCalled();
    c.server.ready();
    expect(c.log).toEqual(['mic-prompt', 'connecting', 'user']);
    c.mics[0]?.onPcm(new Int16Array(400));
    expect(c.backend.sendMic).toHaveBeenCalledTimes(1);
  });

  it('gives up after 8 s without an answer and releases the microphone', async () => {
    const c = call();
    void c.session.start();
    await flush();
    vi.advanceTimersByTime(7999);
    expect(c.log.at(-1)).toBe('connecting');
    vi.advanceTimersByTime(1);
    expect(c.log.slice(-2)).toEqual(['off', 'error unreachable']);
    expect([c.mics[0]?.signal.aborted, c.signal.aborted]).toEqual([true, true]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['NotAllowedError', 'mic-denied'],
    ['SecurityError', 'mic-denied'],
    ['NotFoundError', 'mic-missing'],
    ['NotReadableError', 'mic-missing'],
  ])('microphone error %s is reported as %s, and nobody is called', async (name, code) => {
    const c = call({ holdMic: true });
    const started = c.session.start();
    await flush();
    c.mics[0]?.refuse(Object.assign(new Error(name), { name }));
    await expect(started).resolves.toBeUndefined();
    expect(c.log).toEqual(['mic-prompt', 'off', `error ${code}`]);
    expect(c.backend.connect).not.toHaveBeenCalled();
  });

  it.each([
    ['the old question first', [0, 1]],
    ['the new question first', [1, 0]],
  ])('Start, Start, cancel, Start while the browser asks, both answered late, %s: one connection', async (_name, order) => {
    const c = call({ holdMic: true });
    void c.session.start();
    void c.session.start();
    await flush();
    c.session.stop();
    void c.session.start();
    await flush();
    expect(c.mics.map((mic) => mic.signal.aborted)).toEqual([true, false]);
    for (const n of order) {
      c.mics[n]?.open();
      await flush();
    }
    expect(c.connections).toHaveLength(1);
    c.server.ready();
    expect(c.log).toEqual(['mic-prompt', 'off', 'mic-prompt', 'connecting', 'user']);
    c.mics[0]?.onPcm(new Int16Array(400));
    expect(c.backend.sendMic).not.toHaveBeenCalled();
  });

  it('a question that was cancelled and then refused says nothing', async () => {
    const c = call({ holdMic: true });
    void c.session.start();
    await flush();
    c.session.stop();
    c.mics[0]?.refuse(new Error('late'));
    await flush();
    expect(c.log).toEqual(['mic-prompt', 'off']);
  });

  it('stop() from inside the news "connecting" leaves no limit that could end the next call', async () => {
    let stopNow = true;
    const c: ReturnType<typeof call> = call({
      holdMic: true,
      onPhase: (phase) => {
        if (phase !== 'connecting' || !stopNow) return;
        stopNow = false;
        c.session.stop();
      },
    });
    void c.session.start();
    await flush();
    c.mics[0]?.open();
    await flush();
    expect(c.backend.connect).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    void c.session.start();
    await flush();
    vi.advanceTimersByTime(60_000);
    expect(c.session.getState().phase).toBe('mic-prompt');
  });

  it('no limit while the browser asks for the microphone', async () => {
    const c = call({ holdMic: true });
    void c.session.start();
    await flush();
    vi.advanceTimersByTime(120_000);
    expect(c.log).toEqual(['mic-prompt']);
  });

  it('the sound cannot be unlocked: the microphone is not asked for', async () => {
    const c = call();
    c.engine.unlock.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await expect(c.session.start()).resolves.toBeUndefined();
    expect(c.log).toEqual(['mic-prompt', 'off', 'error mic-missing']);
    expect(c.mics).toHaveLength(0);
  });

  it('a mute that is set while the sound is still being unlocked reaches the microphone after its start', async () => {
    const c = call();
    let unlocked = (): void => undefined;
    c.engine.unlock.mockImplementationOnce(() => new Promise<undefined>((done) => (unlocked = () => done(undefined))));
    void c.session.start();
    c.session.setMuted(true);
    c.muteMic.mockImplementationOnce(() => expect(c.mics).toHaveLength(1));
    unlocked();
    await flush();
    expect(c.muteMic.mock.calls).toEqual([[true], [true]]);
    c.server.ready();
    c.speak();
    expect(c.backend.sendMic).not.toHaveBeenCalled();
    c.session.setMuted(false);
    expect(c.muteMic).toHaveBeenLastCalledWith(false);
    c.speak();
    expect(c.backend.sendMic).toHaveBeenCalledTimes(1);
  });

  it('mute outside of a call does nothing', () => {
    const c = call();
    c.session.setMuted(true);
    expect(c.muteMic).not.toHaveBeenCalled();
    expect(c.log).toEqual([]);
  });

  it('nothing of a call that is over gets through', async () => {
    const c = call({ tools: [{ name: 'x', run: () => 'ok' }] });
    await c.live();
    const old = c.server;
    c.session.stop();
    const seen = c.log.length;
    old.ready();
    old.audio({ pcm: sound(100), sampleRate: RATE, alignment: null, eventId: 1, isLast: false });
    old.userText('late');
    old.agentText('late', false);
    old.replyDone();
    old.interrupted(3);
    old.reconnecting();
    old.toolCall({ id: '1', name: 'x', args: {}, expectsResult: true });
    old.ended('unreachable');
    await flush();
    expect(c.log).toHaveLength(seen);
    expect(c.played).toEqual([]);
    expect(c.backend.sendToolResult).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a rejected agent ends the call with a reason', async () => {
    const c = call();
    void c.session.start();
    await flush();
    c.server.ended('rejected');
    expect(c.log.slice(-2)).toEqual(['off', 'error rejected']);
  });

  it('a lost microphone ends the call', async () => {
    const c = call();
    await c.live();
    c.session.fail('mic-missing');
    expect(c.log.slice(-2)).toEqual(['off', 'error mic-missing']);
    expect(c.signal.aborted).toBe(true);
  });

  it('stop() ends the sound at once and every call starts unmuted', async () => {
    const c = call();
    await c.live();
    c.session.setMuted(true);
    c.mics[0]?.onPcm(new Int16Array(400));
    expect(c.backend.sendMic).not.toHaveBeenCalled();
    c.say(500, 1);
    c.session.stop();
    expect(c.engine.hardStop).toHaveBeenCalledTimes(1);
    expect(c.log.at(-1)).toBe('off');
    await c.live();
    expect(c.session.getState().muted).toBe(false);
  });
});

describe('VoiceSession: whose turn it is', () => {
  it('with an end marker the turn goes back when the answer was heard', async () => {
    const c = call({ latencySec: 0.3 });
    await c.live();
    c.server.userText('Hi');
    c.say(200, 1);
    c.say(200, 2, { isLast: true });
    vi.advanceTimersByTime(690);
    expect(c.log.at(-1)).toBe('agent');
    vi.advanceTimersByTime(20);
    expect(c.log.slice(2)).toEqual(['user', 'user: Hi', 'thinking', 'agent', 'user']);
  });

  it('without a marker it goes back 300 ms after the last sound', async () => {
    const c = call();
    await c.live();
    c.say(200, 1);
    vi.advanceTimersByTime(490);
    expect(c.log.at(-1)).toBe('agent');
    vi.advanceTimersByTime(20);
    expect(c.log.at(-1)).toBe('user');
  });

  it('a long wait between two chunks does not flicker while sound is queued', async () => {
    const c = call();
    await c.live();
    c.say(1000, 1);
    vi.advanceTimersByTime(900); // no chunk for 900 ms, 100 ms of sound left
    c.say(300, 2);
    vi.advanceTimersByTime(600); // a hole of 200 ms in the sound
    c.say(100, 3);
    vi.advanceTimersByTime(50);
    expect(c.log.filter((entry) => entry === 'agent')).toHaveLength(1);
    expect(c.log.at(-1)).toBe('agent');
  });

  it.each([
    ['an empty last chunk', (c: ReturnType<typeof call>) => c.emptyLast()],
    ['agent_response_complete', (c: ReturnType<typeof call>) => c.server.replyDone()],
  ])('%s after the sound ends the answer at once', async (_name, send) => {
    const c = call();
    await c.live();
    c.say(100, 1);
    vi.advanceTimersByTime(150);
    expect(c.log.at(-1)).toBe('agent');
    send(c);
    expect(c.log.at(-1)).toBe('user');
    vi.advanceTimersByTime(1000);
    expect(c.log.at(-1)).toBe('user');
  });

  it('text of the visitor while the avatar speaks: thinking comes when the sound was heard', async () => {
    const c = call();
    await c.live();
    c.say(500, 1, { isLast: true });
    c.server.userText('And?');
    expect(c.log.slice(-2)).toEqual(['agent', 'user: And?']);
    vi.advanceTimersByTime(520);
    expect(c.log.at(-1)).toBe('thinking');
    c.say(100, 2, { isLast: true });
    vi.advanceTimersByTime(120);
    expect(c.log.slice(-3)).toEqual(['thinking', 'agent', 'user']);
  });

  it('text of the visitor after the last sound was heard, inside the 300 ms: thinking at once', async () => {
    const c = call();
    await c.live();
    c.say(100, 1);
    vi.advanceTimersByTime(150);
    c.server.userText('And?');
    expect(c.log.at(-1)).toBe('thinking');
    vi.advanceTimersByTime(ANSWER_GRACE_MS * 2);
    expect(c.log.at(-1)).toBe('thinking');
  });

  it.each([
    ['agent_response_complete', (c: ReturnType<typeof call>) => c.server.replyDone()],
    ['an empty last chunk', (c: ReturnType<typeof call>) => c.emptyLast()],
  ])('an answer that is only text ends with %s', async (_name, end) => {
    const c = call();
    await c.live();
    c.server.userText('Hi');
    end(c); // the late end of an older answer: no text of the new one has come yet
    expect(c.log.at(-1)).toBe('thinking');
    c.server.agentText('Hello', false);
    expect(c.log.at(-1)).toBe('agent: Hello');
    end(c);
    expect(c.log.at(-1)).toBe('user');
  });

  it('without letters the lips follow the loudness', async () => {
    const c = call();
    await c.live();
    c.server.audio({ pcm: sound(100), sampleRate: RATE, alignment: null, eventId: 1, isLast: true });
    expect(c.face.onAudioChunk.mock.calls[0]?.[0]).toMatchObject({ source: 'energy-fallback' });
  });
});

describe('VoiceSession: interruptions', () => {
  it('server: old audio is dropped by its id, an equal id plays', async () => {
    const c = call();
    await c.live();
    c.say(500, 1, { eventId: 4 });
    c.server.interrupted(5);
    expect(c.log.slice(-2)).toEqual(['user_interrupted', 'user']);
    c.say(100, 2, { eventId: 4 });
    c.say(100, 3, { eventId: 5 });
    expect(c.played).toEqual([1, 3]);
  });

  it.each([
    ['the last chunk', (c: ReturnType<typeof call>) => c.say(100, 8, { isLast: true })],
    ['a last chunk without sound', (c: ReturnType<typeof call>) => c.emptyLast()],
    ['text of the visitor', (c: ReturnType<typeof call>) => c.server.userText('Next')],
    ['agent_response_complete', (c: ReturnType<typeof call>) => c.server.replyDone()],
    ['an interruption by the server', (c: ReturnType<typeof call>) => c.server.interrupted(1)],
    ['2 s without a chunk', () => vi.advanceTimersByTime(2000)],
  ])('skip drops the rest of the answer until %s', async (_name, end) => {
    const c = call();
    await c.live();
    c.say(500, 1);
    c.session.skip();
    expect(c.log.slice(-2)).toEqual(['client_interrupted', 'user']);
    c.say(100, 7, { eventId: 2 }); // the ids of one answer may grow
    vi.advanceTimersByTime(1900);
    c.say(100, 7, { eventId: 3 });
    c.server.agentText('late text', false);
    vi.advanceTimersByTime(1900);
    c.say(100, 7, { eventId: 4 });
    end(c);
    c.say(100, 9, { eventId: 9 });
    expect(c.played).toEqual([1, 9]);
  });

  it('skip after the last chunk drops nothing of the next answer', async () => {
    const c = call();
    await c.live();
    c.say(500, 1, { isLast: true });
    c.session.skip();
    c.say(100, 9);
    expect(c.played).toEqual([1, 9]);
    c.session.stop();
    c.session.skip(); // nothing to skip
    expect(c.log.at(-1)).toBe('off');
  });

  it('a chunk without sound that is not the last one does not make a skip longer', async () => {
    const c = call();
    await c.live();
    c.say(500, 1);
    c.session.skip();
    vi.advanceTimersByTime(SKIP_QUIET_MS - 500);
    c.server.audio({ pcm: new Uint8Array(0), sampleRate: RATE, alignment: null, eventId: 1, isLast: false });
    vi.advanceTimersByTime(500);
    c.say(100, 9);
    expect(c.played).toEqual([1, 9]);
  });

  it('a late last chunk of the interrupted answer does not end a skip of the next answer', async () => {
    const c = call();
    await c.live();
    c.server.interrupted(12);
    c.say(500, 1, { eventId: 13 });
    c.session.skip();
    c.say(100, 2, { eventId: 11, isLast: true });
    c.say(100, 3, { eventId: 14 });
    expect(c.played).toEqual([1]);
  });

  it('the first valid id moves only upwards, and a chunk without an id plays', async () => {
    const c = call();
    await c.live();
    c.server.interrupted(12);
    c.server.interrupted(5);
    c.say(100, 1, { eventId: 11 });
    c.say(100, 2, { eventId: Infinity });
    expect(c.played).toEqual([2]);
  });

  it.each([
    ['Skip', (c: ReturnType<typeof call>) => c.session.skip()],
    ['an interruption by the server', (c: ReturnType<typeof call>) => c.server.interrupted(2)],
    ['a sample', (c: ReturnType<typeof call>) => void c.output.claim('studio').play(sound(50, 7), RATE, null)],
    ['Compare', (c: ReturnType<typeof call>) => void c.output.claim('compare').play(sound(50, 7), RATE, null)],
  ])('after %s the turn changes at once and the next answer is heard', async (_name, cancel) => {
    const c = call();
    await c.live();
    c.say(500, 1, { isLast: true });
    cancel(c);
    expect(c.log.at(-1)).toBe('user');
    c.say(100, 9, { eventId: 2, isLast: true });
    expect(c.played.at(-1)).toBe(9);
    expect(c.output.owner()).toBe('live');
    expect(c.log.at(-1)).toBe('agent');
    vi.advanceTimersByTime(120);
    expect(c.log.at(-1)).toBe('user');
  });

  it.each([
    ['the text first', ['text', 'interruption']],
    ['the interruption first', ['interruption', 'text']],
  ])('Skip, then transcript and interruption, %s: thinking, and the answer plays', async (_name, order) => {
    const c = call();
    await c.live();
    c.say(500, 1);
    c.session.skip();
    for (const what of order) {
      if (what === 'text') c.server.userText('Next');
      else c.server.interrupted(5);
    }
    expect(c.session.getState().turn).toBe('thinking');
    c.say(100, 9, { eventId: 5 });
    expect(c.played).toEqual([1, 9]);
  });

  it('the server interrupts while a sample plays: the sample goes on', async () => {
    const c = call();
    await c.live();
    const sample = c.output.claim('studio');
    sample.play(sound(500, 7), RATE, null);
    c.server.interrupted(3);
    expect(sample.active).toBe(true);
    expect(c.output.sounding).toBe(true);
  });

  it('the answers of a call share one claim', async () => {
    const c = call();
    await c.live();
    c.say(100, 1, { isLast: true });
    vi.advanceTimersByTime(500);
    c.say(100, 2, { isLast: true });
    expect(c.engine.unlock).toHaveBeenCalledTimes(1);
    expect(c.engine.hardStop).not.toHaveBeenCalled();
  });

  it('somebody else takes the output: the rest of the answer is dropped, the call stays', async () => {
    const c = call();
    await c.live();
    c.say(500, 1);
    const sample = c.output.claim('studio');
    expect(c.log.at(-1)).toBe('user');
    c.say(100, 2);
    expect(sample.active).toBe(true);
    c.server.userText('Hi');
    c.say(100, 3);
    expect(sample.active).toBe(false);
    expect(c.played).toEqual([1, 3]);
  });
});

describe('VoiceSession: lost connection and hang-up', () => {
  it('shows the reconnect, keeps the mute, and gives up after 35 s', async () => {
    const c = call();
    await c.live();
    c.session.setMuted(true);
    c.server.reconnecting();
    expect(c.log.at(-1)).toBe('reconnecting');
    vi.advanceTimersByTime(20_000);
    c.server.ready();
    expect(c.log.at(-1)).toBe('user muted');
    c.server.reconnecting();
    vi.advanceTimersByTime(34_999);
    expect(c.log.at(-1)).toBe('reconnecting');
    vi.advanceTimersByTime(1);
    expect(c.log.slice(-2)).toEqual(['off', 'error unreachable']);
  });

  it('a first connection that is tried again stays "connecting", and the 8 s go on', async () => {
    const c = call();
    void c.session.start();
    await flush();
    vi.advanceTimersByTime(5000);
    c.server.reconnecting();
    expect(c.log.at(-1)).toBe('connecting');
    vi.advanceTimersByTime(3000);
    expect(c.log.slice(-2)).toEqual(['off', 'error unreachable']);
  });

  it('after a reconnect the ids start again', async () => {
    const c = call();
    await c.live();
    c.server.interrupted(40);
    c.server.reconnecting();
    c.server.ready();
    c.say(100, 1, { eventId: 1 });
    expect(c.played).toEqual([1]);
  });

  it('what was queued before the loss is heard, and the turn goes back only then', async () => {
    const c = call();
    await c.live();
    c.say(3000, 1);
    c.server.reconnecting();
    vi.advanceTimersByTime(1000);
    c.server.ready();
    expect(c.session.getState()).toMatchObject({ phase: 'live', turn: 'agent' });
    vi.advanceTimersByTime(2020);
    expect(c.session.getState()).toMatchObject({ phase: 'live', turn: 'user' });
    expect(c.engine.hardStop).not.toHaveBeenCalled();
  });

  it('Skip, then the connection is lost: the first answer of the new conversation is heard', async () => {
    const c = call();
    await c.live();
    c.say(500, 1);
    c.session.skip();
    vi.advanceTimersByTime(200);
    c.server.reconnecting();
    vi.advanceTimersByTime(1000);
    c.server.ready();
    c.say(100, 9);
    expect(c.played).toEqual([1, 9]);
  });

  it('lost while the visitor waits for an answer: it is his turn, nobody answers any more', async () => {
    const c = call();
    await c.live();
    c.server.userText('Hi');
    c.server.reconnecting();
    expect(c.session.getState()).toEqual({ phase: 'reconnecting', turn: 'user', muted: false });
  });

  it('lost in the 300 ms after the last sound: the turn goes back at once', async () => {
    const c = call();
    await c.live();
    c.say(100, 1);
    vi.advanceTimersByTime(150);
    c.server.reconnecting();
    expect(c.session.getState()).toEqual({ phase: 'reconnecting', turn: 'user', muted: false });
  });

  it('lost while muted and speaking: the mute stays, the sound is heard, nothing is sent before the greeting', async () => {
    const c = call();
    await c.live();
    c.session.setMuted(true);
    c.say(1500, 1);
    c.server.reconnecting();
    expect(c.session.getState()).toEqual({ phase: 'reconnecting', turn: 'agent', muted: true });
    c.session.setMuted(false);
    c.speak();
    expect(c.backend.sendMic).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1520);
    expect(c.session.getState()).toEqual({ phase: 'reconnecting', turn: 'user', muted: false });
    expect(c.engine.hardStop).not.toHaveBeenCalled();
    c.server.ready();
    c.speak();
    expect(c.backend.sendMic).toHaveBeenCalledTimes(1);
  });

  it('the agent hangs up during its last sentence: the call is over at once, the sentence is heard to its end', async () => {
    const c = call();
    await c.live();
    c.say(1000, 1);
    c.server.ended('agent');
    expect(c.log.at(-1)).toBe('off');
    expect([c.mics[0]?.signal.aborted, c.signal.aborted]).toEqual([true, true]);
    vi.advanceTimersByTime(980);
    expect(c.output.sounding).toBe(true);
    vi.advanceTimersByTime(40);
    expect(c.output.sounding).toBe(false);
    expect(c.engine.hardStop).not.toHaveBeenCalled();
    expect(c.log.slice(-2)).toEqual(['agent', 'off']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a new call cuts the last sentence of the old one', async () => {
    const c = call();
    await c.live();
    c.say(1000, 1);
    c.server.ended('agent');
    void c.session.start();
    expect(c.log.slice(-3)).toEqual(['off', 'replaced', 'mic-prompt']);
    await flush();
    c.server.ready();
    vi.advanceTimersByTime(2000);
    expect(c.session.getState()).toEqual({ phase: 'live', turn: 'user', muted: false });
  });

  it('End cuts the answer and reports it once', async () => {
    const c = call();
    await c.live();
    c.say(1000, 1);
    c.session.stop();
    c.session.stop();
    expect(c.log.slice(-2)).toEqual(['stopped', 'off']);
  });

  it('a hang-up in silence ends the call at once', async () => {
    const c = call();
    await c.live();
    c.server.ended('agent');
    expect(c.log.at(-1)).toBe('off');
  });
});

describe('VoiceSession: tools', () => {
  const tool: ClientTool = {
    name: 'wave',
    run: (args) => {
      if (args === null) throw new Error('no arguments');
      return 'waved';
    },
  };

  it('answers a known tool, an unknown tool and a failing tool', async () => {
    const c = call({ tools: [tool] });
    await c.live();
    c.server.toolCall({ id: '1', name: 'wave', args: {}, expectsResult: true });
    c.server.toolCall({ id: '2', name: 'jump', args: {}, expectsResult: true });
    c.server.toolCall({ id: '3', name: 'wave', args: null, expectsResult: true });
    c.server.toolCall({ id: '4', name: 'wave', args: {}, expectsResult: false });
    await flush();
    const answers = [...c.backend.sendToolResult.mock.calls].sort(([a], [b]) => String(a).localeCompare(String(b)));
    expect(answers).toEqual([
      ['1', 'waved', false],
      ['2', 'Unknown tool: jump', true],
      ['3', 'no arguments', true],
    ]);
  });

  it.each([
    ['the connection is lost', (c: ReturnType<typeof call>) => c.server.reconnecting()],
    [
      'the agent has greeted again',
      (c: ReturnType<typeof call>) => {
        c.server.reconnecting();
        c.server.ready();
      },
    ],
    ['the call is over', (c: ReturnType<typeof call>) => c.session.stop()],
  ])('a tool that answers after %s: nothing is sent', async (_name, change) => {
    let answer = (_text: string): void => undefined;
    const c = call({ tools: [{ name: 'slow', run: () => new Promise<string>((done) => (answer = done)) }] });
    await c.live();
    c.server.toolCall({ id: '1', name: 'slow', args: {}, expectsResult: true });
    change(c);
    answer('done');
    await flush();
    expect(c.backend.sendToolResult).not.toHaveBeenCalled();
  });
});

describe('VoiceSession: a packet without sound that is not the last one', () => {
  it('opens no answer: after Skip the next real answer is heard', async () => {
    const c = call();
    await c.live();
    c.say(500, 1, { isLast: true });
    c.empty();
    c.session.skip();
    c.say(100, 9, { eventId: 2 });
    expect(c.played).toEqual([1, 9]);
  });

  it('does not make the wait for more longer', async () => {
    const c = call();
    await c.live();
    c.say(100, 1);
    vi.advanceTimersByTime(300);
    c.empty();
    vi.advanceTimersByTime(130);
    expect(c.session.getState().turn).toBe('user');
  });
});

describe('VoiceSession: a listener of the sound ends the call', () => {
  it.each([
    ['the visitor', (c: ReturnType<typeof call>) => c.session.stop()],
    ['the agent', (c: ReturnType<typeof call>) => c.server.ended('agent')],
  ])("by %s: the state stays off, and it is nobody else's turn", async (_name, end) => {
    const c = call();
    await c.live();
    c.events.on('audio:chunk', () => end(c));
    c.say(100, 1);
    expect(c.session.getState()).toEqual({ phase: 'off', turn: 'user', muted: false });
    expect(c.log.at(-1)).toBe('off');
  });
});

describe('VoiceSession: an answer that does not come', () => {
  const asked = async (tools: ClientTool[] = []) => {
    const c = call({ tools });
    await c.live();
    c.server.userText('Hi');
    return c;
  };
  const isSlow = (c: ReturnType<typeof call>): boolean => c.session.getState().slow === true;

  it('after 12 s it says so, the call stays open, and the first sound takes it away', async () => {
    const c = await asked();
    vi.advanceTimersByTime(ANSWER_WAIT_MS - 1);
    expect(isSlow(c)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(c.session.getState()).toEqual({ phase: 'live', turn: 'thinking', muted: false, slow: true });
    vi.advanceTimersByTime(600_000);
    c.speak();
    expect(c.backend.sendMic).toHaveBeenCalledTimes(1);
    c.say(100, 1);
    expect(c.session.getState()).toEqual({ phase: 'live', turn: 'agent', muted: false });
  });

  it.each([
    ['the text of the answer', (c: ReturnType<typeof call>) => c.server.agentText('Well', false)],
    ['a new question', (c: ReturnType<typeof call>) => c.server.userText('Hello?')],
    ['a finished tool', (c: ReturnType<typeof call>) => c.server.toolCall({ id: '1', name: 'x', args: {}, expectsResult: true })],
  ])('%s takes it away and starts the 12 s again', async (_name, sign) => {
    const c = await asked([{ name: 'x', run: () => 'ok' }]);
    vi.advanceTimersByTime(ANSWER_WAIT_MS);
    sign(c);
    await flush();
    expect(isSlow(c)).toBe(false);
    expect(c.session.getState().turn).toBe('thinking');
    vi.advanceTimersByTime(ANSWER_WAIT_MS - 1);
    expect(isSlow(c)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(isSlow(c)).toBe(true);
  });

  it('a correction and an empty packet are no sign of the answer', async () => {
    const c = await asked();
    vi.advanceTimersByTime(ANSWER_WAIT_MS);
    c.server.agentText('Old', true);
    c.empty();
    expect(isSlow(c)).toBe(true);
  });

  it('does not count while a tool runs', async () => {
    const done: Array<() => void> = [];
    const c = await asked([{ name: 'slow', run: () => new Promise<string>((ready) => done.push(() => ready('ok'))) }]);
    c.server.toolCall({ id: '1', name: 'slow', args: {}, expectsResult: true });
    c.server.toolCall({ id: '2', name: 'slow', args: {}, expectsResult: true });
    vi.advanceTimersByTime(60_000);
    done[0]?.();
    await flush();
    vi.advanceTimersByTime(60_000);
    expect(isSlow(c)).toBe(false);
    done[1]?.();
    await flush();
    vi.advanceTimersByTime(ANSWER_WAIT_MS);
    expect(isSlow(c)).toBe(true);
  });

  it('a tool of a lost conversation holds nothing back in the next one', async () => {
    const done: Array<() => void> = [];
    const c = await asked([{ name: 'slow', run: () => new Promise<string>((ready) => done.push(() => ready('ok'))) }]);
    c.server.toolCall({ id: '1', name: 'slow', args: {}, expectsResult: true });
    c.server.reconnecting();
    c.server.ready();
    c.server.userText('Again');
    vi.advanceTimersByTime(ANSWER_WAIT_MS / 2);
    done[0]?.();
    await flush();
    vi.advanceTimersByTime(ANSWER_WAIT_MS / 2);
    expect(isSlow(c)).toBe(true);
  });

  it.each([
    ['a lost connection', (c: ReturnType<typeof call>) => c.server.reconnecting(), 'reconnecting'],
    ['the end of the call', (c: ReturnType<typeof call>) => c.session.stop(), 'off'],
  ] as const)('%s takes it away', async (_name, change, phase) => {
    const c = await asked();
    vi.advanceTimersByTime(ANSWER_WAIT_MS);
    change(c);
    expect(c.session.getState()).toEqual({ phase, turn: 'user', muted: false });
    if (phase === 'off') expect(vi.getTimerCount()).toBe(0);
  });
});

describe('VoiceSession: the browser stops the sound', () => {
  const isPaused = (c: ReturnType<typeof call>): boolean => c.session.getState().paused === true;
  /** The browser refuses to go on, for example because of a telephone call. */
  const suspended = async () => {
    const page = pageStub();
    const c = call();
    await c.live();
    c.engine.unlock.mockClear();
    return { c, page };
  };

  it('tries at once to go on, says so after a moment, and tries again with every click and key', async () => {
    const { c, page } = await suspended();
    c.setRunning(false);
    expect(c.engine.unlock).toHaveBeenCalledTimes(1);
    expect(isPaused(c)).toBe(false);
    vi.advanceTimersByTime(PAUSE_NOTICE_MS);
    expect(c.session.getState()).toEqual({ phase: 'live', turn: 'user', muted: false, paused: true });
    page.dispatchEvent(new Event('pointerdown'));
    page.dispatchEvent(new Event('keydown'));
    expect(c.engine.unlock).toHaveBeenCalledTimes(3);
    c.setRunning(true);
    expect(isPaused(c)).toBe(false);
    page.dispatchEvent(new Event('pointerdown'));
    expect(c.engine.unlock).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(SOUND_LOST_MS * 2);
    expect(c.session.getState().phase).toBe('live');
  });

  it('a stop that is over at once is not worth a word', async () => {
    const { c } = await suspended();
    const seen = c.log.length;
    c.setRunning(false);
    vi.advanceTimersByTime(PAUSE_NOTICE_MS - 1);
    c.setRunning(true);
    vi.advanceTimersByTime(SOUND_LOST_MS * 2);
    expect(c.log).toHaveLength(seen);
  });

  // R02
  it('is seen right after Skip too, when nobody owns the sound', async () => {
    const { c } = await suspended();
    c.say(500, 1);
    c.session.skip();
    expect(c.output.owner()).toBeNull();
    c.setRunning(false);
    vi.advanceTimersByTime(PAUSE_NOTICE_MS);
    expect(isPaused(c)).toBe(true);
    vi.advanceTimersByTime(SOUND_LOST_MS);
    expect(c.log.slice(-2)).toEqual(['off', 'error sound-lost']);
  });

  it('after 20 s the call ends with a reason of its own, and nothing is left running', async () => {
    const { c } = await suspended();
    c.say(5000, 1);
    c.setRunning(false);
    vi.advanceTimersByTime(SOUND_LOST_MS - 1);
    expect(c.session.getState().phase).toBe('live');
    vi.advanceTimersByTime(1);
    expect(c.log.slice(-3)).toEqual(['stopped', 'off', 'error sound-lost']);
    expect(c.session.getState()).toEqual({ phase: 'off', turn: 'user', muted: false });
    expect([c.mics[0]?.signal.aborted, c.signal.aborted]).toEqual([true, true]);
    expect(vi.getTimerCount()).toBe(0);
    expect(c.stateListeners.size).toBe(0);
  });

  it('in a hidden page the 20 s begin when the page is seen again', async () => {
    const { c, page } = await suspended();
    const show = (hidden: boolean): void => {
      page.hidden = hidden;
      page.dispatchEvent(new Event('visibilitychange'));
    };
    c.setRunning(false);
    vi.advanceTimersByTime(SOUND_LOST_MS - 1);
    show(true);
    vi.advanceTimersByTime(600_000);
    expect(c.session.getState().phase).toBe('live');
    show(false);
    vi.advanceTimersByTime(SOUND_LOST_MS - 1);
    expect(c.session.getState().phase).toBe('live');
    vi.advanceTimersByTime(1);
    expect(c.log.at(-1)).toBe('error sound-lost');
  });

  // R12
  it('stays said through a change of the phase, of the turn and of the mute', async () => {
    const { c } = await suspended();
    c.setRunning(false);
    vi.advanceTimersByTime(PAUSE_NOTICE_MS);
    c.server.reconnecting();
    expect(c.session.getState()).toMatchObject({ phase: 'reconnecting', paused: true });
    c.server.ready();
    c.session.setMuted(true);
    c.server.userText('Hi');
    vi.advanceTimersByTime(ANSWER_WAIT_MS);
    expect(c.session.getState()).toEqual({ phase: 'live', turn: 'thinking', muted: true, paused: true, slow: true });
    c.setRunning(true);
    expect(c.session.getState()).toEqual({ phase: 'live', turn: 'thinking', muted: true, slow: true });
  });

  it('a call that begins without a click does not wait for ever for its sound', async () => {
    pageStub();
    const c = call();
    c.engine.unlock.mockImplementation(() => new Promise<undefined>(() => undefined));
    c.setRunning(false);
    void c.session.start();
    vi.advanceTimersByTime(PAUSE_NOTICE_MS);
    expect(c.session.getState()).toMatchObject({ phase: 'mic-prompt', paused: true });
    vi.advanceTimersByTime(SOUND_LOST_MS);
    expect(c.log.slice(-2)).toEqual(['off', 'error sound-lost']);
    expect(c.mics).toHaveLength(0);
  });

  // R09
  it('sound that runs again just before a timer rings, but has not said so yet, counts as running', async () => {
    const { c } = await suspended();
    c.setRunning(false);
    c.engine.isRunning = true;
    vi.advanceTimersByTime(PAUSE_NOTICE_MS);
    expect(isPaused(c)).toBe(false);
    vi.advanceTimersByTime(SOUND_LOST_MS);
    expect(c.session.getState().phase).toBe('live');

    c.setRunning(false);
    vi.advanceTimersByTime(SOUND_LOST_MS - 1);
    expect(isPaused(c)).toBe(true);
    c.engine.isRunning = true;
    vi.advanceTimersByTime(1);
    expect(c.session.getState()).toEqual({ phase: 'live', turn: 'user', muted: false });
    c.setRunning(true); // the event comes at last
    expect(c.session.getState().phase).toBe('live');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('while the browser asks for the microphone nothing is counted; afterwards the sound is looked at again', async () => {
    pageStub();
    const c = call({ holdMic: true });
    void c.session.start();
    await flush();
    c.setRunning(false);
    vi.advanceTimersByTime(120_000);
    expect(c.session.getState()).toEqual({ phase: 'mic-prompt', turn: 'user', muted: false });
    c.mics[0]?.open();
    await flush();
    c.server.ready();
    vi.advanceTimersByTime(PAUSE_NOTICE_MS);
    expect(c.session.getState()).toMatchObject({ phase: 'live', paused: true });
  });
});

describe('VoiceSession: a late sign of an answer that was cut', () => {
  /** An answer without its text is interrupted, and the visitor asks something else. */
  const asked = async () => {
    const c = call();
    await c.live();
    c.say(500, 1);
    c.server.interrupted(2);
    c.server.userText('And you?');
    return c;
  };

  // R03
  it('its text and its end are no sign of the answer that is due', async () => {
    const c = await asked();
    vi.advanceTimersByTime(ANSWER_WAIT_MS - 1000);
    c.server.agentText('The cut one.', false);
    c.server.replyDone();
    expect(c.session.getState()).toMatchObject({ turn: 'thinking' });
    vi.advanceTimersByTime(1000);
    expect(c.session.getState()).toMatchObject({ turn: 'thinking', slow: true });
  });

  it('the text after it belongs to the answer that is due: with its end the wait is over', async () => {
    const c = await asked();
    c.server.agentText('The cut one.', false);
    c.server.agentText('Only text.', false);
    c.server.replyDone();
    expect(c.session.getState().turn).toBe('user');
  });

  // R06, R07
  it('says when nobody will hear the answer in preparation', async () => {
    const c = call();
    await c.live();
    c.server.interrupted(1); // before any sound
    expect(c.unheard).toHaveLength(1);
    c.server.agentText('Only text.', false);
    c.server.replyDone();
    expect(c.unheard).toHaveLength(2);
    c.server.agentText('With sound.', false);
    c.say(100, 1, { isLast: true });
    c.server.replyDone(); // the second end of the same answer
    expect(c.unheard).toHaveLength(2);
  });
});

describe('VoiceSession: conversations', () => {
  const brief = (reports: ConversationReport[]): string[] =>
    reports.map((r) => (r.state === 'started' ? `+${r.conversationId}` : `-${r.conversationId} ${r.reason} ${r.durationSec}`));

  it('one greeting is one conversation: a lost connection ends it, the next greeting begins another', async () => {
    const c = call();
    void c.session.start();
    await flush();
    vi.advanceTimersByTime(3000); // waiting for the greeting does not count
    c.server.ready('a');
    vi.advanceTimersByTime(4000);
    c.server.reconnecting();
    vi.advanceTimersByTime(5000);
    c.server.reconnecting(); // the next attempt
    c.server.ready('b');
    vi.advanceTimersByTime(1240);
    c.session.stop('host');
    c.session.stop();
    expect(brief(c.reports)).toEqual(['+a', '-a connection-lost 4', '+b', '-b host 1.2']);
  });

  it('a conversation without an id is reported too', async () => {
    const c = call();
    await c.live();
    c.session.stop();
    expect(c.reports).toEqual([
      { state: 'started', conversationId: null },
      { state: 'ended', conversationId: null, reason: 'visitor', durationSec: 0 },
    ]);
  });

  it('a second greeting on the same connection leaves no conversation open', async () => {
    const c = call();
    await c.live();
    c.server.ready('b');
    c.server.ended('agent');
    expect(c.reports.map(({ state }) => state)).toEqual(['started', 'ended', 'started', 'ended']);
  });

  it('a call without a greeting is no conversation, and a lost one that never comes back ends only once', async () => {
    const c = call();
    void c.session.start();
    await flush();
    c.server.ended('rejected');
    expect(c.reports).toEqual([]);
    await c.live();
    c.server.reconnecting();
    c.server.ended('unreachable');
    expect(brief(c.reports)).toEqual(['+null', '-null connection-lost 0']);
    expect(c.log.at(-1)).toBe('error unreachable');
  });

  it('an error ends it with its code', async () => {
    const c = call();
    await c.live();
    c.session.fail('mic-missing');
    expect(brief(c.reports)).toEqual(['+null', '-null mic-missing 0']);
  });

  it('the time limit of the service: the last sentence is heard, the state says why, the next call forgets it', async () => {
    const c = call();
    await c.live();
    c.say(500, 1);
    c.server.ended('time-limit');
    expect([c.session.getState().phase, c.session.getState().timeUp, c.output.sounding]).toEqual(['off', true, true]);
    expect(brief(c.reports).at(-1)).toBe('-null agent 0');
    void c.session.start();
    expect(c.session.getState().timeUp).toBeUndefined();
  });
});
