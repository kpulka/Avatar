/**
 * Every way in which a call starts and ends, through the real socket client, backend, microphone, session and controller.
 * Each connection is a conversation that somebody pays for, so these tests count sockets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ElevenLabsBackend } from '../src/audio/elevenlabs-backend';
import { MicCapture } from '../src/audio/mic-capture';
import { ConversationController } from '../src/features/conversation-controller';
import type { EmbedBridgeCallbacks } from '../src/prod/embed-bridge';
import type { SessionState, VoiceErrorCode } from '../src/types/voice';
import { defined } from './helpers/defined';
import { speechFixture } from './helpers/speech-fixture';

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  readonly sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  constructor() {
    FakeSocket.all.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
  receive(message: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  /** The connection opens and the agent greets with the metadata. */
  greet(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
    this.receive({ type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: {} });
  }
  /** 500 ms of an answer. */
  audio(event_id: number): void {
    this.receive({ type: 'audio', audio_event: { event_id, audio_base_64: btoa('\0'.repeat(16_000)) } });
  }
  drop(code: number): void {
    this.readyState = 3;
    this.onclose?.({ code, reason: '' });
  }
}

/** One question of the browser for the microphone, with its own track. */
interface Request {
  allow: () => void;
  refuse: (error: Error) => void;
  open: boolean;
}

/** The recording side of `mic-worklet.ts`: it obeys the mute and writes its generation on every chunk. */
class FakeWorklet {
  static last: FakeWorklet | null = null;
  private mute: { muted: boolean; generation: number };
  readonly port = {
    onmessage: null as ((event: { data: { generation: number; chunk: Int16Array } }) => void) | null,
    postMessage: (message: unknown): void => {
      if (message !== 'stop') this.mute = message as { muted: boolean; generation: number };
    },
  };
  connect(): void {}
  disconnect(): void {}
  constructor(_ctx: unknown, _name: string, options: { processorOptions: { muted: boolean; generation: number } }) {
    this.mute = options.processorOptions;
    FakeWorklet.last = this;
  }
  speak(): void {
    this.begin()();
  }
  /** A chunk that is recorded now and reaches the page only when the returned function is called. */
  begin(): () => void {
    const { muted, generation } = this.mute;
    return () => {
      if (!muted) this.port.onmessage?.({ data: { generation, chunk: new Int16Array(400) } });
    };
  }
}

let requests: Request[] = [];
/** The visitor has allowed the microphone before, so the browser does not ask. */
let answersAtOnce = true;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

function makeApp() {
  const speech = speechFixture({ onSounding: () => controller.onSounding() });
  const { engine, events } = speech;
  const node = { connect: () => undefined, disconnect: () => undefined };
  const ctx = Object.assign(engine.ctx, {
    state: 'running',
    sampleRate: 48_000,
    destination: {},
    audioWorklet: { addModule: async () => undefined },
    createMediaStreamSource: () => node,
    createGain: () => ({ ...node, gain: { value: 1 } }),
  });
  let host: EmbedBridgeCallbacks = {};
  const controller: ConversationController = new ConversationController({
    backend: new ElevenLabsBackend(() => 'agent'),
    mic: new MicCapture(ctx as never),
    output: speech.output,
    tools: [],
    embedBridge: {
      setCallbacks: (callbacks: EmbedBridgeCallbacks) => (host = callbacks),
      notifyStateChange: () => undefined,
      notifyPhase: () => undefined,
      notifyConversation: () => undefined,
      notifyTranscript: () => undefined,
      notifyError: () => undefined,
    } as never,
    events,
    say: () => undefined,
    hasAvatar: () => true,
    getAgent: () => ({ id: 'agent_test', source: 'settings' }),
  });
  const seen: { state: string; session: SessionState; errors: VoiceErrorCode[]; cuts: string[] } = {
    state: 'idle',
    session: { phase: 'off', turn: 'user', muted: false },
    errors: [],
    cuts: [],
  };
  events.on('voice:state', (state) => (seen.state = state));
  events.on('voice:session', (session) => (seen.session = session));
  events.on('voice:error', (code) => seen.errors.push(code));
  events.on('speech:interruption', (reason) => seen.cuts.push(reason));
  /** Did the agent hear something just now? */
  const heard = (): boolean => {
    const socket = defined(FakeSocket.all.at(-1));
    const before = socket.sent.length;
    FakeWorklet.last?.speak();
    return socket.sent.length > before;
  };
  const click = async (): Promise<void> => {
    if (seen.session.phase === 'off') void controller.start();
    else void controller.stop();
    await flush();
  };
  return { controller, engine, seen, heard, click, host };
}
type App = ReturnType<typeof makeApp>;

