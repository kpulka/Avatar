/**
 * Every way in which a call starts and ends, through the real socket client, backend and controller.
 * Each connection is a conversation that somebody pays for, so these tests count sockets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppEvents } from '../src/app/app-types';
import { TypedEventBus } from '../src/app/events';
import { ElevenAgentsSpeechBackend } from '../src/audio/speech-backend';
import { ConversationController } from '../src/features/conversation-controller';
import { SpeechOutput } from '../src/features/speech-output';
import { defined } from './helpers/defined';

const mic = vi.hoisted(() => ({
  open: false,
  /** Resolves when the visitor answers the prompt of the browser. */
  prompt: Promise.resolve(),
  speak: (_base64: string): void => undefined,
}));
vi.mock('../src/audio/mic-capture', () => ({
  MicCapture: class {
    async start(onChunk: (base64: string) => void) {
      await mic.prompt;
      mic.open = true;
      mic.speak = onChunk;
    }
    setMuted() {}
    stop() {
      mic.open = false;
    }
  },
}));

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
  audio(event_id: number): void {
    this.receive({ type: 'audio', audio_event: { event_id, audio_base_64: 'AAAA' } });
  }
  drop(code: number): void {
    this.readyState = 3;
    this.onclose?.({ code, reason: '' });
  }
}

function makeApp() {
  const events = new TypedEventBus<AppEvents>();
  const engine = {
    ctx: { currentTime: 0 },
    unlock: vi.fn(async () => undefined),
    getEpoch: () => 0,
    getTailTime: () => 0,
    hasPendingAudio: () => false,
    hardStop: vi.fn(),
    playChunk: vi.fn(() => 0),
  };
  const controller = new ConversationController({
    speechBackend: new ElevenAgentsSpeechBackend(engine as never, () => 'agent'),
    output: new SpeechOutput({ engine: engine as never, face: () => null, events }),
    embedBridge: { setCallbacks: () => undefined, notifyStateChange: () => undefined, notifyTranscript: () => undefined } as never,
    events,
    say: () => undefined,
  });
  const seen = { state: 'idle', muted: false, errors: 0 };
  events.on('voice:state', (state) => (seen.state = state));
  events.on('voice:muted', (muted) => (seen.muted = muted));
  events.on('voice:error', () => seen.errors++);
  /** Did the agent hear something just now? */
  const heard = (): boolean => {
    const socket = defined(FakeSocket.all.at(-1));
    const before = socket.sent.length;
    mic.speak('AAAA');
    return socket.sent.length > before;
  };
  return { controller, engine, seen, heard, click: () => controller.toggle() };
}
type App = ReturnType<typeof makeApp>;

const last = (): FakeSocket => defined(FakeSocket.all.at(-1));
const connections = (): number => FakeSocket.all.filter((socket) => socket.readyState <= 1).length;

function expectOver({ controller, seen, heard }: App): void {
  expect(controller.isRunning()).toBe(false);
  expect(seen.state).toBe('idle');
  expect(mic.open).toBe(false);
  expect(connections()).toBe(0);
  vi.advanceTimersByTime(10); // the sound that was left is heard to its end
  expect(vi.getTimerCount()).toBe(0);
  if (FakeSocket.all.length > 0) expect(heard()).toBe(false);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('WebSocket', FakeSocket);
  FakeSocket.all = [];
  mic.open = false;
  mic.prompt = Promise.resolve();
  mic.speak = () => undefined;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the end of a call', () => {
  const loseEveryTime = (): void => {
    for (let i = 0; i < 6; i++) {
      last().drop(1006);
      vi.advanceTimersByTime(16_000);
    }
  };
  const ENDS: Array<{ name: string; end: (app: App) => Promise<void> | void; sockets: number; errors: number; soundStops: boolean }> = [
    { name: 'the visitor ends it', end: (app) => app.click(), sockets: 1, errors: 0, soundStops: true },
    { name: 'the agent hangs up', end: () => last().drop(1000), sockets: 1, errors: 0, soundStops: false },
    { name: 'the agent rejects it (1008)', end: () => last().drop(1008), sockets: 1, errors: 1, soundStops: true },
    { name: 'the connection is lost and five attempts fail', end: loseEveryTime, sockets: 6, errors: 1, soundStops: true },
    {
      name: 'the visitor ends it while it waits for a new attempt',
      end: (app) => {
        last().drop(1006);
        return app.click();
      },
      sockets: 1,
      errors: 0,
      soundStops: true,
    },
    {
      name: 'the agent hangs up while the rest of an answer is dropped',
      end: (app) => {
        app.controller.interrupt();
        app.engine.hardStop.mockClear();
        last().drop(1000);
      },
      sockets: 1,
      errors: 0,
      soundStops: false,
    },
  ];
  it.each(ENDS)('$name: one end, then a clean new call', async ({ end, sockets, errors, soundStops }) => {
    const app = makeApp();
    await app.click();
    last().greet();
    last().audio(1); // an answer has begun
    app.controller.toggleMute();
    expect(app.heard()).toBe(false);

    await end(app);
    expectOver(app);
    expect(app.seen.errors).toBe(errors);
    expect(app.engine.hardStop.mock.calls.length > 0).toBe(soundStops);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(sockets); // nobody calls the agent again

    await app.click();
    last().greet();
    expect(FakeSocket.all).toHaveLength(sockets + 1);
    expect(connections()).toBe(1);
    expect(mic.open).toBe(true);
    expect(app.seen.muted).toBe(false);
    expect(app.heard()).toBe(true);
    app.engine.playChunk.mockClear();
    last().audio(1); // ids start again, and nothing of the old call is in the way
    expect(app.engine.playChunk).toHaveBeenCalledTimes(1);
  });
});

describe('a start that does not become a call', () => {
  it('the sound cannot be unlocked: no microphone, no connection, one error', async () => {
    const app = makeApp();
    app.engine.unlock.mockRejectedValueOnce(new Error('no sound'));
    await app.click();
    expectOver(app);
    expect(FakeSocket.all).toHaveLength(0);
    expect(app.seen.errors).toBe(1);
  });

  it('the microphone is refused: no connection, one error', async () => {
    const app = makeApp();
    mic.prompt = Promise.reject(new Error('refused'));
    await app.click();
    expectOver(app);
    expect(FakeSocket.all).toHaveLength(0);
    expect(app.seen.errors).toBe(1);
  });

  it('the visitor gives up while the browser asks for the microphone: it is released, no connection', async () => {
    const app = makeApp();
    let allow = (): void => undefined;
    mic.prompt = new Promise((resolve) => (allow = resolve));
    const start = app.click();
    await app.click();
    allow();
    await start;
    expectOver(app);
    expect(FakeSocket.all).toHaveLength(0);
    expect(app.seen.errors).toBe(0);
  });

  it('two starts at the same time open one connection', async () => {
    const app = makeApp();
    await Promise.all([app.controller.start(), app.controller.start()]);
    await app.controller.start();
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe('a reconnect inside a call', () => {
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
    expect(mic.open).toBe(true);
    expect(app.controller.isMuted()).toBe(true);
    expect(app.heard()).toBe(false);

    app.engine.playChunk.mockClear();
    lost.audio(9); // the old socket has nothing to say any more
    expect(app.engine.playChunk).not.toHaveBeenCalled();
    last().audio(1);
    expect(app.engine.playChunk).toHaveBeenCalledTimes(1);
  });
});
