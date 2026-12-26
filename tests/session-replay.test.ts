/**
 * A recorded call of the scripted agent, played again: socket client, backend, session, output and captions are the
 * real ones, and the same events come out at the same times. This is the proof that a recording of the real agent
 * tests the app and not the recorder.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { message } from '../scripts/smoke/mock-agent.mjs';
import type { AppEvents } from '../src/app/app-types';
import { ElevenLabsBackend } from '../src/audio/elevenlabs-backend';
import { SessionRecorder } from '../src/audio/session-recorder';
import { CaptionTimeline } from '../src/features/caption-timeline';
import { VoiceSession } from '../src/features/voice-session';
import type { SessionState } from '../src/types/voice';
import { defined } from './helpers/defined';
import { playSession } from './helpers/session-player';
import { speechFixture } from './helpers/speech-fixture';

type Step = [ms: number, does: object | 'open' | { close: number }];

/** A question with a tool, an interruption with late sound, an answer without letters, a lost connection, a goodbye. */
const CALL: Step[][] = [
  [
    [21, 'open'],
    [35, message.metadata()],
    [401, message.userTranscript('Hello, who are you?', 1)],
    [
      601,
      {
        type: 'client_tool_call',
        client_tool_call: { tool_name: 'set_emotion', tool_call_id: 'tool-1', parameters: { emotion: 'happy' }, expects_response: true },
      },
    ],
    [801, message.audio(2, 600, { text: 'I am the scripted ', isLast: false })],
    [851, message.audio(2, 500, { text: 'agent.', isLast: true })],
    [871, message.agentResponse('I am the scripted agent.', 2)],
    [901, { type: 'ping', ping_event: { event_id: 3, ping_ms: 20 } }],
    [3001, message.userTranscript('Tell me a story.', 4)],
    [3101, message.audio(5, 1500, { text: 'Once upon a time there was a long story', isLast: null })],
    [3801, { type: 'interruption', interruption_event: { event_id: 6 } }],
    [3851, { type: 'agent_response_correction', agent_response_correction_event: { corrected_agent_response: 'Once upon a' } }],
    [3901, message.audio(5, 300, { text: 'late', isLast: null })],
    [4501, { type: 'audio', audio_event: { ...(message.audio(7, 800).audio_event as object), alignment: undefined, is_final: undefined } }],
    [4601, message.agentResponse('No letters here.', 7)],
    [4651, { type: 'agent_response_complete' }],
    [6001, { close: 1011 }],
  ],
  [
    [7021, 'open'],
    [7041, message.metadata()],
    [7501, message.audio(1, 700, { text: 'Goodbye then', isLast: true })],
    [7701, { close: 1000 }],
  ],
];

/** The scripted agent as a `WebSocket`. */
function scriptedAgent(call: Step[][]) {
  let connections = 0;
  const beganAt = performance.now();
  return class {
    static readonly OPEN = 1;
    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    constructor() {
      for (const [ms, does] of defined(call[connections++])) setTimeout(() => this.act(does), beganAt + ms - performance.now());
    }
    send(): void {}
    close(): void {
      this.readyState = 3;
    }
    private act(does: Step[1]): void {
      if (this.readyState === 3) return;
      if (does === 'open') {
        this.readyState = 1;
        this.onopen?.();
      } else if ('close' in does) {
        this.readyState = 3;
        this.onclose?.({ code: does.close, reason: 'bye' });
      } else this.onmessage?.({ data: JSON.stringify(does) });
    }
  };
}

type Entry = { at: number; what: string; data: unknown };

/** The app without its page: everything that it reports is written down with its time. */
function stage(recorder?: SessionRecorder) {
  const speech = speechFixture();
  const log: Entry[] = [];
  const beganAt = performance.now();
  const note = (what: string, data: unknown): void => {
    log.push({ at: performance.now() - beganAt, what, data });
  };
  for (const name of ['speech:interruption', 'caption:line'] as const) speech.events.on(name, (data) => note(name, data));
  speech.events.on('audio:chunk', ({ bytes, alignment, epoch, startTime, sampleRate, answer }: AppEvents['audio:chunk']) => {
    const isEstimated = alignment.source === 'energy-fallback';
    note('sound', {
      epoch,
      startTime,
      sampleRate,
      length: bytes.length,
      isEstimated,
      ...(!isEstimated && { alignment }),
      isOver: answer?.isOver,
    });
    note('sound data', { bytes: Buffer.from(bytes).toString('base64'), alignment });
  });
  const captions = new CaptionTimeline(speech.events, () => speech.engine.ctx.currentTime);
  const session: VoiceSession = new VoiceSession({
    backend: new ElevenLabsBackend(
      () => 'agent_test',
      (agentId) => recorder?.begin(agentId)
    ),
    output: speech.output,
    tools: [{ name: 'set_emotion', run: () => (note('tool', null), 'ok') }],
    openMic: async () => undefined,
    muteMic: () => undefined,
    onState: (state) => {
      note('state', state);
      speech.events.emit('voice:session', state);
    },
    onError: (code) => note('error', code),
    onUnheard: () => undefined,
    onConversation: () => undefined,
    onText: (role, text, corrected) => {
      note('text', { role, text, corrected });
      if (role === 'user') speech.events.emit('transcript:user', text);
    },
  });
  const frames = setInterval(() => captions.update(), 16);
  const run = async (ms: number): Promise<Entry[]> => {
    void session.start();
    await vi.advanceTimersByTimeAsync(ms);
    clearInterval(frames);
    return log;
  };
  return { session, run };
}

