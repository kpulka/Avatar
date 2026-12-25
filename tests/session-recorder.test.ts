// @vitest-environment jsdom
/**
 * The recorder of a call. Most of these tests ask what is NOT in the file: the sound of the microphone, ids, addresses
 * and keys. The recorder listens at the real socket client, as in the app.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ElevenLabsBackend } from '../src/audio/elevenlabs-backend';
import { MAX_BYTES, MAX_MS, REDACTED, SessionRecorder } from '../src/audio/session-recorder';
import type { VoiceBackendEvents } from '../src/types/voice';
import { createSessionPanel } from '../src/ui/studio/panels/session-panel';
import { PanelRegistry } from '../src/ui/studio/panel-registry';
import { createStudioShell } from '../src/ui/studio/studio-shell';
import { defined } from './helpers/defined';
import { createUiFixture } from './helpers/ui-fixtures';

const AGENT_ID = 'agent_0000testtesttesttesttest';
const CONVERSATION_ID = 'conv_1111testtesttesttesttest';

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  constructor() {
    FakeSocket.all.push(this);
  }
  send(text: string): void {
    this.sent.push(text);
  }
  close(): void {
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  say(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop(code: number, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}
const socket = (): FakeSocket => defined(FakeSocket.all.at(-1));

const noEvents = () => ({
  ready: vi.fn(),
  audio: vi.fn(),
  interrupted: vi.fn(),
  replyDone: vi.fn(),
  userText: vi.fn(),
  agentText: vi.fn(),
  toolCall: vi.fn(),
  reconnecting: vi.fn(),
  ended: vi.fn<VoiceBackendEvents['ended']>(),
});

type Line = Record<string, unknown>;
async function read(recorder: SessionRecorder): Promise<{ text: string; header: Line; lines: Line[] }> {
  const file = defined(recorder.getFile() ?? undefined, 'the recorder has a file');
  const text = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(file);
  });
  const [header, ...lines] = text
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as Line);
  return { text, header: defined(header), lines };
}

/** A call through the real backend and socket client. */
function call(recorder: SessionRecorder) {
  const run = new AbortController();
  const events = noEvents();
  const backend = new ElevenLabsBackend(
    () => AGENT_ID,
    (agentId) => recorder.begin(agentId)
  );
  backend.connect(events, run.signal);
  socket().open();
  socket().say({
    type: 'conversation_initiation_metadata',
    conversation_initiation_metadata_event: {
      conversation_id: CONVERSATION_ID,
      agent_output_audio_format: 'pcm_16000',
      user_input_audio_format: 'pcm_16000',
    },
  });
  return { backend, events, hangUp: () => run.abort() };
}

