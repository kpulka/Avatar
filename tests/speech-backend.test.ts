import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- the assertion types the callback registry that the mock fills in later; without it callbacks is {}
  callbacks: {} as Record<string, (...args: unknown[]) => void>,
  connect: vi.fn(),
  sendUserAudio: vi.fn(),
  micStart: vi.fn<(onChunk: (base64Chunk: string) => void) => Promise<void> | void>(),
  micStop: vi.fn(),
  micSetMuted: vi.fn(),
}));
vi.mock('../src/audio/raw-wss-client', () => ({
  RawWssClient: class {
    connect = captured.connect;
    disconnect = vi.fn();
    sendUserAudio = captured.sendUserAudio;
    setCallbacks = vi.fn((callbacks: typeof captured.callbacks) => {
      captured.callbacks = callbacks;
    });
  },
}));
vi.mock('../src/audio/mic-capture', () => ({
  MicCapture: class {
    start = captured.micStart;
    stop = captured.micStop;
    setDeviceId = vi.fn();
    setMuted = captured.micSetMuted;
  },
}));

import { ElevenAgentsSpeechBackend } from '../src/audio/speech-backend';
import { defined } from './helpers/defined';

function makeBackend() {
  const engine = {
    ctx: {},
    unlock: vi.fn(),
    getEpoch: vi.fn(() => 0),
    playChunk: vi.fn((_pcm: Uint8Array, _sampleRate: number, _epoch: number) => 1.25),
    hasPendingAudio: vi.fn(() => false),
    getTailTime: vi.fn(() => 0),
    hardStop: vi.fn(),
  };
  const backend = new ElevenAgentsSpeechBackend(engine as never, () => 'agent_test');
  backend.onAudioChunk = vi.fn();
  return { backend, engine };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ElevenAgentsSpeechBackend sample rates', () => {
  it('demo speech reports its real 44100 Hz sample rate', () => {
    vi.useFakeTimers();
    const { backend, engine } = makeBackend();
    backend.triggerDemoSpeech('Hi');
    const call = defined(vi.mocked(backend.onAudioChunk).mock.calls[0]);
    expect(call[0].byteLength).toBe(Math.floor(44100 * 2.4) * 2);
    expect(call[4]).toBe(44100);
    expect(engine.playChunk).toHaveBeenCalledWith(expect.anything(), 44100, 0);
    vi.runAllTimers();
  });

  it('live chunks report the negotiated agent rate', () => {
    const { backend, engine } = makeBackend();
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_24000' });
    defined(captured.callbacks.onAudioChunk)({
      audio_base_64: btoa('\0'.repeat(960)),
      alignment: {
        chars: ['a'],
        char_start_times_ms: [0],
        char_durations_ms: [20],
      },
    });
    expect(backend.onAudioChunk).toHaveBeenCalledWith(expect.anything(), expect.anything(), 0, 1.25, 24000);
    expect(engine.playChunk).toHaveBeenCalledWith(expect.anything(), 24000, 0);
  });

  it('times that cover the chunk reach the face as the server sent them, also when the sound starts with silence', () => {
    const { backend } = makeBackend();
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_16000' });
    // 1 s of audio: 300 ms silence, then a loud tone
    const int16 = new Int16Array(16000);
    for (let i = 4800; i < 16000; i++) int16[i] = 8000;
    let binary = '';
    new Uint8Array(int16.buffer).forEach((b) => {
      binary += String.fromCharCode(b);
    });
    defined(captured.callbacks.onAudioChunk)({
      audio_base_64: btoa(binary),
      alignment: {
        chars: [' ', 'h', 'e', 'y', '!'],
        char_start_times_ms: [0, 300, 500, 700, 900],
        char_durations_ms: [300, 200, 200, 200, 100],
      },
    });
    const alignment = vi.mocked(backend.onAudioChunk).mock.calls.at(-1)![1];
    expect(alignment.source).toBe('elevenlabs');
    expect(alignment.char_start_times_ms).toEqual([0, 300, 500, 700, 900]);
    expect(alignment.char_durations_ms).toEqual([300, 200, 200, 200, 100]);
  });

  it('malformed alignment falls back to the energy alignment', () => {
    const { backend } = makeBackend();
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_16000' });
    defined(captured.callbacks.onAudioChunk)({
      audio_base_64: btoa('\0'.repeat(3200)),
      alignment: {
        chars: ['a', 'b'],
        char_start_times_ms: [0],
        char_durations_ms: [20],
      },
    });
    expect(vi.mocked(backend.onAudioChunk).mock.calls.at(-1)![1].source).toBe('energy-fallback');
  });

  it('a pcm_0 metadata format is ignored (a zero sample rate would break the analysis)', () => {
    const { backend } = makeBackend();
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_0' });
    expect(backend.getOutputSampleRate()).toBe(16000);
  });

  it('recognises pcm_22050 and pcm_8000', () => {
    const { backend } = makeBackend();
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_22050' });
    expect(backend.getOutputSampleRate()).toBe(22050);
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_8000' });
    expect(backend.getOutputSampleRate()).toBe(8000);
  });

  it('warns on unsupported formats and keeps the previous rate', () => {
    const { backend } = makeBackend();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    defined(captured.callbacks.onMetadata)({ outputFormat: 'mp3_44100' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('unsupported'));
    expect(backend.getOutputSampleRate()).toBe(16000);
  });

  it('decodes mu-law (ulaw_8000, telephone agents) before it plays, and returns to PCM with the next agent', () => {
    const { backend, engine } = makeBackend();
    const samples = (): number[] => {
      const pcm = defined(engine.playChunk.mock.calls.at(-1))[0];
      return [...new Int16Array(pcm.slice().buffer)];
    };
    defined(captured.callbacks.onMetadata)({ outputFormat: 'ulaw_8000' });
    expect(backend.getOutputSampleRate()).toBe(8000);
    defined(captured.callbacks.onAudioChunk)({ audio_base_64: btoa('\x00\x80\xff\x7f') });
    expect(samples()).toEqual([-32124, 32124, 0, 0]);
    expect(engine.playChunk).toHaveBeenLastCalledWith(expect.anything(), 8000, 0);
    expect(backend.onAudioChunk).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 0, 1.25, 8000);

    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_16000' });
    defined(captured.callbacks.onAudioChunk)({ audio_base_64: btoa('\x01\x00\x02\x00') });
    expect(samples()).toEqual([1, 2]);
    expect(engine.playChunk).toHaveBeenLastCalledWith(expect.anything(), 16000, 0);
  });

  it('warns once when the agent expects another microphone format than 16 kHz PCM', () => {
    makeBackend();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_16000', inputFormat: 'pcm_16000' });
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_16000' });
    expect(warn).not.toHaveBeenCalled();
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_16000', inputFormat: 'ulaw_8000' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ulaw_8000'));
  });
});

