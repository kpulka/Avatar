import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppEvents } from '../src/app/app-types';
import { TypedEventBus } from '../src/app/events';
import { ConversationController } from '../src/features/conversation-controller';
import { EmbedBridgeCallbacks } from '../src/prod/embed-bridge';
import { letters, RATE, sound, speechFixture } from './helpers/speech-fixture';

describe('conversation startup', () => {
  it('shares a pending failure and emits one error toast', async () => {
    let rejectStart!: (error: Error) => void;
    const backend = {
      getIsRunning: () => false,
      start: vi.fn(
        () =>
          new Promise<void>((_, reject) => {
            rejectStart = reject;
          })
      ),
      stop: vi.fn(),
    };
    const events = { emit: vi.fn() };
    const bridge = { setCallbacks: vi.fn() };
    const controller = new ConversationController({
      speechBackend: backend as never,
      output: {} as never,
      embedBridge: bridge as never,
      events: events as never,
      say: vi.fn(),
    });
    const first = controller.start();
    const second = controller.start();
    expect(first).toBe(second);
    rejectStart(new Error('failed'));
    await expect(first).rejects.toThrow('failed');
    expect(backend.start).toHaveBeenCalledTimes(1);
    expect(events.emit.mock.calls.filter(([name]) => name === 'toast')).toHaveLength(1);
  });
});

/** Controller with a backend that only records; `running` says whether a session exists. */
function setup(running: boolean) {
  const log: Array<[string, unknown]> = [];
  const note =
    (name: string) =>
    (value?: unknown): void =>
      void log.push([name, value]);
  const events = new TypedEventBus<AppEvents>();
  for (const name of ['voice:state', 'voice:muted', 'speech:interruption'] as const) events.on(name, note(name));
  const backend = {
    onStateChange: (_state: string): void => undefined,
    onAudioChunk: (_pcm: Uint8Array, _alignment: unknown, _sampleRate: number): number => 0,
    onInterruption: (_reason: string): void => undefined,
    getIsRunning: () => running,
    start: vi.fn(async () => log.push(['start', undefined])),
    stop: vi.fn(async () => undefined),
    triggerInterruption: vi.fn(note('triggerInterruption')),
  };
  let host: EmbedBridgeCallbacks = {};
  const say = vi.fn();
  const speech = speechFixture({ events, onSounding: (owner, sounding) => controller.onSounding(owner, sounding) });
  const controller: ConversationController = new ConversationController({
    speechBackend: backend as never,
    output: speech.output,
    embedBridge: {
      setCallbacks: (callbacks: EmbedBridgeCallbacks) => (host = callbacks),
      notifyStateChange: note('host'),
    } as never,
    events,
    say,
  });
  const chunk = (mark: number): number => backend.onAudioChunk(sound(200, mark), letters(), RATE);
  return { ...speech, controller, backend, log, host, say, chunk };
}

describe('a call starts with the microphone on', () => {
  it('voice:muted is false on every start, before the backend starts', async () => {
    const { controller, log } = setup(false);
    await controller.start();
    await controller.start();
    expect(log).toEqual([
      ['voice:muted', false],
      ['start', undefined],
      ['voice:muted', false],
      ['start', undefined],
    ]);
  });

  it('a start that joins a running or a pending one leaves the mute alone', async () => {
    const running = setup(true);
    await running.controller.start();
    expect(running.log).toEqual([]);

    const pending = setup(false);
    await Promise.all([pending.controller.start(), pending.controller.start()]);
    expect(pending.log.filter(([name]) => name === 'voice:muted')).toHaveLength(1);
  });
});