/** Records these messages and returns what the file holds of them. */
async function record(messages: unknown[], leaveOutSound = true) {
  const recorder = new SessionRecorder();
  recorder.setLeaveOutSound(leaveOutSound);
  recorder.setArmed(true);
  const { hangUp } = call(recorder);
  for (const message of messages) socket().say(message);
  hangUp();
  const { text, lines } = await read(recorder);
  const incoming = lines.filter((line) => line.dir === 'in').map((line) => line.msg);
  return { text, messages: incoming.slice(1) }; // without the greeting
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.setSystemTime(new Date('2026-12-25T14:33:07Z'));
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  for (const level of ['warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SessionRecorder: when it records', () => {
  it('does nothing until it is switched on, and then records one call only', async () => {
    const recorder = new SessionRecorder();
    expect(recorder.getState()).toEqual({ phase: 'off', leaveOutSound: true, hasFile: false });
    call(recorder).hangUp();
    expect(recorder.getFile()).toBeNull();

    recorder.setArmed(true);
    expect(recorder.getState().phase).toBe('armed');
    const first = call(recorder);
    expect(recorder.getState().phase).toBe('recording');
    first.hangUp();
    expect(recorder.getState()).toEqual({ phase: 'off', leaveOutSound: true, hasFile: true });
    const { text } = await read(recorder);

    call(recorder).hangUp();
    expect((await read(recorder)).text).toBe(text);
  });

  it('keeps nothing in the storage of the browser', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const recorder = new SessionRecorder();
    recorder.setLeaveOutSound(false);
    recorder.setArmed(true);
    call(recorder).hangUp();
    expect(write).not.toHaveBeenCalled();
    expect(new SessionRecorder().getState()).toEqual({ phase: 'off', leaveOutSound: true, hasFile: false });
  });

  it('switched off during the call it stops at once, and the call goes on', async () => {
    const recorder = new SessionRecorder();
    recorder.setArmed(true);
    const { events } = call(recorder);
    recorder.setArmed(false);
    socket().say({ type: 'user_transcript', user_transcription_event: { user_transcript: 'not for the file' } });
    expect(events.userText).toHaveBeenCalledWith('not for the file');
    const { text, lines } = await read(recorder);
    expect(text).not.toContain('not for the file');
    expect(lines.at(-1)).toMatchObject({ dir: 'recorder', event: 'stopped', reason: 'switch' });
  });

  it('stops after 30 minutes and says so', async () => {
    const recorder = new SessionRecorder();
    recorder.setArmed(true);
    call(recorder);
    vi.advanceTimersByTime(MAX_MS - 1);
    expect(recorder.getState().phase).toBe('recording');
    vi.advanceTimersByTime(1);
    expect(recorder.getState()).toMatchObject({ phase: 'off', hasFile: true, limit: 'time' });
    expect((await read(recorder)).lines.at(-1)).toMatchObject({ event: 'stopped', reason: 'time' });
    recorder.setArmed(true);
    expect(recorder.getState().limit).toBeUndefined();
  });

  it('stops before the file is larger than 50 MB and says so', () => {
    const recorder = new SessionRecorder();
    recorder.setLeaveOutSound(false);
    recorder.setArmed(true);
    call(recorder);
    const sound = 'A'.repeat(8_000_000);
    for (let i = 0; i < 10; i++) socket().say({ type: 'audio', audio_event: { event_id: 1, audio_base_64: sound } });
    expect(recorder.getState()).toMatchObject({ phase: 'off', hasFile: true, limit: 'size' });
    const { size } = defined(recorder.getFile() ?? undefined);
    expect(size).toBeGreaterThan(MAX_BYTES - 9_000_000);
    expect(size).toBeLessThanOrEqual(MAX_BYTES);
  });
});

describe('SessionRecorder: what the file holds', () => {
  it('a header without a date of the call, one clock, and every step of the connections', async () => {
    const recorder = new SessionRecorder();
    recorder.setArmed(true);
    const { hangUp } = call(recorder);
    vi.advanceTimersByTime(400);
    socket().say({ type: 'ping', ping_event: { event_id: 5, ping_ms: 40 } });
    vi.advanceTimersByTime(600);
    socket().drop(1011, 'internal: see https://status.example/?key=abc');
    vi.advanceTimersByTime(1000);
    socket().open();
    vi.advanceTimersByTime(250);
    hangUp();

    const { text, header, lines } = await read(recorder);
    expect(header).toEqual({ format: 'avatar-session', version: 1, startedAt: '2026-12', client: 'avatar-webgl', agentSound: 'left-out' });
    expect(text).not.toMatch(/2026-12-25|14:33/);
    const init = JSON.stringify({ type: 'conversation_initiation_client_data' }).length;
    expect(lines.filter((line) => line.dir !== 'in')).toEqual([
      { t: 0, n: 1, dir: 'socket', event: 'connecting' },
      { t: 0, n: 1, dir: 'socket', event: 'open' },
      { t: 0, n: 1, dir: 'out', type: 'conversation_initiation_client_data', bytes: init },
      { t: 400, n: 1, dir: 'out', type: 'pong', bytes: JSON.stringify({ type: 'pong', event_id: 5 }).length },
      { t: 1000, n: 1, dir: 'socket', event: 'close', code: 1011, reason: 'other' },
      { t: 2000, n: 2, dir: 'socket', event: 'connecting' },
      { t: 2000, n: 2, dir: 'socket', event: 'open' },
      { t: 2000, n: 2, dir: 'out', type: 'conversation_initiation_client_data', bytes: init },
      { t: 2250, n: 2, dir: 'socket', event: 'end', by: 'page' },
    ]);
    expect(lines.filter((line) => line.dir === 'in')[1]).toEqual({
      t: 400,
      n: 1,
      dir: 'in',
      msg: { type: 'ping', ping_event: { event_id: 5, ping_ms: 40 } },
    });
  });

  it.each([
    [1000, '', 'agent', 'none'],
    [1008, 'Quota exceeded for conv_1111testtesttesttesttest', 'no-calls-left', 'limit'],
    [4001, 'Not authorized', 'rejected', 'refused'],
  ])('the end by the agent with the code %i', async (code, words, by, reason) => {
    const recorder = new SessionRecorder();
    recorder.setArmed(true);
    const { events, hangUp } = call(recorder);
    events.ended.mockImplementation(hangUp); // as the session does it
    socket().drop(code, words);
    const { text, lines } = await read(recorder);
    expect(lines.slice(-2)).toEqual([
      { t: 0, n: 1, dir: 'socket', event: 'close', code, reason },
      { t: 0, n: 1, dir: 'socket', event: 'end', by },
    ]);
    expect(text).not.toContain('Quota exceeded');
    expect(recorder.getState()).toMatchObject({ phase: 'off', hasFile: true });
  });

  it('of the microphone only type and size', async () => {
    const recorder = new SessionRecorder();
    recorder.setLeaveOutSound(false); // also then
    recorder.setArmed(true);
    const { backend, hangUp } = call(recorder);
    backend.sendMic(Int16Array.from({ length: 400 }, (_, i) => i * 7));
    const sent = defined(socket().sent.at(-1));
    const sound = (JSON.parse(sent) as { user_audio_chunk: string }).user_audio_chunk;
    backend.sendToolResult('call-7', 'the answer of the tool', false);
    hangUp();
    const { text, lines } = await read(recorder);
    expect(sound.length).toBeGreaterThan(1000);
    for (let i = 0; i + 12 <= sound.length; i += 12) expect(text).not.toContain(sound.slice(i, i + 12));
    expect(text).not.toContain('the answer of the tool');
    expect(text).not.toContain('call-7');
    expect(lines).toContainEqual({ t: 0, n: 1, dir: 'out', type: 'user_audio_chunk', bytes: sent.length });
  });

  it('the known fields of every message, as they came', async () => {
    const alignment = { chars: ['H', 'i'], char_start_times_ms: [0, 40.5], char_durations_ms: [40.5, 60] };
    const known = [
      { type: 'user_transcript', user_transcription_event: { user_transcript: 'What is 2 + 2?', event_id: 3 } },
      { type: 'agent_response', agent_response_event: { agent_response: 'It is four.', event_id: 3 } },
      {
        type: 'agent_response_correction',
        agent_response_correction_event: { original_agent_response: 'It is four.', corrected_agent_response: 'It is' },
      },
      { type: 'interruption', interruption_event: { event_id: 4 } },
      { type: 'vad_score', vad_score_event: { vad_score: 0.25 } },
      { type: 'agent_response_complete' },
      { type: 'audio', audio_event: { event_id: 4, is_final: true, alignment, normalized_alignment: null } },
    ];
    expect((await record(known)).messages).toEqual(known);
  });

  // R12
  it('letters that stand directly in the audio event', async () => {
    const event = { event_id: 1, chars: ['H', 'i'], char_start_times_ms: [0, 40], char_durations_ms: [40, 60] };
    expect((await record([{ type: 'audio', audio_event: event }])).messages).toEqual([{ type: 'audio', audio_event: event }]);
  });

  it('the sound of the agent as length and format, or as it came when the box is off', async () => {
    const sound = btoa('\u0001\u0002'.repeat(800));
    const message = { type: 'audio', audio_event: { audio_base_64: sound, event_id: 1 } };
    const without = await record([message]);
    expect(without.messages).toEqual([
      { type: 'audio', audio_event: { audio_base_64: { left_out: 'sound', bytes: 1600, format: 'pcm_16000' }, event_id: 1 } },
    ]);
    expect(without.text).not.toContain(sound.slice(0, 12));
    expect((await record([message], false)).messages).toEqual([message]);
  });
});

describe('SessionRecorder: what never gets into the file', () => {
  it('v1.4 final R07: a sound format that is none, neither in the file nor in the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event = { agent_output_audio_format: 'conv_42', user_input_audio_format: 'conv_42', conversation_id: 'conv_42' };
    const { text } = await record([
      { type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: event },
      { type: 'audio', audio_event: { audio_base_64: btoa('ab'), event_id: 1 } },
    ]);
    expect(text).not.toContain('conv_42');
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('conv_42');
    warn.mockRestore();
  });

  it('v1.4 final R09: nothing is cleaned or kept any more when the recording has stopped and the call goes on', () => {
    const recorder = new SessionRecorder();
    recorder.setArmed(true);
    const tap = defined(recorder.begin(AGENT_ID));
    tap.received('{"type":"ping"}');
    recorder.setArmed(false);
    const parse = vi.spyOn(JSON, 'parse');
    tap.received('{"type":"ping"}');
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });

  const KEY = 'sk_9f8e7d6c5b4a39281706f5e4d3c2b1a0';

  it('ids, wherever they stand', async () => {
    const { text, messages } = await record([
      {
        type: 'client_tool_call',
        client_tool_call: { tool_name: 'set_emotion', tool_call_id: 'call-7', event_id: 2, expects_response: true },
      },
      { type: 'agent_response', agent_response_event: { agent_response: `I am ${AGENT_ID} in ${CONVERSATION_ID}.` } },
    ]);
    expect(messages[0]).toEqual({
      type: 'client_tool_call',
      client_tool_call: { tool_name: 'set_emotion', tool_call_id: REDACTED, event_id: 2, expects_response: true },
    });
    expect(messages[1]).toEqual({ type: 'agent_response', agent_response_event: { agent_response: `I am ${REDACTED} in ${REDACTED}.` } });
    for (const id of [AGENT_ID, CONVERSATION_ID, 'call-7']) expect(text).not.toContain(id);
  });

  it('a secret inside a nested object, in arguments of a tool and in an unknown message', async () => {
    const nested = { a: { b: [{ token: KEY, note: 'private words' }] } };
    const { text, messages } = await record([
      { type: 'client_tool_call', client_tool_call: { tool_name: 'x', parameters: nested } },
      { type: 'agent_response', agent_response_event: { agent_response: 'Hi', debug: nested, list: [KEY, KEY], count: 4242 } },
      { type: 'something_new', something_new_event: nested, note: 'private words' },
      { type: 'user_transcript', user_transcription_event: { user_transcript: { inner: KEY } } },
    ]);
    expect(messages).toEqual([
      { type: 'client_tool_call', client_tool_call: { tool_name: 'x', parameters: { left_out: 'object', length: 1 } } },
      {
        type: 'agent_response',
        agent_response_event: {
          agent_response: 'Hi',
          debug: { left_out: 'object', length: 1 },
          list: { left_out: 'array', length: 2 },
          count: { left_out: 'number' },
        },
      },
      { type: 'something_new', something_new_event: { left_out: 'object', length: 1 }, note: { left_out: 'string', length: 13 } },
      { type: 'user_transcript', user_transcription_event: { user_transcript: { left_out: 'object', length: 1 } } },
    ]);
    for (const secret of [KEY, 'private words', '4242', 'token']) expect(text).not.toContain(secret);
  });

  it('sound in an unknown field, also when the sound of the agent is kept', async () => {
    const sound = btoa('\u0001\u0002'.repeat(800));
    const { text, messages } = await record(
      [
        { type: 'audio', audio_event: { event_id: 1, raw_audio: sound } },
        { type: 'audio', audio_event: { event_id: 1, audio_base_64: `not base64 ${KEY}` } },
        { type: 'mic_echo', user_audio_chunk: sound },
      ],
      false
    );
    expect(text).not.toContain(sound.slice(0, 12));
    expect(text).not.toContain(KEY);
    expect(messages[0]).toEqual({ type: 'audio', audio_event: { event_id: 1, raw_audio: { left_out: 'string', length: sound.length } } });
  });

  it.each([
    ['a signed address', 'Look at wss://api.example/v1?agent=1&token=abc now', `Look at ${REDACTED} now`],
    ['an address without its scheme', 'api.example/v1?sig=abc', REDACTED],
    ['an address with a password', 'https://me:pass@host.example/x', REDACTED],
    ['a key', `the key is ${KEY}, ok`, `the key is ${REDACTED}, ok`],
    ['a short key', 'use sk-ab12cd34', `use ${REDACTED}`],
    ['a key with its name', 'password: hunter2 works', `${REDACTED} works`],
    ['a UUID', 'id 3f2b8c1e-52aa-4f0e-9c1d-7a6b5c4d3e2f.', `id ${REDACTED}.`],
    ['a signed token', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJlMTIzNDU2', `${REDACTED}`],
    ['mixed letters without a digit', 'QmFzZVNpeHR5Rm91clRleHRXaXRob3V0RGlnaXRz', REDACTED],
    [
      'usual words',
      'At 10:30, twenty-four re-entered https://example.com/page!',
      'At 10:30, twenty-four re-entered https://example.com/page!',
    ],
  ])('in a text: %s', async (_name, words, kept) => {
    const { messages } = await record([{ type: 'agent_response', agent_response_event: { agent_response: words } }]);
    expect(messages).toEqual([{ type: 'agent_response', agent_response_event: { agent_response: kept } }]);
  });

  it('a key that is spelled in the letters: the letters are masked, their number stays', async () => {
    const chars = [...`is ${KEY} ok`];
    const times = chars.map((_, i) => i);
    const { messages } = await record([
      { type: 'audio', audio_event: { alignment: { chars, char_start_times_ms: times, char_durations_ms: times } } },
    ]);
    const { alignment } = (messages[0] as { audio_event: { alignment: { chars: string[] } } }).audio_event;
    expect(alignment.chars.join('')).toBe(`is ${'*'.repeat(KEY.length)} ok`);
  });

  /** Invented secrets as an agent could say or quote them: [what, before, secret, after]. */
  const SECRETS: Array<[string, string, string, string]> = [
    ['a word in JSON', 'I got {"password":"', 'roseblue', '"} from it'],
    ['JSON with spaces', '{ "password" : "', 'rose blue garden', '" }'],
    ['JSON inside a string', '{\\"apiKey\\":\\"', 'roseblue', '\\"}'],
    ['a quote inside the value', '{"secret":"', 'ro\\"se blue', '"} ok'],
    ['single quotes', "{'access_token': '", 'rose blue', "'} ok"],
    ['capital letters', 'PASSWORD=', 'RoseBlue', ' ok'],
    ['a name of several words', 'client_secret = ', 'roseblue', ' ok'],
    ['a name in camel case', 'refreshToken: ', 'roseblue', ' ok'],
    ['bold text', '**Password:** ', 'roseblue', ' ok'],
    ['a tag', '<password>', 'roseblue', '</password> ok'],
    ['a spoken sentence', 'Your password is ', 'rose42blue', ' now'],
    ['a header', 'Authorization: Bearer ', 'roseblue', ' ok'],
    ['a prefix without a digit', 'use ', 'sk_abcdefghijklmnopqrstuvwxy', ' ok'],
    ['a prefix in capital letters', 'use ', 'SK_ABCDEFGHIJKLMNOPQRSTUVWXY', ' ok'],
    ['another prefix', 'use ', 'ghp_abcdefghijklmnopqrstuvwxyzabcdef', ' ok'],
    ['the id of an agent without a digit', 'use ', 'agent_abcdefghijklmnopqrstuvwx', ' ok'],
    ['the known id in capital letters', 'use ', AGENT_ID.toUpperCase(), ' ok'],
    ['an id of the call', 'use ', CONVERSATION_ID, ' ok'],
    ['a signed token with a short end', 'use ', 'eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.c2lnbmF0', ' ok'],
    ['a long word of small letters', 'use ', 'qwertyuiopasdfghjklzxcvbnmqwertyuiop', ' ok'],
    ['a private key', 'use ', '-----BEGIN PRIVATE KEY-----\nab cd ef\n-----END PRIVATE KEY-----', ' ok'],
    ['a signed address', 'at ', 'https://files.example/a?sig=roseblue', ' ok'],
  ];
  /** F01: a quoted value ends at its quote, and the name after it is seen. */
  const SEVERAL: Array<[string, string, string[]]> = [
    ['two quoted values', '{"password":"abcdef","token": "roseblue"} ok', ['abcdef', 'roseblue']],
    ['a value without quotes in front', '{"password":123456,"token": "roseblue"} ok', ['123456', 'roseblue']],
    ['no space at all', "{'secret':'abcdef','api_key':'rose blue'} ok", ['abcdef', 'rose blue']],
    ['JSON inside a string', '{\\"secret\\":\\"abcdef\\",\\"token\\": \\"rose blue\\"} ok', ['abcdef', 'rose blue']],
    ['an empty one in front', '{"password":"","token": "rose blue"} ok', ['rose blue']],
  ];
  it.each(SEVERAL)('several named secrets: %s', async (_name, words, secrets) => {
    const { text } = await record([{ type: 'agent_response', agent_response_event: { agent_response: words } }]);
    for (const secret of secrets) expect(text).not.toContain(secret);
    expect(text).toContain(' ok');
    const kept = lettersOf((await record(spoken(words, 5))).messages);
    expect(kept).toHaveLength(words.length);
    for (const secret of secrets) expect(kept).not.toContain(secret);
  });

  it('F01: what follows the quote of a value stays', async () => {
    const said = 'I got {"password":"abcdef","colour":"green"} from it';
    const { text } = await record([{ type: 'agent_response', agent_response_event: { agent_response: said } }]);
    expect(text).toContain('colour');
    expect(text).toContain('green');
  });

  const lettersOf = (messages: unknown[]): string =>
    messages.flatMap((message) => (message as { audio_event: { alignment: { chars: string[] } } }).audio_event.alignment.chars).join('');
  /** The text as the voice brings it: every chunk has some letters. */
  const spoken = (text: string, perChunk: number): unknown[] => {
    const letters = text.split('');
    const chunks: unknown[] = [];
    for (let at = 0; at < letters.length; at += perChunk) {
      const chars = letters.slice(at, at + perChunk);
      const times = chars.map((_, i) => i * 40);
      chunks.push({
        type: 'audio',
        audio_event: { event_id: at, alignment: { chars, char_start_times_ms: times, char_durations_ms: times } },
      });
    }
    return chunks;
  };

  it.each(SECRETS)('a secret in a text: %s', async (_name, before, secret, after) => {
    const { text } = await record([{ type: 'agent_response', agent_response_event: { agent_response: before + secret + after } }]);
    for (const word of secret.split(/[\s"\\]+/)) if (word.length > 2) expect(text).not.toContain(word);
  });

  it.each(SECRETS)('a secret in the letters, over the borders of chunks: %s', async (_name, before, secret, after) => {
    for (const perChunk of [1, 9, 1000]) {
      const chunks = spoken(before + secret + after, perChunk);
      const { messages } = await record(chunks);
      const kept = lettersOf(messages);
      expect(kept).toHaveLength((before + secret + after).length);
      expect(kept.slice(before.length, before.length + secret.length)).toBe('*'.repeat(secret.length));
      const times = (list: unknown[]): unknown[] =>
        list.map(
          (message) =>
            (message as { audio_event: { alignment: { char_start_times_ms: number[] } } }).audio_event.alignment.char_start_times_ms
        );
      expect(times(messages)).toEqual(times(chunks));
    }
  });

  it('a value in quotes that never ends goes to the end of its word', async () => {
    const words = `{"password":"${'rose blue '.repeat(20)}${'rosered'.repeat(9)} ok`;
    const { text } = await record([{ type: 'agent_response', agent_response_event: { agent_response: words } }]);
    expect(text).toContain(`{\\"${REDACTED} ok`);
  });

  const USUAL = [
    'My password is safe with me, and the key to success is patience.',
    'The token of my love is a secret that nobody knows.',
    'In 2024, twenty-four state-of-the-art robots re-entered the room at 10:30.',
    'An agent-oriented approach needs a key-value store.',
    'He asked for risk_management and task-switching skills.',
    'It costs $5.50, or 1,250,000 for everybody!',
    'Internationalization is an uncharacteristically long word.',
    'Look at https://example.com/page, it is about monkeys and turkeys.',
    'My monkey: he eats bananas. "Really?" - "Yes!"',
    'Ça va? Schöne Grüße, bis später!',
  ];
  it.each(USUAL)('usual words stay, in a text and in the letters: %s', async (words) => {
    const said = { type: 'agent_response', agent_response_event: { agent_response: words } };
    expect((await record([said])).messages).toEqual([said]);
    const chunks = spoken(words, 7);
    expect((await record(chunks)).messages).toEqual(chunks);
  });

  // R02
  it('the known id over three chunks, in every kind of letters', async () => {
    const parts = [AGENT_ID.slice(0, 9), AGENT_ID.slice(9, 18), AGENT_ID.slice(18)];
    const kinds = [
      (letters: object) => ({ alignment: letters }),
      (letters: object) => ({ normalized_alignment: letters }),
      (letters: object) => ({ alignments: letters }),
      (letters: object) => letters,
    ];
    for (const kind of kinds) {
      for (const field of ['chars', 'characters']) {
        const { text, messages } = await record(parts.map((part) => ({ type: 'audio', audio_event: kind({ [field]: part.split('') }) })));
        expect(text.match(/"\*"/g)).toHaveLength(AGENT_ID.length);
        expect(messages).toHaveLength(3);
      }
    }
  });

  // F02
  it('the known id over three chunks, each with another kind of letters', async () => {
    const [a, b, c] = [AGENT_ID.slice(0, 9), AGENT_ID.slice(9, 18), AGENT_ID.slice(18)].map((part) => part.split(''));
    const { text } = await record([
      { type: 'audio', audio_event: { alignment: { chars: ['a', ' ', ...defined(a)] } } },
      { type: 'audio', audio_event: { chars: b } },
      { type: 'audio', audio_event: { normalized_alignment: { chars: [...defined(c), ' ', 'b'] } } },
    ]);
    expect(text.match(/"\*"/g)).toHaveLength(AGENT_ID.length);
    expect(text).toContain('["a"," ","*"');
    expect(text).toContain('"*"," ","b"]');
  });

  it('the known id over two chunks that have two kinds of letters each', async () => {
    const parts = [AGENT_ID.slice(0, 12), AGENT_ID.slice(12)].map((part) => ({ chars: part.split('') }));
    const { text } = await record(parts.map((part) => ({ type: 'audio', audio_event: { alignment: part, normalized_alignment: part } })));
    expect(text.match(/"\*"/g)).toHaveLength(2 * AGENT_ID.length);
  });

  // F06
  it('a short id of the service goes as a whole word, wherever it stands', async () => {
    const words = 'I am in conv_42, not in conv_421 or myconv_42; CONV_42.';
    const { text, messages } = await record([
      { type: 'agent_response', agent_response_event: { agent_response: words } },
      ...spoken(words, 9),
      { type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: { conversation_id: 'conv_42' } },
      { type: 'agent_response', agent_response_event: { agent_response: words } },
    ]);
    const said = { agent_response: `I am in ${REDACTED}, not in conv_421 or myconv_42; ${REDACTED}.` };
    expect(messages[0]).toMatchObject({ agent_response_event: said });
    expect(messages.at(-1)).toMatchObject({ agent_response_event: said });
    expect(text.match(/"\*"/g)).toHaveLength(2 * 'conv_42'.length);
  });

  it('an id that the server names only later is taken out of what was said before', async () => {
    const later = 'rosebluegarden';
    const { text } = await record([
      { type: 'agent_response', agent_response_event: { agent_response: `I open ${later} now.` } },
      ...spoken(`I open ${later} now.`, 9),
      { type: 'client_tool_call', client_tool_call: { tool_name: 'x', tool_call_id: later } },
    ]);
    expect(text).not.toContain(later);
    expect(text).toContain(`I open ${REDACTED} now.`);
    expect(text.match(/"\*"/g)).toHaveLength(later.length);
  });

  it('a recording that is switched off in the middle of a call is clean too', async () => {
    const recorder = new SessionRecorder();
    recorder.setArmed(true);
    call(recorder);
    for (const message of spoken(AGENT_ID, 9)) socket().say(message);
    recorder.setArmed(false);
    expect((await read(recorder)).text.match(/"\*"/g)).toHaveLength(AGENT_ID.length);
  });

  it('a secret in the name of a field or of a message', async () => {
    const { text } = await record([
      { type: KEY, [KEY]: 1 },
      { type: `what I said: ${CONVERSATION_ID}`, ping_event: { [CONVERSATION_ID]: 1, 'words of the visitor': 2 } },
      { type: 'ping', ping_event: { [CONVERSATION_ID]: 1, 'words of the visitor': 2 } },
    ]);
    for (const secret of [KEY, CONVERSATION_ID, 'what I said', 'words of the visitor']) expect(text).not.toContain(secret);
  });

  it('text that is no message: only its length', async () => {
    const recorder = new SessionRecorder();
    recorder.setArmed(true);
    const { hangUp } = call(recorder);
    for (const data of [`broken { ${KEY}`, `"${KEY}"`, new Blob([KEY])]) socket().onmessage?.({ data });
    hangUp();
    const { text, lines } = await read(recorder);
    expect(text).not.toContain(KEY);
    expect(lines.filter((line) => line.dir === 'in').slice(1)).toEqual([
      { t: 0, n: 1, dir: 'in', msg: { left_out: 'string', length: KEY.length + 9 } },
      { t: 0, n: 1, dir: 'in', msg: { left_out: 'string', length: KEY.length } },
      { t: 0, n: 1, dir: 'in', msg: { left_out: 'object', length: 0 } },
    ]);
  });
});

describe('Session panel: the recorder', () => {
  function mount(recorder: SessionRecorder | null) {
    const fixture = createUiFixture();
    Object.assign(fixture.ctx.services, { recorder });
    const handle = createSessionPanel().mount(fixture.ctx);
    const box = (label: RegExp): HTMLInputElement => {
      const found = [...fixture.host.querySelectorAll('label')].find((node) => label.test(node.textContent));
      return defined(found?.querySelector('input') ?? undefined, String(label));
    };
    const save = (): HTMLButtonElement | undefined =>
      [...fixture.host.querySelectorAll('button')].find((node) => node.textContent === 'Save recording');
    return { ...fixture, handle, box, save };
  }

  it('is not there without a recorder', () => {
    const { host, save } = mount(null);
    expect(save()).toBeUndefined();
    expect(host.textContent).not.toMatch(/record/i);
  });

  it('says before the recording what the file contains, shows the recording, and saves the file on this computer', () => {
    const recorder = new SessionRecorder();
    const { host, box, save, handle } = mount(recorder);
    const status = (): string => host.querySelector('[role=status]')?.textContent ?? '';
    expect(host.textContent).toContain('The file contains what you and the avatar said, as text.');
    expect([box(/Record the next/).checked, box(/Leave out the sound/).checked, save()?.disabled]).toEqual([false, true, true]);

    box(/Record the next/).click();
    expect(recorder.getState().phase).toBe('armed');
    const { hangUp } = call(recorder);
    expect(status()).toMatch(/^Recording/);
    expect([box(/Leave out the sound/).disabled, save()?.disabled]).toEqual([true, true]);
    hangUp();
    expect(status()).not.toMatch(/^Recording/);
    expect([box(/Record the next/).checked, save()?.disabled]).toEqual([false, false]);

    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(`${this.download} ${this.href}`);
    });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    save()?.click();
    expect(names).toEqual(['call.avatar-session.jsonl blob:x']);

    handle.destroy();
    expect(() => recorder.setArmed(true)).not.toThrow();
  });

  it('says that a limit has ended the recording', () => {
    const recorder = new SessionRecorder();
    const { host } = mount(recorder);
    recorder.setArmed(true);
    call(recorder);
    vi.advanceTimersByTime(MAX_MS);
    expect(host.querySelector('[role=status]')?.textContent).toMatch(/30 minutes/);
  });

  // R11
  it('the head of the Studio shows the recording whatever tab is open', () => {
    const fixture = createUiFixture({ uiMode: 'studio' });
    const recorder = new SessionRecorder();
    Object.assign(fixture.ctx.services, { recorder });
    const registry = new PanelRegistry();
    registry.register(createSessionPanel());
    registry.register({ id: 'other', title: 'Other', icon: '', visibleIn: 'studio', mount: () => ({ destroy: () => undefined }) });
    const shell = createStudioShell({ registry, contextFactory: (container) => ({ ...fixture.ctx, container }), host: fixture.host });
    shell.open();
    const sign = defined(shell.el.querySelector('.drawer-header .recording-sign') ?? undefined);
    recorder.setArmed(true);
    shell.openTab('other');
    expect(sign.classList.contains('hidden')).toBe(true);
    const { hangUp } = call(recorder);
    expect(sign.classList.contains('hidden')).toBe(false);
    hangUp();
    expect(sign.classList.contains('hidden')).toBe(true);
    shell.destroy();
  });

  it('the test of interruptions has a name that says what it is', () => {
    const { host } = mount(null);
    expect(host.textContent).toContain('Interruption test');
    expect(host.textContent).not.toMatch(/stress/i);
  });
});