/** The table "Which audio is dropped" in docs/2, row by row. */
describe('dropping audio of an answer that must not be heard', () => {
  function call() {
    const { backend, engine } = makeBackend();
    const states: string[] = [];
    const interruptions: string[] = [];
    backend.onStateChange = (state) => void states.push(state);
    backend.onInterruption = (reason) => void interruptions.push(reason);
    const on = (name: string) => defined(captured.callbacks[name], name);
    /** One chunk with `name` samples, so that `played()` can tell which chunks were heard. */
    const audio = (name: number, event_id?: number, extra: Record<string, unknown> = {}): void =>
      on('onAudioChunk')({ audio_base_64: btoa('\0\0'.repeat(name)), event_id, ...extra });
    const last = { is_final: true };
    const played = (): number[] => {
      // Sound and mouth get the same chunks.
      expect(backend.onAudioChunk).toHaveBeenCalledTimes(engine.playChunk.mock.calls.length);
      return engine.playChunk.mock.calls.map(([pcm]) => pcm.byteLength / 2);
    };
    on('onMetadata')({ outputFormat: 'pcm_16000', inputFormat: 'pcm_16000' });
    return { backend, engine, states, interruptions, on, audio, last, played, skip: () => backend.triggerInterruption() };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    captured.connect.mockClear();
    captured.micStop.mockClear();
  });

  it('metadata: ids start again with each conversation', () => {
    const { on, audio, played } = call();
    on('onInterruption')(12);
    audio(1, 3);
    expect(played()).toEqual([]);
    on('onMetadata')({ outputFormat: 'pcm_16000' });
    audio(2, 3);
    expect(played()).toEqual([2]);
  });

  it('metadata: a new conversation ends a skip, the answer that it dropped will never go on', () => {
    const { on, audio, played, skip } = call();
    audio(1, 5);
    skip();
    on('onMetadata')({ outputFormat: 'pcm_16000' });
    expect(vi.getTimerCount()).toBe(0);
    audio(2, 1);
    expect(played()).toEqual([1, 2]);
  });

  it('a lower event id is dropped, an equal id is live, a missing id is live', () => {
    const { on, audio, played, states } = call();
    on('onInterruption')(12);
    states.length = 0;
    audio(1, 11);
    expect(played()).toEqual([]);
    expect(states).toEqual([]); // not even "speaking"
    audio(2, 12);
    audio(3, 13);
    audio(4);
    expect(played()).toEqual([2, 3, 4]);
  });

  it('a late last chunk of the interrupted answer does not end a skip of the next answer', () => {
    const { on, audio, last, played, skip } = call();
    on('onInterruption')(12);
    audio(1, 13);
    skip();
    audio(2, 11, last);
    audio(3, 14);
    expect(played()).toEqual([1]);
  });

  it('during a skip everything is dropped until the last chunk of the answer', () => {
    const { audio, last, played, skip, states } = call();
    audio(1, 10);
    skip();
    states.length = 0;
    audio(2, 10);
    audio(3, 11);
    audio(4, 12, last);
    expect(played()).toEqual([1]);
    expect(states).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    audio(5, 13);
    expect(played()).toEqual([1, 5]);
  });

  it('during a skip every chunk starts the 2 s without a chunk again', () => {
    const { audio, played, skip } = call();
    audio(1, 10);
    skip();
    vi.advanceTimersByTime(1999);
    audio(2, 10);
    vi.advanceTimersByTime(1999);
    audio(3, 10);
    expect(played()).toEqual([1]);
    vi.advanceTimersByTime(2000);
    audio(4, 20);
    expect(played()).toEqual([1, 4]);
  });

  it('when the last chunk is already here, the button drops nothing and the next answer plays at once', () => {
    const { audio, engine, last, played, skip } = call();
    audio(1, 10);
    audio(2, 10, last);
    skip();
    expect(engine.hardStop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    audio(3, 11);
    expect(played()).toEqual([1, 2, 3]);
  });

  it.each([
    ['without the field', {}],
    ['with an empty text', { audio_base_64: '' }],
  ])('a chunk without samples, %s: never played, never "speaking", only its is_final counts', (_name, empty) => {
    const { on, played, audio, skip, states } = call();
    // In a skip the empty last chunk ends it: the next answer plays.
    audio(1, 10);
    skip();
    states.length = 0;
    on('onAudioChunk')({ ...empty, event_id: 10, is_final: true });
    expect(states).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    audio(2, 11);
    expect(played()).toEqual([1, 2]);

    // Outside a skip it closes the answer, so the button has nothing left to drop.
    on('onAudioChunk')({ ...empty, event_id: 11, is_final: true });
    skip();
    audio(3, 12);
    expect(played()).toEqual([1, 2, 3]);

    // Not the last one: no effect at all, also not on a running skip.
    skip();
    vi.advanceTimersByTime(1500);
    states.length = 0;
    on('onAudioChunk')({ ...empty, event_id: 12 });
    expect(states).toEqual([]);
    vi.advanceTimersByTime(500);
    audio(4, 13);
    expect(played()).toEqual([1, 2, 3, 4]);
  });

  it('an interruption by the server stops the sound and moves the first valid id only upwards', () => {
    const { on, audio, engine, played, states, interruptions } = call();
    audio(1, 10);
    states.length = 0;
    on('onInterruption')(12);
    expect(engine.hardStop).toHaveBeenCalledTimes(1);
    expect(interruptions).toEqual(['user_interrupted']);
    expect(states).toEqual(['listening']);
    on('onInterruption')(5);
    audio(2, 11);
    expect(played()).toEqual([1]);
  });

  it('an interruption by the server ends a skip, and from there its id decides', () => {
    const { on, audio, played, skip } = call();
    audio(1, 10);
    skip();
    on('onInterruption')(12);
    expect(vi.getTimerCount()).toBe(0);
    audio(2, 11);
    audio(3, 13);
    expect(played()).toEqual([1, 3]);
  });

  it.each([
    ['agent_response_complete', 'onReplyDone', []],
    ['user_transcript', 'onUserTranscript', ['Next question']],
  ])('%s ends a skip', (_name, callback, args) => {
    const { on, audio, played, skip } = call();
    audio(1, 10);
    skip();
    audio(2, 10);
    on(callback)(...args);
    expect(vi.getTimerCount()).toBe(0);
    audio(3, 10);
    expect(played()).toEqual([1, 3]);
  });

  it('user_transcript is reported as before', () => {
    const { backend, on, states } = call();
    const texts: string[] = [];
    backend.onUserTranscript = (text) => void texts.push(text);
    on('onUserTranscript')('Next question');
    expect(texts).toEqual(['Next question']);
    expect(states).toEqual(['thinking']);
  });

  it('agent_response has no effect on a skip: the text of the skipped answer can arrive late', () => {
    const { backend, on, audio, played, skip } = call();
    const texts: string[] = [];
    backend.onAgentResponse = (text) => void texts.push(text);
    audio(1, 10);
    skip();
    on('onAgentResponse')('A long answer.');
    audio(2, 10);
    expect(played()).toEqual([1]);
    expect(texts).toEqual(['A long answer.']);
  });

  it('the button stops the sound, reports the reason, and a second click goes on dropping', () => {
    const { backend, engine, audio, played, states, interruptions } = call();
    audio(1, 10);
    states.length = 0;
    backend.triggerInterruption('client_interrupted');
    vi.advanceTimersByTime(1500);
    backend.triggerInterruption('client_interrupted');
    expect(engine.hardStop).toHaveBeenCalledTimes(2);
    expect(interruptions).toEqual(['client_interrupted', 'client_interrupted']);
    expect(states).toEqual(['listening', 'listening']);
    vi.advanceTimersByTime(1500); // 3 s after the first click, 1.5 s after the second
    audio(2, 10);
    expect(played()).toEqual([1]);
  });

  it('stop() leaves no timer behind', async () => {
    const { backend, audio, skip } = call();
    await backend.start();
    audio(1, 10);
    skip();
    expect(vi.getTimerCount()).toBe(1);
    await backend.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the agent hangs up: the microphone is released, the last sentence is heard to its end', async () => {
    const { backend, engine, on, audio, played, skip, states } = call();
    await backend.start();
    audio(1, 10);
    states.length = 0;
    on('onEnded')();
    expect(backend.getIsRunning()).toBe(false);
    expect(captured.micStop).toHaveBeenCalledTimes(1);
    expect(engine.hardStop).not.toHaveBeenCalled();
    expect(states).toEqual(['idle']);

    // The next call opens one more connection and nothing of the old one is left in its way.
    await backend.start();
    expect(captured.connect).toHaveBeenCalledTimes(2);
    audio(2, 1);
    skip();
    on('onEnded')();
    expect(vi.getTimerCount()).toBe(0);
    expect(played()).toEqual([1, 2]);
  });
});