const last = (): FakeSocket => defined(FakeSocket.all.at(-1));
const connections = (): number => FakeSocket.all.filter((socket) => socket.readyState <= 1).length;
const openMics = (): number => requests.filter((request) => request.open).length;

function expectOver({ seen, heard }: App): void {
  // At once: nobody is recorded or paid for any more.
  expect(seen.session).toEqual({ phase: 'off', turn: 'user', muted: false });
  expect(openMics()).toBe(0);
  expect(connections()).toBe(0);
  if (FakeSocket.all.length > 0) expect(heard()).toBe(false);
  vi.advanceTimersByTime(600); // the sound that was left is heard to its end
  expect(seen.state).toBe('idle');
  expect(vi.getTimerCount()).toBe(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('AudioWorkletNode', FakeWorklet);
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: () =>
        new Promise((resolve, reject) => {
          const request: Request = {
            open: false,
            allow: () => {
              request.open = true;
              const track = { stop: () => (request.open = false), addEventListener: () => undefined };
              resolve({ getTracks: () => [track], getAudioTracks: () => [track] });
            },
            refuse: reject,
          };
          requests.push(request);
          if (answersAtOnce) request.allow();
        }),
    },
  });
  for (const level of ['warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  FakeSocket.all = [];
  FakeWorklet.last = null;
  requests = [];
  answersAtOnce = true;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the end of a call', () => {
  const loseEveryTime = (): void => {
    for (const pause of [1000, 2000, 4000, 8000, 16_000]) {
      last().drop(1006);
      vi.advanceTimersByTime(pause);
    }
    last().drop(1006);
  };
  const ENDS: Array<{ name: string; end: (app: App) => Promise<void> | void; sockets: number; errors: string[]; cuts: string[] }> = [
    { name: 'the visitor ends it', end: (app) => app.click(), sockets: 1, errors: [], cuts: ['stopped'] },
    { name: 'the agent hangs up', end: () => last().drop(1000), sockets: 1, errors: [], cuts: [] },
    { name: 'the agent rejects it (1008)', end: () => last().drop(1008), sockets: 1, errors: ['rejected'], cuts: ['stopped'] },
    // Nothing sounds any more after 31 s.
    { name: 'the connection is lost and five attempts fail', end: loseEveryTime, sockets: 6, errors: ['unreachable'], cuts: [] },
    {
      name: 'the connection is lost and the next attempt hangs for 35 s',
      end: () => {
        last().drop(1006);
        vi.advanceTimersByTime(34_999);
        expect(connections()).toBe(1);
        vi.advanceTimersByTime(1);
      },
      sockets: 2,
      errors: ['unreachable'],
      cuts: [],
    },
    {
      name: 'the visitor ends it while it waits for a new attempt',
      end: (app) => {
        last().drop(1006);
        return app.click();
      },
      sockets: 1,
      errors: [],
      cuts: ['stopped'],
    },
    {
      name: 'the agent hangs up while the rest of an answer is dropped',
      end: (app) => {
        app.controller.skip();
        last().drop(1000);
      },
      sockets: 1,
      errors: [],
      cuts: ['client_interrupted'],
    },
  ];
  it.each(ENDS)('$name: one end, then a clean new call', async ({ end, sockets, errors, cuts }) => {
    const app = makeApp();
    await app.click();
    last().greet();
    last().audio(1); // an answer has begun
    app.controller.toggleMute();
    expect(app.heard()).toBe(false);

    await end(app);
    expectOver(app);
    expect(app.seen.errors).toEqual(errors);
    expect(app.seen.cuts).toEqual(cuts);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(sockets); // nobody calls the agent again

    await app.click();
    last().greet();
    expect(FakeSocket.all).toHaveLength(sockets + 1);
    expect(connections()).toBe(1);
    expect(openMics()).toBe(1);
    expect(app.seen.session).toEqual({ phase: 'live', turn: 'user', muted: false });
    expect(app.heard()).toBe(true);
    app.engine.playChunk.mockClear();
    last().audio(1); // ids start again, and nothing of the old call is in the way
    expect(app.engine.playChunk).toHaveBeenCalledTimes(1);
  });

  it('after a hang-up the state "idle" waits for the end of the last sentence', async () => {
    const app = makeApp();
    await app.click();
    last().greet();
    last().audio(1);
    last().drop(1000);
    expect([app.seen.session.phase, app.seen.state]).toEqual(['off', 'speaking']);
    vi.advanceTimersByTime(480);
    expect(app.seen.state).toBe('speaking');
    vi.advanceTimersByTime(40);
    expect(app.seen.state).toBe('idle');
  });
});