describe('sound of a conversation', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('interrupt with a session: one report of the cut, then the backend drops the rest of the answer', () => {
    const { controller, output, log, chunk } = setup(true);
    chunk(1);
    controller.interrupt();
    expect(output.sounding).toBe(false);
    expect(log).toEqual([
      ['speech:interruption', 'client_interrupted'],
      ['triggerInterruption', undefined],
    ]);
  });

  it('interrupt without a session (sample phrase, embedding page): the sound stops and the state is idle', () => {
    const { output, log, host } = setup(false);
    output.claim('studio').play(sound(200), RATE, null);
    log.length = 0;
    host.onInterrupt?.();
    expect(output.sounding).toBe(false);
    expect(log).toEqual([
      ['speech:interruption', 'client_interrupted'],
      ['voice:state', 'idle'],
      ['host', 'idle'],
    ]);
  });

  it('interrupt when nothing sounds: nothing was cut, so nothing is reported', () => {
    const { log, host, engine } = setup(false);
    host.onInterrupt?.();
    expect(log).toEqual([]);
    expect(engine.hardStop).not.toHaveBeenCalled();
  });

  it('the chunks of an answer play under one claim and return their start; the claim stays open for the next answer', () => {
    const { output, engine, face, played, chunk } = setup(true);
    expect([chunk(1), chunk(2)]).toEqual([0, 0.2]);
    expect(output.owner()).toBe('live');
    vi.advanceTimersByTime(1000);
    expect(output.sounding).toBe(false);
    chunk(3);
    expect(played).toEqual([1, 2, 3]);
    expect(face.onAudioChunk).toHaveBeenCalledTimes(3);
    expect(engine.unlock).toHaveBeenCalledTimes(1);
    expect(engine.hardStop).not.toHaveBeenCalled();
  });

  it('an answer replaces a sample phrase', () => {
    const { output, chunk, played } = setup(true);
    output.claim('studio').play(sound(500, 7), RATE, null);
    chunk(1);
    expect(output.owner()).toBe('live');
    expect(played).toEqual([7, 1]);
  });

  it('an interruption by the server cuts the answer, but not the sample phrase of somebody else', () => {
    const { backend, output, log, chunk } = setup(true);
    chunk(1);
    backend.onInterruption('user_interrupted');
    expect(log).toEqual([['speech:interruption', 'user_interrupted']]);
    output.claim('studio').play(sound(500), RATE, null);
    backend.onInterruption('user_interrupted');
    expect(output.sounding).toBe(true);
  });

  it('stop() cuts the answer', async () => {
    const { controller, output, log, chunk } = setup(true);
    chunk(1);
    await controller.stop();
    expect(output.owner()).toBeNull();
    expect(log).toEqual([['speech:interruption', 'stopped']]);
  });

  it.each(['demo', 'studio'] as const)('%s without a call: the state is "speaking" until the end was heard', (owner) => {
    const { output, log } = setup(false);
    output.claim(owner).play(sound(200), RATE, { alignment: letters() });
    expect(log).toEqual([
      ['voice:state', 'speaking'],
      ['host', 'speaking'],
    ]);
    vi.advanceTimersByTime(300);
    expect(log.slice(2)).toEqual([
      ['voice:state', 'idle'],
      ['host', 'idle'],
    ]);
  });

  it('a sample phrase during a call, a comparison and an answer do not touch the state', () => {
    const call = setup(true);
    call.output.claim('studio').play(sound(200), RATE, null);
    call.chunk(1);
    vi.advanceTimersByTime(300);
    expect(call.log.filter(([name]) => name === 'voice:state')).toEqual([]);

    const compare = setup(false);
    compare.output.claim('compare').play(sound(200), RATE, null);
    vi.advanceTimersByTime(300);
    expect(compare.log).toEqual([]);
  });

  it('a phrase of the embedding page is spoken without the agent', () => {
    const { host, say } = setup(false);
    host.onSay?.('Hello');
    expect(say).toHaveBeenCalledWith('Hello');
  });

  it('a state of the backend reaches the bus and the embedding page', () => {
    const { backend, log } = setup(true);
    backend.onStateChange('listening');
    expect(log).toEqual([
      ['voice:state', 'listening'],
      ['host', 'listening'],
    ]);
  });
});
