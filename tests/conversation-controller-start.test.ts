import { describe, expect, it, vi } from 'vitest';
import { AppEvents } from '../src/app/app-types';
import { TypedEventBus } from '../src/app/events';
import { ConversationController } from '../src/features/conversation-controller';
import { EmbedBridgeCallbacks } from '../src/prod/embed-bridge';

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
      audioEngine: {} as never,
      embedBridge: bridge as never,
      events: events as never,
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
    getIsRunning: () => running,
    start: vi.fn(async () => log.push(['start', undefined])),
    stop: vi.fn(async () => undefined),
    triggerInterruption: vi.fn(note('triggerInterruption')),
  };
  let host: EmbedBridgeCallbacks = {};
  const controller = new ConversationController({
    speechBackend: backend as never,
    audioEngine: { hardStop: vi.fn(note('hardStop')) } as never,
    embedBridge: {
      setCallbacks: (callbacks: EmbedBridgeCallbacks) => (host = callbacks),
      notifyStateChange: note('host'),
    } as never,
    events,
  });
  return { controller, backend, log, host };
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

describe('interrupt', () => {
  it('with a session: the backend stops the sound and drops the rest of the answer', () => {
    const { controller, log } = setup(true);
    controller.interrupt();
    expect(log).toEqual([['triggerInterruption', 'client_interrupted']]);
  });

  it('without a session (demo phrase, embedding page): the sound stops and the state is idle', () => {
    const { log, host } = setup(false);
    host.onInterrupt?.();
    expect(log).toEqual([
      ['hardStop', undefined],
      ['speech:interruption', 'client_interrupted'],
      ['voice:state', 'idle'],
      ['host', 'idle'],
    ]);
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