describe('demo phrase', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('its end is the end of nothing when a call is running: the microphone is open, so the state is not "idle"', async () => {
    const { backend } = makeBackend();
    let state = '';
    backend.onStateChange = (next) => void (state = next);
    backend.triggerDemoSpeech('Hello');
    await backend.start(); // the visitor starts a call while the phrase is still heard
    vi.advanceTimersByTime(3000);
    expect(state).toBe('listening');
    backend.triggerDemoSpeech('Hello');
    expect(state).toBe('speaking');
    vi.advanceTimersByTime(3000);
    expect(state).toBe('listening');

    await backend.stop();
    backend.triggerDemoSpeech('Hello');
    vi.advanceTimersByTime(3000);
    expect(state).toBe('idle');
  });
});

describe('mute', () => {
  const speak = (): void => defined(captured.micStart.mock.lastCall)[0]('AAAA');

  beforeEach(() => {
    captured.sendUserAudio.mockClear();
  });

  it('every call starts with the microphone on', async () => {
    const { backend } = makeBackend();
    await backend.start();
    speak();
    expect(captured.sendUserAudio).toHaveBeenCalledTimes(1);
    backend.setMuted(true);
    speak();
    expect(captured.sendUserAudio).toHaveBeenCalledTimes(1);
    await backend.stop();

    const started = backend.start();
    expect(backend.getIsMuted()).toBe(false); // before the first await, together with the event of the controller
    await started;
    speak();
    expect(captured.sendUserAudio).toHaveBeenCalledTimes(2);
  });

  it('tells the microphone, also when the mute is set before the microphone is started', async () => {
    const { backend, engine } = makeBackend();
    captured.micSetMuted.mockClear();
    captured.micStart.mockClear();
    let unlocked = (): void => undefined;
    engine.unlock.mockImplementationOnce(() => new Promise<void>((done) => (unlocked = done)));
    const started = backend.start();
    backend.setMuted(true);
    captured.micSetMuted.mockClear();
    unlocked();
    await started;
    // after start(), which begins unmuted
    expect(captured.micSetMuted.mock.calls).toEqual([[true]]);
    expect(defined(captured.micSetMuted.mock.invocationCallOrder[0])).toBeGreaterThan(
      defined(captured.micStart.mock.invocationCallOrder[0])
    );
    backend.setMuted(false);
    expect(captured.micSetMuted).toHaveBeenLastCalledWith(false);
  });

  it('a reconnect inside a call keeps the mute', async () => {
    const { backend } = makeBackend();
    await backend.start();
    backend.setMuted(true);
    defined(captured.callbacks.onStateChange)('reconnecting');
    defined(captured.callbacks.onStateChange)('connected');
    defined(captured.callbacks.onMetadata)({ outputFormat: 'pcm_16000' });
    speak();
    expect(backend.getIsMuted()).toBe(true);
    expect(captured.sendUserAudio).not.toHaveBeenCalled();
  });
});

describe('microphone access', () => {
  it('fails before opening a socket when access is denied', async () => {
    captured.connect.mockClear();
    captured.micStart.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    const { backend } = makeBackend();
    backend.onStateChange = vi.fn();
    await expect(backend.start()).rejects.toMatchObject({ reason: 'denied' });
    expect(captured.connect).not.toHaveBeenCalled();
    expect(backend.onStateChange).toHaveBeenLastCalledWith('idle');
    expect(backend.getIsRunning()).toBe(false);
  });
});

describe('concurrent startup', () => {
  it('coalesces starts and cancels a pending microphone start on stop', async () => {
    captured.connect.mockClear();
    captured.micStop.mockClear();
    let resolveMic!: () => void;
    captured.micStart.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveMic = resolve;
        })
    );
    const { backend } = makeBackend();
    const first = backend.start();
    const second = backend.start();
    expect(first).toBe(second);
    await Promise.resolve();
    await backend.stop();
    resolveMic();
    await first;
    expect(captured.connect).not.toHaveBeenCalled();
    expect(captured.micStop).toHaveBeenCalledTimes(1);
    expect(backend.getIsRunning()).toBe(false);
  });
});