async function recordCall(call: Step[][], { leaveOutSound = true, stopAt = 0 } = {}) {
  const recorder = new SessionRecorder();
  recorder.setLeaveOutSound(leaveOutSound);
  recorder.setArmed(true);
  vi.stubGlobal('WebSocket', scriptedAgent(call));
  const { session, run } = stage(recorder);
  if (stopAt > 0) setTimeout(() => session.stop(), stopAt);
  const log = await run(12_000);
  return { log, text: await defined(recorder.getFile() ?? undefined).text() };
}

async function play(text: string) {
  const app = stage();
  const player = playSession(text, () => app.session.stop());
  vi.stubGlobal('WebSocket', player.Socket);
  return { log: await app.run(12_000), player };
}

const withoutSoundData = (log: Entry[]): Entry[] => log.filter((entry) => entry.what !== 'sound data');

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('window', globalThis);
  for (const level of ['warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a recorded call, played again', () => {
  it('with the sound kept: every event is the same', async () => {
    const { log, text } = await recordCall(CALL, { leaveOutSound: false });
    // The call is worth comparing: it had all of this.
    const seen = JSON.stringify(log);
    for (const part of ['"tool"', 'user_interrupted', '"reconnecting"', 'No letters here.', 'Goodbye then', '"isEstimated":true']) {
      expect(seen).toContain(part);
    }
    expect(log.filter((entry) => entry.what === 'sound')).toHaveLength(5);

    const replay = await play(text);
    expect(replay.log).toEqual(log);
  });

  it('with the sound left out: the same times, borders of answers, texts and states', async () => {
    const { log, text } = await recordCall(CALL);
    const replay = await play(text);
    expect(withoutSoundData(replay.log)).toEqual(withoutSoundData(log));
    expect(replay.log).not.toEqual(log); // the sound itself is silence now
    expect(replay.player.header.agentSound).toBe('left-out');
  });

  it('the client answers the same messages in the same order', async () => {
    const { text } = await recordCall(CALL);
    const { player } = await play(text);
    const recorded = player.lines.flatMap((line) => (line.dir === 'out' ? [[line.n, line.type]] : []));
    expect(recorded).toEqual([
      [1, 'conversation_initiation_client_data'],
      [1, 'client_tool_result'],
      [1, 'pong'],
      [2, 'conversation_initiation_client_data'],
    ]);
    expect(player.sent).toEqual(recorded);
  });

  it('the visitor ends the call in the middle of an answer', async () => {
    const { log, text } = await recordCall(CALL, { stopAt: 1101 });
    expect(log).toContainEqual({ at: 1101, what: 'state', data: { phase: 'off', turn: 'user', muted: false } });
    expect(withoutSoundData((await play(text)).log)).toEqual(withoutSoundData(log));
  });

  /** Recorded in Chrome with the scripted agent and saved with the button of the Studio. A change of the format must still read it. */
  it('the committed recording from the browser: greeting, two questions, one interruption, goodbye', async () => {
    const { log, player } = await play(readFileSync(new URL('fixtures/scripted-call.jsonl', import.meta.url), 'utf8'));
    const of = (what: string): unknown[] => log.filter((entry) => entry.what === what).map((entry) => entry.data);
    expect(of('text')).toEqual([
      { role: 'user', text: 'Hello, who are you?', corrected: false },
      { role: 'agent', text: 'I am the scripted agent.', corrected: false },
      { role: 'user', text: 'Tell me a story.', corrected: false },
    ]);
    const states = of('state').map((state) => `${(state as SessionState).phase} ${(state as SessionState).turn}`);
    expect(states).toEqual([
      'mic-prompt user',
      'connecting user',
      'live user',
      'live thinking',
      'live agent',
      'live user',
      'live thinking',
      'live agent',
      'live user',
      'off user',
    ]);
    expect(of('speech:interruption')).toEqual(['user_interrupted']);
    expect(player.sent.map(([, type]) => type)).toEqual(['conversation_initiation_client_data', 'pong']);
  });

  it('refuses a file of another format', () => {
    expect(() => playSession('{"format":"avatar-session","version":2}\n', () => undefined)).toThrow('version 1');
  });
});