describe('a start that does not become a call', () => {
  it('the sound cannot be unlocked: no microphone, no connection, one error', async () => {
    const app = makeApp();
    app.engine.unlock.mockRejectedValueOnce(new Error('no sound'));
    await app.click();
    expectOver(app);
    expect(requests).toHaveLength(0);
    expect(FakeSocket.all).toHaveLength(0);
    expect(app.seen.errors).toEqual(['mic-missing']);
  });

  it('the microphone is refused: no connection, one error', async () => {
    answersAtOnce = false;
    const app = makeApp();
    await app.click();
    defined(requests[0]).refuse(Object.assign(new Error('refused'), { name: 'NotAllowedError' }));
    await flush();
    expectOver(app);
    expect(FakeSocket.all).toHaveLength(0);
    expect(app.seen.errors).toEqual(['mic-denied']);
  });

  it('the visitor gives up while the browser asks for the microphone: it is released, no connection', async () => {
    answersAtOnce = false;
    const app = makeApp();
    await app.click();
    await app.click();
    defined(requests[0]).allow();
    await flush();
    expectOver(app);
    expect(FakeSocket.all).toHaveLength(0);
    expect(app.seen.errors).toEqual([]);
  });

  it.each([
    ['the old question is answered first', [0, 1]],
    ['the new question is answered first', [1, 0]],
  ])('Start, cancel, Start while the browser asks, %s: one connection, one microphone', async (_name, order) => {
    answersAtOnce = false;
    const app = makeApp();
    await app.click();
    await app.click();
    await app.click();
    expect(requests).toHaveLength(2);
    for (const n of order) {
      defined(requests[n]).allow();
      await flush();
    }
    expect(requests.map((request) => request.open)).toEqual([false, true]);
    expect(FakeSocket.all).toHaveLength(1);
    last().greet();
    expect(app.heard()).toBe(true);
    expect(app.seen.errors).toEqual([]);
  });

  it('two starts at the same time open one connection', async () => {
    const app = makeApp();
    await Promise.all([app.controller.start(), app.controller.start()]);
    await app.controller.start();
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('an embedding page connects twice and disconnects before the metadata: one connection, and it is closed', async () => {
    const app = makeApp();
    app.host.onConnect?.();
    app.host.onConnect?.();
    await flush();
    expect(FakeSocket.all).toHaveLength(1);
    app.host.onDisconnect?.();
    expectOver(app);
    last().greet(); // too late
    expect(app.seen.session.phase).toBe('off');
    expect(app.seen.errors).toEqual([]);
  });
});

describe('a reconnect inside a call', () => {
  it('sends nothing that was recorded without a connection, also not the chunk that was begun there', async () => {
    const app = makeApp();
    await app.click();
    /** Records a chunk, lets the greeting arrive, delivers the chunk: what reached the agent? */
    const sentAfterGreeting = (): number => {
      const deliver = defined(FakeWorklet.last ?? undefined).begin();
      last().greet();
      const before = last().sent.length;
      deliver();
      return last().sent.length - before;
    };
    expect(sentAfterGreeting()).toBe(0);
    expect(app.heard()).toBe(true);

    last().drop(1006);
    vi.advanceTimersByTime(1000);
    expect(sentAfterGreeting()).toBe(0);
    expect(app.heard()).toBe(true);
  });

  it('replaces the connection, keeps microphone and mute, and starts the event ids again', async () => {
    const app = makeApp();
    await app.click();
    last().greet();
    last().audio(7);
    last().receive({ type: 'interruption', interruption_event: { event_id: 8 } });
    app.controller.toggleMute();
    const lost = last();
    lost.drop(1006);
    vi.advanceTimersByTime(1000);
    last().greet();

    expect(FakeSocket.all).toHaveLength(2);
    expect(connections()).toBe(1);
    expect(openMics()).toBe(1);
    expect(app.seen.session).toEqual({ phase: 'live', turn: 'user', muted: true });
    expect(app.heard()).toBe(false);

    app.engine.playChunk.mockClear();
    lost.audio(9); // the old socket has nothing to say any more
    expect(app.engine.playChunk).not.toHaveBeenCalled();
    last().audio(1);
    expect(app.engine.playChunk).toHaveBeenCalledTimes(1);
  });
});
