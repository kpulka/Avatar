import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectionState, RawWssClient } from '../src/audio/raw-wss-client';
import { defined } from './helpers/defined';

class FakeSocket {
  static instances: FakeSocket[] = [];
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  static OPEN = 1;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  send() {}
  open() {
    this.onopen?.();
  }
  metadata() {
    this.onmessage?.({
      data: JSON.stringify({ type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: {} }),
    } as MessageEvent);
  }
  constructor(_url: string) {
    FakeSocket.instances.push(this);
  }
  close() {}
  fail(code: number, reason = '') {
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.instances = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('reconnect failures', () => {
  it('reports a socket error once after five reconnect attempts', () => {
    const onError = vi.fn();
    const client = new RawWssClient('agent', { onError });
    client.connect();
    for (let i = 0; i < 6; i++) {
      defined(FakeSocket.instances[i]).onerror?.({} as Event);
      defined(FakeSocket.instances[i]).fail(1006);
      vi.advanceTimersByTime(16000);
    }
    expect(FakeSocket.instances).toHaveLength(6);
    expect(onError).toHaveBeenCalledTimes(1);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access -- test double / mock typing: the value comes from an untyped mock or JSON fixture
    expect(defined(onError.mock.calls[0])[0].message).toContain('5 attempts');
    expect(client.getState()).toBe('disconnected');
  });

  it('exhausts retries when sockets open but close before metadata', () => {
    const onError = vi.fn();
    const client = new RawWssClient('agent', { onError });
    client.connect();
    for (let i = 0; i < 6; i++) {
      defined(FakeSocket.instances[i]).open();
      defined(FakeSocket.instances[i]).fail(1006);
      vi.advanceTimersByTime(16000);
    }
    expect(FakeSocket.instances).toHaveLength(6);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(client.getState()).toBe('disconnected');
  });

  it('restores the retry budget only after a connection that stayed up for 10 s', () => {
    for (const [liveMs, sockets, errors] of [
      [9_999, 6, 1],
      [10_000, 7, 0],
    ] as const) {
      FakeSocket.instances = [];
      const onError = vi.fn();
      const client = new RawWssClient('agent', { onError });
      client.connect();
      for (let i = 0; i < 5; i++) {
        defined(FakeSocket.instances[i]).fail(1006);
        vi.advanceTimersByTime(16000);
      }
      const last = defined(FakeSocket.instances[5]);
      last.open();
      last.metadata();
      vi.advanceTimersByTime(liveMs);
      last.fail(1006);
      vi.advanceTimersByTime(1000); // the first delay again
      expect(FakeSocket.instances, `live for ${liveMs} ms`).toHaveLength(sockets);
      expect(onError, `live for ${liveMs} ms`).toHaveBeenCalledTimes(errors);
      client.disconnect();
    }
  });

  it('a server that greets and drops every time costs six conversations, not an endless row', () => {
    const onError = vi.fn();
    const client = new RawWssClient('agent', { onError });
    client.connect();
    for (let i = 0; i < 12; i++) {
      const socket = FakeSocket.instances[i];
      if (!socket) break;
      socket.open();
      socket.metadata();
      socket.fail(1006);
      vi.advanceTimersByTime(16000);
    }
    expect(FakeSocket.instances).toHaveLength(6);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(client.getState()).toBe('disconnected');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails immediately on an agent rejection', () => {
    const onError = vi.fn();
    new RawWssClient('agent', { onError }).connect();
    defined(FakeSocket.instances[0]).fail(4001, 'invalid agent');
    expect(onError).toHaveBeenCalledTimes(1);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access -- test double / mock typing: the value comes from an untyped mock or JSON fixture
    expect(defined(onError.mock.calls[0])[0].message).toContain('invalid agent');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the agent ends the call (close code 1000)', () => {
  function call() {
    const spies = { onError: vi.fn(), onEnded: vi.fn(), onStateChange: vi.fn<(state: ConnectionState) => void>() };
    const client = new RawWssClient('agent', spies);
    const socket = (n: number): FakeSocket => defined(FakeSocket.instances[n], `socket ${n}`);
    const states = (): string[] => spies.onStateChange.mock.calls.map(([state]) => state);
    return { client, socket, states, ...spies };
  }

  it('after the metadata: the call is over, nothing calls the agent again', () => {
    const { client, socket, states, onEnded, onError } = call();
    client.connect();
    socket(0).open();
    socket(0).metadata();
    socket(0).fail(1000, 'agent ended the call');

    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(states()).toEqual(['connecting', 'connected', 'disconnected']);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('before the metadata: no conversation has begun, so it is a lost connection', () => {
    const { client, socket, onEnded } = call();
    client.connect();
    socket(0).open();
    socket(0).fail(1000);
    expect(client.getState()).toBe('reconnecting');
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it('the metadata of the connection before does not count', () => {
    const { client, socket, onEnded } = call();
    client.connect();
    socket(0).open();
    socket(0).metadata();
    socket(0).fail(1006);
    vi.advanceTimersByTime(1000);
    socket(1).open();
    socket(1).fail(1000);
    expect(client.getState()).toBe('reconnecting');
    expect(onEnded).not.toHaveBeenCalled();
  });

  it('the next call on the same client starts from the beginning', () => {
    const { client, socket, states, onEnded, onError, onStateChange } = call();
    client.connect();
    socket(0).open();
    socket(0).metadata();
    socket(0).fail(1006); // a short reconnect uses up one attempt
    vi.advanceTimersByTime(1000);
    socket(1).open();
    socket(1).metadata();
    socket(1).fail(1000);
    expect(onEnded).toHaveBeenCalledTimes(1);

    onStateChange.mockClear();
    client.connect();
    expect(states()).toEqual(['connecting']);
    for (const delay of [1000, 2000, 4000, 8000, 16000]) {
      defined(FakeSocket.instances.at(-1)).fail(1006);
      expect(onError).not.toHaveBeenCalled();
      vi.advanceTimersByTime(delay);
    }
    expect(FakeSocket.instances).toHaveLength(8); // 2 of the first call, 1 and 5 attempts of the second
    defined(FakeSocket.instances.at(-1)).fail(1006);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(FakeSocket.instances).toHaveLength(8);
  });
});

describe('no connection stays open unseen', () => {
  it('connect() closes a socket that is still there', () => {
    const close = vi.spyOn(FakeSocket.prototype, 'close');
    const states: ConnectionState[] = [];
    const client = new RawWssClient('agent', { onStateChange: (state) => states.push(state) });
    client.connect();
    client.connect();
    expect(close.mock.contexts).toEqual([FakeSocket.instances[0]]);
    defined(FakeSocket.instances[0]).fail(1006); // the late end of the old one means nothing
    client.disconnect();
    expect(close.mock.contexts).toEqual(FakeSocket.instances);
    expect(vi.getTimerCount()).toBe(0);
    expect(states.at(-1)).toBe('disconnected');
    close.mockRestore();
  });

  it('a disconnect() from inside the report "reconnecting" stops the retry', () => {
    const client: RawWssClient = new RawWssClient('agent', {
      onStateChange: (state) => {
        if (state === 'reconnecting') client.disconnect();
      },
    });
    client.connect();
    defined(FakeSocket.instances[0]).fail(1006);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(client.getState()).toBe('disconnected');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an exception in a handler is reported as such, and the call goes on', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = new Error('handler broke');
    const onUserTranscript = vi.fn();
    const client = new RawWssClient('agent', {
      onAudioChunk: () => {
        throw broken;
      },
      onUserTranscript,
    });
    client.connect();
    const socket = defined(FakeSocket.instances[0]);
    socket.onmessage?.({ data: JSON.stringify({ type: 'audio', audio_event: {} }) } as MessageEvent);
    socket.onmessage?.({
      data: JSON.stringify({ type: 'user_transcript', user_transcription_event: { user_transcript: 'hi' } }),
    } as MessageEvent);
    expect(error.mock.calls).toEqual([['[RawWssClient] A message handler failed:', broken]]);
    expect(warn).not.toHaveBeenCalled();
    expect(onUserTranscript).toHaveBeenCalledWith('hi');
    socket.onmessage?.({ data: 'not json' } as MessageEvent);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
    warn.mockRestore();
  });
});
