import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RawWssClient } from '../src/audio/raw-wss-client';
import { AudioEventPayload } from '../src/types/audio';
import { defined } from './helpers/defined';

// Mock WebSocket
class MockWebSocket {
  public static readonly CONNECTING = 0;
  public static readonly OPEN = 1;
  public static readonly CLOSING = 2;
  public static readonly CLOSED = 3;

  public static instances: MockWebSocket[] = [];
  public url: string;
  public readyState = MockWebSocket.CONNECTING;
  public sentData: string[] = [];

  public onopen: (() => void) | null = null;
  public onmessage: ((e: { data: string }) => void) | null = null;
  public onclose: ((e: { code: number; reason: string }) => void) | null = null;
  public onerror: ((e: unknown) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  public open(): void {
    this.readyState = 1; // OPEN
    if (this.onopen) this.onopen();
  }

  public receiveMessage(data: unknown): void {
    if (this.onmessage) {
      this.onmessage({ data: JSON.stringify(data) });
    }
  }

  public send(data: string): void {
    this.sentData.push(data);
  }

  public close(code = 1000, reason = ''): void {
    this.readyState = 3; // CLOSED
    if (this.onclose) this.onclose({ code, reason });
  }
}

// Global mock
vi.stubGlobal('WebSocket', MockWebSocket);

describe('RawWssClient', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.clearAllTimers();
  });

  it('connects to ElevenAgents endpoint and sends client initiation handshake', () => {
    const client = new RawWssClient('test-agent-123');
    client.connect();

    expect(MockWebSocket.instances).toHaveLength(1);
    const mockWs = defined(MockWebSocket.instances[0]);
    expect(mockWs.url).toContain('agent_id=test-agent-123');

    // The socket opens
    mockWs.open();

    // The whole object: a field that the protocol does not know must not slip in.
    expect(mockWs.sentData).toHaveLength(1);
    expect(JSON.parse(defined(mockWs.sentData[0]))).toEqual({ type: 'conversation_initiation_client_data' });
    expect(client.getState()).toBe('connected');
  });

  it('handles server audio event and passes payload to callback', () => {
    const onAudioChunk = vi.fn();
    const client = new RawWssClient('test-agent-123', { onAudioChunk });
    client.connect();
    const mockWs = defined(MockWebSocket.instances[0]);
    mockWs.open();

    const sampleAudioPayload: AudioEventPayload = {
      audio_base_64: 'UklGR...',
      alignment: {
        chars: ['H', 'e', 'l', 'l', 'o'],
        char_start_times_ms: [0, 50, 90, 130, 170],
        char_durations_ms: [50, 40, 40, 40, 70],
      },
    };

    mockWs.receiveMessage({
      type: 'audio',
      audio_event: sampleAudioPayload,
    });

    expect(onAudioChunk).toHaveBeenCalledTimes(1);
    expect(onAudioChunk).toHaveBeenCalledWith(sampleAudioPayload);
  });

  it('replies with pong when ping event is received', () => {
    vi.useFakeTimers();
    try {
      const client = new RawWssClient('test-agent-123');
      client.connect();
      const mockWs = defined(MockWebSocket.instances[0]);
      mockWs.open();

      // ping_ms is the delay the server has measured, not a wish to wait. The clock never moves here.
      mockWs.receiveMessage({ type: 'ping', ping_event: { event_id: 42, ping_ms: 900 } });

      expect(JSON.parse(defined(mockWs.sentData[1]))).toEqual({ type: 'pong', event_id: 42 });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores delayed events and pongs from a stopped session after restarting', () => {
    vi.useFakeTimers();
    const onEnded = vi.fn();
    const onAgentResponse = vi.fn();
    const client = new RawWssClient('test-agent-123', { onEnded, onAgentResponse });
    client.connect();
    const oldSocket = defined(MockWebSocket.instances[0]);
    oldSocket.open();
    oldSocket.receiveMessage({ type: 'ping', ping_event: { event_id: 42, ping_ms: 50 } });
    // Simulate a browser delivering the close event after disconnect returns.
    const delayedClose = oldSocket.onclose!;
    oldSocket.close = vi.fn();
    client.disconnect();
    client.connect();
    const newSocket = defined(MockWebSocket.instances[1]);
    newSocket.open();

    delayedClose({ code: 1008, reason: 'old session' });
    oldSocket.open();
    oldSocket.receiveMessage({ type: 'agent_response', agent_response_event: { agent_response: 'stale' } });
    oldSocket.onerror?.(new Event('error'));
    vi.advanceTimersByTime(60_000);

    expect(client.getState()).toBe('connected');
    expect(onEnded).not.toHaveBeenCalled();
    expect(onAgentResponse).not.toHaveBeenCalled();
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(newSocket.sentData).toHaveLength(1);
    client.sendUserAudio('current');
    expect(newSocket.sentData.at(-1)).toContain('current');
    vi.useRealTimers();
  });

  it('reports the current socket error once when a connection is rejected', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onEnded = vi.fn();
    const client = new RawWssClient('test-agent-123', { onEnded });
    client.connect();
    const socket = defined(MockWebSocket.instances[0]);
    socket.onerror?.(new Event('error'));
    socket.close(1008, 'rejected');
    socket.close(1008, 'rejected');

    expect(onEnded.mock.calls).toEqual([['rejected']]);
    expect(error.mock.calls).toEqual([[expect.stringContaining('WebSocket connection error')]]);
    error.mockRestore();
    expect(client.getState()).toBe('disconnected');
  });

  // F03
  it.each([
    ['of a rejection', 1008, 'limit'],
    ['of a wrong agent', 4001, 'other'],
  ])('the console gets the code and one word, never the text of the server: %s', (_name, code, word) => {
    const printed: unknown[] = [];
    for (const level of ['warn', 'error', 'debug'] as const)
      vi.spyOn(console, level).mockImplementation((...args) => void printed.push(...args));
    new RawWssClient('agent_4242invented').connect();
    const socket = defined(MockWebSocket.instances[0]);
    socket.open();
    socket.onmessage?.({ data: 'conv_4242invented is no JSON' });
    socket.onerror?.({ message: 'conv_4242invented', target: { url: 'wss://x/?agent_id=agent_4242invented' } });
    socket.close(code, word === 'limit' ? 'Quota exceeded for conv_4242invented' : 'No conv_4242invented here');
    vi.restoreAllMocks();
    expect(printed.every((part) => typeof part === 'string')).toBe(true);
    expect(printed.join(' ')).not.toContain('4242invented');
    expect(printed.at(-1)).toContain(`code ${code}, ${word}`);
  });

  it('triggers onInterruption callback when interruption event is received', () => {
    const onInterruption = vi.fn();
    const client = new RawWssClient('test-agent-123', { onInterruption });
    client.connect();
    const mockWs = defined(MockWebSocket.instances[0]);
    mockWs.open();

    mockWs.receiveMessage({ type: 'interruption', interruption_event: { event_id: 12 } });

    expect(onInterruption).toHaveBeenCalledTimes(1);
    expect(onInterruption).toHaveBeenCalledWith(12);
  });

  it('an interruption without a usable event id still interrupts (0 drops nothing)', () => {
    const onInterruption = vi.fn();
    const client = new RawWssClient('test-agent-123', { onInterruption });
    client.connect();
    const mockWs = defined(MockWebSocket.instances[0]);
    mockWs.open();

    mockWs.receiveMessage({ type: 'interruption' });
    mockWs.receiveMessage({ type: 'interruption', interruption_event: { event_id: null } });

    expect(onInterruption.mock.calls).toEqual([[0], [0]]);
  });

  it('agent_response_complete reports that the whole answer has been sent', () => {
    const onReplyDone = vi.fn();
    const client = new RawWssClient('test-agent-123', { onReplyDone });
    client.connect();
    const mockWs = defined(MockWebSocket.instances[0]);
    mockWs.open();

    mockWs.receiveMessage({ type: 'agent_response_complete' });

    expect(onReplyDone).toHaveBeenCalledTimes(1);
  });

  describe('client tool calls', () => {
    /** What is reported for a call, and what the socket sends without being asked. */
    function report(call: Record<string, unknown>): { calls: unknown[][]; sent: number } {
      const onToolCall = vi.fn();
      const client = new RawWssClient('test-agent-123', { onToolCall });
      client.connect();
      const mockWs = defined(MockWebSocket.instances[0]);
      mockWs.open();
      mockWs.receiveMessage({ type: 'client_tool_call', client_tool_call: call });
      return { calls: onToolCall.mock.calls, sent: mockWs.sentData.length - 1 };
    }
    const CALL = { tool_name: 'open_door', tool_call_id: 't1', parameters: { door: 2 }, event_id: 3 };
    const REPORTED = { id: 't1', name: 'open_door', args: { door: 2 }, expectsResult: true };

    it('reports a call and answers nothing by itself', () => {
      expect(report({ ...CALL, expects_response: true })).toEqual({ calls: [[REPORTED]], sent: 0 });
    });

    it('when the server does not say whether it expects an answer, it does', () => {
      expect(report(CALL).calls).toEqual([[REPORTED]]);
    });

    it('says when the server expects no answer', () => {
      expect(report({ ...CALL, expects_response: false }).calls).toEqual([[{ ...REPORTED, expectsResult: false }]]);
    });

    it('sends the result of a tool', () => {
      const client = new RawWssClient('test-agent-123');
      client.connect();
      const mockWs = defined(MockWebSocket.instances[0]);
      mockWs.open();
      client.sendToolResult('t1', 'ok', false);
      expect(JSON.parse(defined(mockWs.sentData[1]))).toEqual({
        type: 'client_tool_result',
        tool_call_id: 't1',
        result: 'ok',
        is_error: false,
      });
    });
  });

  it('sends user_audio_chunk when sendUserAudio is called', () => {
    const client = new RawWssClient('test-agent-123');
    client.connect();
    const mockWs = defined(MockWebSocket.instances[0]);
    mockWs.open();

    client.sendUserAudio('base64pcmdata==');

    const sentAudio = mockWs.sentData.find((msg) => msg.includes('user_audio_chunk'));
    expect(sentAudio).toBeDefined();
    expect(JSON.parse(sentAudio!)).toEqual({ user_audio_chunk: 'base64pcmdata==' });
  });
});
