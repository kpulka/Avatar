// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ElevenLabsBackend, parseAudioFormat } from '../src/audio/elevenlabs-backend';
import type { VoiceBackendEvents } from '../src/types/voice';
import { VoiceSession } from '../src/features/voice-session';
import { defined } from './helpers/defined';
import { speechFixture } from './helpers/speech-fixture';

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  sent: Array<Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  close = vi.fn();
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(text: string): void {
    this.sent.push(JSON.parse(text) as Record<string, unknown>);
  }
  say(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  for (const level of ['warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const metadata = (format = 'pcm_16000') => ({
  type: 'conversation_initiation_metadata',
  conversation_initiation_metadata_event: { agent_output_audio_format: format, user_input_audio_format: 'pcm_16000' },
});

function connect() {
  const run = new AbortController();
  const events = {
    ready: vi.fn(),
    audio: vi.fn<VoiceBackendEvents['audio']>(),
    interrupted: vi.fn(),
    replyDone: vi.fn(),
    userText: vi.fn(),
    agentText: vi.fn(),
    toolCall: vi.fn(),
    reconnecting: vi.fn(),
    ended: vi.fn(),
  } satisfies VoiceBackendEvents;
  const backend = new ElevenLabsBackend(() => 'agent_x');
  backend.connect(events, run.signal);
  const socket = FakeSocket.all[0] as FakeSocket;
  socket.onopen?.();
  return { backend, events, run, socket };
}

describe('ElevenLabsBackend', () => {
  it.each([
    ['pcm_44100', { codec: 'pcm', sampleRate: 44100 }],
    ['pcm_22050', { codec: 'pcm', sampleRate: 22050 }],
    ['pcm_8000', { codec: 'pcm', sampleRate: 8000 }],
    ['ulaw_8000', { codec: 'ulaw', sampleRate: 8000 }],
    ['mp3_44100', null],
    ['pcm_0', null],
  ])('reads the format %s', (name, format) => {
    expect(parseAudioFormat(name)).toEqual(format);
  });

  it('a greeting without details still begins the conversation', () => {
    const { events, socket } = connect();
    socket.say({ type: 'conversation_initiation_metadata' });
    expect(events.ready).toHaveBeenCalledTimes(1);
  });

  it('passes the id of the conversation on, and nothing that is no id', () => {
    const printed: unknown[] = [];
    for (const level of ['warn', 'error', 'debug'] as const)
      vi.spyOn(console, level).mockImplementation((...args) => void printed.push(args));
    const { events, socket } = connect();
    const greet = (id: unknown) =>
      socket.say({ type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: { conversation_id: id } });
    for (const id of ['conv_invented', '', 7]) greet(id);
    expect(events.ready.mock.calls).toEqual([['conv_invented'], [undefined], [undefined]]);
    expect(JSON.stringify(printed)).not.toContain('conv_invented');
  });

  it.each([
    [1000, 'Conversation exceeded the maximum duration', 'time-limit'],
    [1000, 'max_duration reached', 'time-limit'],
    [1011, 'Time limit of the call reached', 'time-limit'], // no reconnect: it would be a new paid call
    [1000, 'The agent ended the call', 'agent'],
    [1000, 'limit', 'agent'],
    [1000, '', 'agent'],
  ])('close %i "%s" ends the call as %s', (code, reason, by) => {
    const { events, socket } = connect();
    socket.say(metadata());
    socket.onclose?.({ code, reason });
    expect(events.ended.mock.calls).toEqual([[by]]);
    expect(events.reconnecting).not.toHaveBeenCalled();
  });

  it.each([
    [1008, 'Agent has exceeded its daily call limit of 5'],
    [1008, 'This request exceeds your quota. You have 3 credits remaining.'],
    [1002, 'quota_exceeded'], // no reconnect: the next attempt would be refused too
    [1000, 'Concurrent call limit reached'],
  ])('close %i "%s" says that no calls are left', (code, reason) => {
    const { events, socket } = connect();
    if (code !== 1002) socket.say(metadata()); // 1002: refused before the greeting
    socket.onclose?.({ code, reason });
    expect(events.ended.mock.calls).toEqual([['no-calls-left']]);
    expect(events.reconnecting).not.toHaveBeenCalled();
  });

  it('translates every message of the agent', () => {
    const { events, socket } = connect();
    socket.say(metadata());
    expect(events.ready).toHaveBeenCalledTimes(1);
    socket.say({
      type: 'audio',
      audio_event: {
        audio_base_64: btoa('\u0001\u0000'.repeat(1600)), // 100 ms
        event_id: 7,
        alignment: { chars: ['a', 'b'], char_start_times_ms: [0, 100], char_durations_ms: [100, 100] },
        is_final: true,
      },
    });
    const chunk = defined(events.audio.mock.calls[0])[0];
    expect([chunk.pcm.length, chunk.sampleRate, chunk.eventId, chunk.isLast]).toEqual([3200, 16000, 7, true]);
    expect(chunk.alignment?.char_start_times_ms).toEqual([0, 50]); // 200 ms of letters on 100 ms of sound
    socket.say({ type: 'interruption', interruption_event: { event_id: 9 } });
    socket.say({ type: 'agent_response_complete' });
    socket.say({ type: 'user_transcript', user_transcription_event: { user_transcript: 'Hi' } });
    socket.say({ type: 'agent_response', agent_response_event: { agent_response: 'Hello' } });
    socket.say({ type: 'agent_response_correction', agent_response_correction_event: { corrected_agent_response: 'Hel' } });
    socket.say({
      type: 'client_tool_call',
      client_tool_call: { tool_name: 'set_emotion', tool_call_id: 't', parameters: { emotion: 'happy' } },
    });
    expect(events.interrupted).toHaveBeenCalledWith(9);
    expect(events.replyDone).toHaveBeenCalledTimes(1);
    expect(events.userText).toHaveBeenCalledWith('Hi');
    expect(events.agentText.mock.calls).toEqual([
      ['Hello', false],
      ['Hel', true],
    ]);
    expect(events.toolCall).toHaveBeenCalledWith({ id: 't', name: 'set_emotion', args: { emotion: 'happy' }, expectsResult: true });
  });

  it('a chunk without sound, without letters or without an id', () => {
    const { events, socket } = connect();
    socket.say(metadata('ulaw_8000'));
    socket.say({ type: 'audio', audio_event: { event_id: 1, is_final: true } });
    socket.say({ type: 'audio', audio_event: { audio_base_64: btoa('\u0080'.repeat(800)) } });
    const [empty, plain] = events.audio.mock.calls.map(([chunk]) => chunk);
    expect([empty?.pcm.length, empty?.alignment, empty?.isLast]).toEqual([0, null, true]);
    expect([plain?.pcm.length, plain?.sampleRate, plain?.alignment, plain?.eventId]).toEqual([1600, 8000, null, Infinity]);
    expect(new DataView(defined(plain).pcm.buffer).getInt16(0, true)).toBe(32124);
  });

  /** What the last chunk was turned into. */
  const lastChunk = (events: ReturnType<typeof connect>['events']) => defined(events.audio.mock.lastCall)[0];
  const samples = (pcm: Uint8Array): number[] => [...new Int16Array(pcm.slice().buffer)];

  it('decodes mu-law, and a later greeting without a format keeps it; another format replaces it', () => {
    const { events, socket } = connect();
    const muLaw = { type: 'audio', audio_event: { audio_base_64: btoa('\x00\x80\xff\x7f') } };
    socket.say(metadata('ulaw_8000'));
    socket.say(muLaw);
    expect(samples(lastChunk(events).pcm)).toEqual([-32124, 32124, 0, 0]);
    socket.say({ type: 'conversation_initiation_metadata' });
    socket.say(muLaw);
    expect(lastChunk(events).sampleRate).toBe(8000);
    socket.say(metadata('pcm_24000'));
    socket.say({ type: 'audio', audio_event: { audio_base_64: btoa('\x01\x00\x02\x00') } });
    expect([samples(lastChunk(events).pcm), lastChunk(events).sampleRate]).toEqual([[1, 2], 24000]);
  });

  it('an unknown format gives a warning and is read as before', () => {
    const { events, socket } = connect();
    socket.say(metadata('mp3_44100'));
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('mp3_44100'));
    socket.say({ type: 'audio', audio_event: { audio_base_64: btoa('\x01\x00') } });
    expect(lastChunk(events).sampleRate).toBe(16000);
  });

  it('warns once when the agent expects another microphone format than 16 kHz PCM', () => {
    const { socket } = connect();
    socket.say(metadata());
    socket.say({ type: 'conversation_initiation_metadata' });
    expect(console.warn).not.toHaveBeenCalled();
    socket.say({
      type: 'conversation_initiation_metadata',
      conversation_initiation_metadata_event: { user_input_audio_format: 'ulaw_8000' },
    });
    expect(vi.mocked(console.warn).mock.calls).toEqual([[expect.stringContaining('ulaw_8000')]]);
  });

  it('times that cover the chunk stay as the server sent them; malformed letters are no letters', () => {
    const { events, socket } = connect();
    const audio_base_64 = btoa('\0'.repeat(32_000)); // 1 s
    const chars = [' ', 'h', 'e', 'y', '!'];
    const times = { char_start_times_ms: [0, 300, 500, 700, 900], char_durations_ms: [300, 200, 200, 200, 100] };
    socket.say(metadata());
    socket.say({ type: 'audio', audio_event: { audio_base_64, alignment: { chars, ...times } } });
    expect(lastChunk(events).alignment).toEqual({ chars, ...times, source: 'elevenlabs' });
    expect(console.warn).not.toHaveBeenCalled();
    socket.say({ type: 'audio', audio_event: { audio_base_64, alignment: { chars, char_start_times_ms: [0] } } });
    expect(lastChunk(events).alignment).toBeNull();
    expect(console.warn).toHaveBeenLastCalledWith(expect.stringContaining('[AlignDiag]'));
  });

  it('traces the first four chunks, and warns when the letters cover less than half of the sound', () => {
    const { socket } = connect();
    const chunk = (lettersMs: number): void =>
      socket.say({
        type: 'audio',
        audio_event: {
          audio_base_64: btoa('\0'.repeat(6400)), // 200 ms
          alignment: { chars: ['a'], char_start_times_ms: [0], char_durations_ms: [lettersMs] },
        },
      });
    socket.say(metadata());
    vi.mocked(console.debug).mockClear();
    for (let i = 0; i < 6; i++) chunk(200);
    expect(vi.mocked(console.debug).mock.calls.filter(([line]) => String(line).startsWith('[AlignDiag]'))).toHaveLength(4);
    expect(console.warn).not.toHaveBeenCalled();
    chunk(90);
    chunk(510);
    expect(console.warn).toHaveBeenCalledTimes(2);
  });

  it('sends the microphone and the result of a tool', () => {
    const { backend, socket } = connect();
    backend.sendMic(new Int16Array([1]));
    backend.sendToolResult('t', 'ok', false);
    expect(socket.sent.slice(1)).toEqual([
      { user_audio_chunk: 'AQA=' },
      { type: 'client_tool_result', tool_call_id: 't', result: 'ok', is_error: false },
    ]);
  });

  it.each([
    [1000, 'agent'],
    [1008, 'rejected'],
    [3000, 'rejected'], // the real code for "requires authorization" and "domain is not authorized"
    [4001, 'rejected'],
  ])('close code %i after the greeting: %s', (code, reason) => {
    const { events, socket } = connect();
    socket.say(metadata());
    socket.onclose?.({ code, reason: '' });
    expect(events.ended.mock.calls).toEqual([[reason]]);
    expect(events.reconnecting).not.toHaveBeenCalled();
  });

  it('reports a reconnect, and after five attempts that the agent is unreachable', () => {
    const { events, socket } = connect();
    socket.say(metadata());
    socket.onclose?.({ code: 1006, reason: '' });
    expect(events.reconnecting).toHaveBeenCalledTimes(1);
    socket.onclose?.({ code: 1006, reason: '' }); // a closed socket has nothing to say any more
    for (let i = 1; i <= 5; i++) {
      vi.advanceTimersByTime(16_000);
      FakeSocket.all[i]?.onclose?.({ code: 1006, reason: '' });
    }
    expect(FakeSocket.all).toHaveLength(6);
    expect(events.ended.mock.calls).toEqual([['unreachable']]);
  });

  it('after the abort the socket is closed and nothing is reported', () => {
    const { backend, events, run, socket } = connect();
    socket.say(metadata());
    run.abort();
    expect(socket.close).toHaveBeenCalledWith(1000, 'Intentional client disconnect');
    socket.say({ type: 'agent_response', agent_response_event: { agent_response: 'late' } });
    socket.onclose?.({ code: 1000, reason: '' });
    backend.sendMic(new Int16Array([1]));
    expect(events.agentText).not.toHaveBeenCalled();
    expect(events.ended).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a whole call over a socket', () => {
  async function call() {
    const speech = speechFixture();
    let onPcm = (_pcm: Int16Array): void => undefined;
    const session = new VoiceSession({
      backend: new ElevenLabsBackend(() => 'agent_x'),
      output: speech.output,
      muteMic: () => undefined,
      openMic: (handler) => {
        onPcm = handler;
        return Promise.resolve();
      },
      tools: [],
      onState: () => undefined,
      onError: () => undefined,
      onText: () => undefined,
      onUnheard: () => undefined,
      onConversation: () => undefined,
    });
    void session.start();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    const first = defined(FakeSocket.all[0]);
    first.onopen?.();
    first.say(metadata());
    return { ...speech, session, first, speak: () => onPcm(new Int16Array(400)) };
  }
  const micMessages = (socket: FakeSocket): number => socket.sent.filter((message) => 'user_audio_chunk' in message).length;

  it('lost while the avatar speaks and the microphone is off: the sound goes on, the mute stays, nothing is sent before the new greeting', async () => {
    const { session, first, speak, engine } = await call();
    session.setMuted(true);
    first.say({ type: 'audio', audio_event: { audio_base_64: btoa('\u0001\u0000'.repeat(24_000)), event_id: 1 } }); // 1.5 s
    first.onclose?.({ code: 1011, reason: '' });
    expect(session.getState()).toEqual({ phase: 'reconnecting', turn: 'agent', muted: true });
    vi.advanceTimersByTime(1000);
    const second = defined(FakeSocket.all[1]);
    second.onopen?.();
    speak();
    session.setMuted(false);
    speak();
    expect(micMessages(second)).toBe(0);
    session.setMuted(true);
    vi.advanceTimersByTime(520);
    expect(engine.hardStop).not.toHaveBeenCalled();
    expect(session.getState()).toEqual({ phase: 'reconnecting', turn: 'user', muted: true });
    second.say(metadata());
    speak();
    expect(micMessages(second)).toBe(0);
    session.setMuted(false);
    speak();
    expect(micMessages(second)).toBe(1);
  });

  it('End while the connection is being opened again: no further attempt', async () => {
    const { session, first } = await call();
    first.onclose?.({ code: 1011, reason: '' });
    session.stop();
    vi.advanceTimersByTime(60_000);
    expect(session.getState().phase).toBe('off');
    expect(FakeSocket.all).toHaveLength(1);
  });
});
