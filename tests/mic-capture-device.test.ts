import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { buildAudioConstraints, micErrorCode, MicCapture } from '../src/audio/mic-capture';
import { defined } from './helpers/defined';

describe('MicCapture — device selection (F11)', () => {
  it('buildAudioConstraints without deviceId does not force a device', () => {
    const constraints = buildAudioConstraints(null);
    expect('deviceId' in constraints).toBe(false);
    expect(constraints.channelCount).toBe(1);
    expect(constraints.echoCancellation).toBe(true);
  });

  it('buildAudioConstraints with deviceId uses exact', () => {
    const constraints = buildAudioConstraints('mic-42');
    expect(constraints.deviceId).toEqual({ exact: 'mic-42' });
  });

  it('setDeviceId normalizes an empty string to null', () => {
    const capture = new MicCapture();
    capture.setDeviceId('  ');
    expect(capture.getDeviceId()).toBeNull();
    capture.setDeviceId('mic-7');
    expect(capture.getDeviceId()).toBe('mic-7');
  });

  it('listDevices returns only audioinput, with a label fallback', async () => {
    vi.stubGlobal('navigator', {
      mediaDevices: {
        enumerateDevices: async () => [
          { kind: 'audioinput', deviceId: 'mic1', label: '' },
          { kind: 'audioinput', deviceId: 'mic2', label: 'Yeti' },
          { kind: 'videoinput', deviceId: 'cam', label: 'Camera' },
        ],
      },
    });

    const capture = new MicCapture();
    const devices = await capture.listDevices();
    expect(devices).toEqual([
      { id: 'mic1', label: 'Microphone' },
      { id: 'mic2', label: 'Yeti' },
    ]);

    vi.unstubAllGlobals();
  });

  it('listDevices returns an empty list without the API (graceful degrade)', async () => {
    vi.stubGlobal('navigator', { mediaDevices: undefined });
    const capture = new MicCapture();
    await expect(capture.listDevices()).resolves.toEqual([]);
    vi.unstubAllGlobals();
  });
});

// ---------------------------------------------------------------- a browser with a microphone

/** An audio node that knows whether it is connected. */
class FakeNode {
  connected = false;
  readonly connect = vi.fn((_to: unknown): void => {
    this.connected = true;
  });
  readonly disconnect = vi.fn((): void => {
    this.connected = false;
  });
}

class FakeWorkletNode extends FakeNode {
  onprocessorerror: (() => void) | null = null;
  readonly port = {
    onmessage: null as ((event: { data: { generation: number; chunk: Int16Array } }) => void) | null,
    postMessage: vi.fn(),
  };
  options?: { processorOptions?: { muted: boolean; generation: number } };
}

class FakeTrack extends EventTarget {
  open = true;
  readonly stop = vi.fn((): void => {
    this.open = false; // our own stop sends no event
  });
  /** What the browser does when the device is unplugged or the permission is taken back. */
  disappear(): void {
    this.open = false;
    this.dispatchEvent(new Event('ended'));
  }
}

const named = (name: string): Error => Object.assign(new Error(`${name} (test)`), { name });
const broken = (): never => {
  throw named('InvalidStateError');
};
/** Lets everything run that does not wait for an answer of the browser. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

interface Pause {
  go: () => void;
  fail: (error: Error) => void;
}

/** A step of the browser that takes time. `hold()` makes the next call wait for `go` or `fail`. */
function step<A extends unknown[], R>(work: (...args: A) => R): Mock<(...args: A) => Promise<R>> & { hold: () => Pause } {
  const waiting: Array<Promise<void>> = [];
  const mock = vi.fn(async (...args: A): Promise<R> => {
    await waiting.shift();
    return work(...args);
  });
  const hold = (): Pause => {
    let pause: Pause | undefined;
    waiting.push(new Promise((go, fail) => (pause = { go, fail })));
    return defined(pause);
  };
  return Object.assign(mock, { hold });
}

/** A browser with a microphone and a capture in it. It remembers everything that was opened. */
function setup() {
  const tracks: FakeTrack[] = [];
  const nodes: FakeNode[] = [];
  const worklets: FakeWorkletNode[] = [];
  const keep = <T extends FakeNode>(node: T): T => {
    nodes.push(node);
    return node;
  };
  const getUserMedia = step((_constraints: MediaStreamConstraints) => {
    const track = new FakeTrack();
    tracks.push(track);
    return { getTracks: () => [track], getAudioTracks: () => [track] };
  });
  const ctx = {
    state: 'suspended',
    destination: new FakeNode(),
    resume: step(() => undefined),
    audioWorklet: { addModule: step((_url: string) => undefined) },
    createMediaStreamSource: vi.fn((stream: { getTracks: () => FakeTrack[] }) => keep(Object.assign(new FakeNode(), { stream }))),
    createGain: vi.fn(() => keep(Object.assign(new FakeNode(), { gain: { value: 1 } }))),
  };
  const createWorkletNode = vi.fn((_ctx: unknown, _name: string, options?: FakeWorkletNode['options']): FakeWorkletNode => {
    const node = keep(new FakeWorkletNode());
    node.options = options;
    worklets.push(node);
    return node;
  });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      constructor(context: unknown, name: string, options?: FakeWorkletNode['options']) {
        return createWorkletNode(context, name, options);
      }
    }
  );
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const capture = new MicCapture(ctx as unknown as AudioContext);
  const onLost = vi.fn();
  capture.onLost = onLost;

  const devicesAsked = (): unknown[] =>
    getUserMedia.mock.calls.map(([constraints]) => (constraints.audio as MediaTrackConstraints).deviceId);
  const openTracks = (): FakeTrack[] => tracks.filter((track) => track.open);
  const connected = (): FakeNode[] => nodes.filter((node) => node.connected);

  /** No recording light, no node left in the graph, every processor told to end. */
  const expectReleased = (): void => {
    expect(capture.getIsRunning()).toBe(false);
    expect(openTracks(), 'open microphones').toHaveLength(0);
    expect(connected(), 'connected nodes').toHaveLength(0);
    for (const { port } of worklets) {
      expect(port.postMessage.mock.calls).toEqual([['stop']]);
      expect(port.onmessage).toBeNull();
    }
  };
  /** Exactly one microphone is open, it is the connected one, and only `onChunk` hears it. */
  const expectOneRuns = (onChunk: Mock): void => {
    expect(capture.getIsRunning()).toBe(true);
    expect(openTracks(), 'open microphones').toHaveLength(1);
    const [source, ...rest] = connected() as Array<FakeNode & { stream?: { getTracks: () => FakeTrack[] } }>;
    expect(source?.stream?.getTracks()).toEqual(openTracks());
    expect(rest, 'connected nodes behind the source').toHaveLength(2);
    onChunk.mockClear();
    const chunk = new Int16Array([1, -2, 3]);
    for (const { port } of worklets) port.onmessage?.({ data: { generation: 0, chunk } });
    expect(onChunk.mock.calls).toEqual([[chunk]]);
  };
  return {
    capture,
    onLost,
    warn,
    ctx,
    getUserMedia,
    createWorkletNode,
    tracks,
    nodes,
    worklets,
    keep,
    devicesAsked,
    expectReleased,
    expectOneRuns,
  };
}

type Setup = ReturnType<typeof setup>;

// ---------------------------------------------------------------- the tests

describe('micErrorCode', () => {
  it.each([
    ['NotAllowedError', 'mic-denied'],
    ['SecurityError', 'mic-denied'],
    ['NotFoundError', 'mic-missing'],
    ['NotReadableError', 'mic-missing'],
  ])('%s: %s', (name, code) => expect(micErrorCode(named(name))).toBe(code));
  it('something that is not an error: mic-missing', () => expect(micErrorCode(null)).toBe('mic-missing'));
});

describe('MicCapture — capture', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('hands the chunks of the worklet on as they are, and after stop() nothing', async () => {
    const s = setup();
    const onChunk = vi.fn();
    await s.capture.start(onChunk);
    s.expectOneRuns(onChunk);

    onChunk.mockClear();
    const { port } = defined(s.worklets[0]);
    s.capture.stop();
    port.onmessage?.({ data: { generation: 0, chunk: new Int16Array([1]) } });
    expect(onChunk).not.toHaveBeenCalled();
    s.expectReleased();
    s.capture.stop(); // once more changes nothing
    s.expectReleased();
  });

  it('tells the worklet about a mute and drops the chunks of another time', async () => {
    const s = setup();
    const onChunk = vi.fn();
    await s.capture.start(onChunk);
    const { port } = defined(s.worklets[0]);
    const arrive = (generation: number): void => port.onmessage?.({ data: { generation, chunk: new Int16Array([1]) } });

    s.capture.setMuted(true);
    arrive(0); // was waiting in the queue of a busy page
    s.capture.setMuted(false);
    arrive(0);
    arrive(1); // recorded before the worklet heard of the unmute
    expect(onChunk).not.toHaveBeenCalled();
    arrive(2);
    expect(onChunk).toHaveBeenCalledTimes(1);
    expect(port.postMessage.mock.calls).toEqual([[{ muted: true, generation: 1 }], [{ muted: false, generation: 2 }]]);
  });

  it('a mute survives a new microphone; a new start() by the app begins unmuted', async () => {
    const s = setup();
    await s.capture.start(vi.fn());
    s.capture.setMuted(true);
    defined(s.tracks[0]).disappear();
    await settle();
    expect(defined(s.worklets[1]).options?.processorOptions).toEqual({ muted: true, generation: 1 });

    s.capture.stop();
    await s.capture.start(vi.fn());
    expect(defined(s.worklets[2]).options?.processorOptions).toEqual({ muted: false, generation: 1 });
  });

  it('a mute that is set while the microphone is being opened reaches the worklet', async () => {
    const s = setup();
    const waiting = s.getUserMedia.hold();
    const started = s.capture.start(vi.fn());
    await settle();
    s.capture.setMuted(true);
    waiting.go();
    await started;
    expect(defined(s.worklets[0]).options?.processorOptions).toEqual({ muted: true, generation: 1 });
  });

  it('nobody hears the microphone: only a gain of 0 leads to the speakers', async () => {
    const s = setup();
    await s.capture.start(vi.fn());
    const [source, worklet, silent] = s.nodes.map((node) => node);
    expect(source?.connect.mock.calls).toEqual([[worklet]]);
    expect(worklet?.connect.mock.calls).toEqual([[silent]]);
    expect(silent?.connect.mock.calls).toEqual([[s.ctx.destination]]);
    expect(silent).toHaveProperty('gain.value', 0);
  });

  it('a second start() while the microphone runs does not open another one', async () => {
    const s = setup();
    await s.capture.start(vi.fn());
    await s.capture.start(vi.fn());
    expect(s.getUserMedia).toHaveBeenCalledTimes(1);
  });

  describe('a start that fails leaves nothing open', () => {
    // The number says how often the browser was asked for the microphone, and how many it opened.
    it.each<[string, (s: Setup) => unknown, number, number]>([
      ['the sound cannot be unlocked', (s) => s.ctx.resume.mockImplementationOnce(broken), 0, 0],
      ['the worklet cannot be loaded', (s) => s.ctx.audioWorklet.addModule.mockImplementationOnce(broken), 0, 0],
      ['the browser gives no microphone', (s) => s.getUserMedia.mockImplementationOnce(broken), 1, 0],
      ['the source cannot be built', (s) => s.ctx.createMediaStreamSource.mockImplementationOnce(broken), 1, 1],
      ['the worklet node cannot be built', (s) => s.createWorkletNode.mockImplementationOnce(broken), 1, 1],
      ['the gain cannot be built', (s) => s.ctx.createGain.mockImplementationOnce(broken), 1, 1],
      [
        'the last connection fails',
        (s) =>
          s.ctx.createGain.mockImplementationOnce(() => {
            const node = s.keep(Object.assign(new FakeNode(), { gain: { value: 1 } }));
            node.connect.mockImplementationOnce(broken);
            return node;
          }),
        1,
        1,
      ],
    ])('%s', async (_title, breakIt, asked, opened) => {
      const s = setup();
      breakIt(s);
      await expect(s.capture.start(vi.fn())).rejects.toThrow('InvalidStateError');
      expect(s.getUserMedia).toHaveBeenCalledTimes(asked);
      expect(s.tracks).toHaveLength(opened);
      s.expectReleased();

      const onChunk = vi.fn();
      await s.capture.start(onChunk);
      s.expectOneRuns(onChunk);
    });
  });

  it('asks for the worklet at a new address after a failure: a browser never asks twice for one that failed', async () => {
    const s = setup();
    const { addModule } = s.ctx.audioWorklet;
    addModule.mockImplementationOnce(broken);
    await expect(s.capture.start(vi.fn())).rejects.toThrow('InvalidStateError');
    for (let call = 0; call < 2; call++) {
      await s.capture.start(vi.fn());
      s.capture.stop();
    }
    const [failed, next, later] = addModule.mock.calls.map(([url]) => url);
    expect(next).not.toBe(failed);
    expect(new URL(defined(next), 'http://host').pathname).toBe(new URL(defined(failed), 'http://host').pathname);
    // The address that worked stays: a second one would run the module again and register its name twice.
    expect(later).toBe(next);
  });

  // Every place where start() waits for the browser. `opened`: microphones that a yes opens there.
  describe.each<{ place: string; opened: number; pause: (s: Setup) => Pause }>([
    { place: 'the browser unlocks the sound', opened: 0, pause: (s) => s.ctx.resume.hold() },
    { place: 'the worklet is loading', opened: 0, pause: (s) => s.ctx.audioWorklet.addModule.hold() },
    { place: 'the browser asks for the microphone', opened: 1, pause: (s) => s.getUserMedia.hold() },
    {
      place: 'the browser asks for the default microphone',
      opened: 1,
      pause: (s) => {
        s.capture.setDeviceId('headset');
        s.getUserMedia.mockRejectedValueOnce(named('OverconstrainedError'));
        return s.getUserMedia.hold();
      },
    },
  ])('while $place', ({ opened, pause }) => {
    it.each(['yes', 'no'])('stop() ends the start without an error and without a microphone (the browser then says %s)', async (answer) => {
      const s = setup();
      const waiting = pause(s);
      const started = s.capture.start(vi.fn());
      await settle();
      const asked = s.getUserMedia.mock.calls.length;
      s.capture.stop();
      if (answer === 'yes') waiting.go();
      else waiting.fail(named('NotAllowedError'));
      await expect(started).resolves.toBeUndefined();
      expect(s.getUserMedia, 'no question after stop()').toHaveBeenCalledTimes(asked);
      expect(s.tracks).toHaveLength(answer === 'yes' ? opened : 0);
      s.expectReleased();
    });

    it.each(['older', 'newer'])('a second start() takes over, when the %s one gets its answer first', async (first) => {
      const s = setup();
      const [olderHears, newerHears] = [vi.fn(), vi.fn()];
      const olderWaits = pause(s);
      const older = s.capture.start(olderHears);
      await settle();
      const newerWaits = pause(s);
      const newer = s.capture.start(newerHears);
      await settle();
      for (const waiting of first === 'older' ? [olderWaits, newerWaits] : [newerWaits, olderWaits]) {
        waiting.go();
        await settle();
      }
      await Promise.all([older, newer]);
      s.expectOneRuns(newerHears);
      expect(olderHears).not.toHaveBeenCalled();
      s.capture.stop();
      s.expectReleased();
    });

    it('a second start() that fails leaves nothing open, also when the first one gets its answer later', async () => {
      const s = setup();
      const olderWaits = pause(s);
      const older = s.capture.start(vi.fn());
      await settle();
      const newerWaits = pause(s);
      const newer = s.capture.start(vi.fn());
      await settle();
      newerWaits.fail(named('NotAllowedError'));
      await expect(newer).rejects.toThrow('NotAllowedError');
      olderWaits.go();
      await expect(older).resolves.toBeUndefined();
      s.expectReleased();
    });
  });

  describe('a chosen microphone that is not connected', () => {
    it.each(['OverconstrainedError', 'NotFoundError'])('is replaced by the default one after %s, and stays chosen', async (name) => {
      const s = setup();
      s.capture.setDeviceId('headset');
      s.getUserMedia.mockRejectedValueOnce(named(name));
      const onChunk = vi.fn();
      await s.capture.start(onChunk);
      expect(s.devicesAsked()).toEqual([{ exact: 'headset' }, undefined]);
      expect(s.warn.mock.calls).toEqual([['[MicCapture] The chosen microphone is not connected, using the default one.']]);
      expect(s.capture.getDeviceId()).toBe('headset');
      s.expectOneRuns(onChunk);
    });

    it('a refused permission is not asked for a second time', async () => {
      const s = setup();
      s.capture.setDeviceId('headset');
      s.getUserMedia.mockRejectedValueOnce(named('NotAllowedError'));
      await expect(s.capture.start(vi.fn())).rejects.toThrow('NotAllowedError');
      expect(s.getUserMedia).toHaveBeenCalledTimes(1);
      s.expectReleased();
    });

    it('without a chosen one there is nothing else to try', async () => {
      const s = setup();
      s.getUserMedia.mockRejectedValueOnce(named('NotFoundError'));
      await expect(s.capture.start(vi.fn())).rejects.toThrow('NotFoundError');
      expect(s.getUserMedia).toHaveBeenCalledTimes(1);
      s.expectReleased();
    });

    it('the default one is not opened after stop()', async () => {
      const s = setup();
      s.capture.setDeviceId('headset');
      const waiting = s.getUserMedia.hold();
      const started = s.capture.start(vi.fn());
      await settle();
      s.capture.stop();
      waiting.fail(named('OverconstrainedError'));
      await expect(started).resolves.toBeUndefined();
      expect(s.getUserMedia).toHaveBeenCalledTimes(1);
      s.expectReleased();
    });
  });

  describe('a microphone that disappears during the capture', () => {
    it('is replaced by the default one for the same listener', async () => {
      const s = setup();
      s.capture.setDeviceId('headset');
      const onChunk = vi.fn();
      await s.capture.start(onChunk);
      s.getUserMedia.mockRejectedValueOnce(named('OverconstrainedError'));
      defined(s.tracks[0]).disappear();
      await settle();
      expect(s.devicesAsked()).toEqual([{ exact: 'headset' }, { exact: 'headset' }, undefined]);
      s.expectOneRuns(onChunk);
      expect(s.onLost).not.toHaveBeenCalled();
      s.capture.stop();
      s.expectReleased();
    });

    // R10
    it('is announced before the new one is opened', async () => {
      const s = setup();
      const onDropped = vi.fn();
      s.capture.onDropped = onDropped;
      await s.capture.start(vi.fn());
      s.getUserMedia.hold();
      defined(s.tracks[0]).disappear();
      expect(onDropped).toHaveBeenCalledTimes(1);
      s.capture.stop();
    });

    it('a listener of the announcement that stops the capture: no other microphone is opened', async () => {
      const s = setup();
      s.capture.onDropped = () => s.capture.stop();
      await s.capture.start(vi.fn());
      defined(s.tracks[0]).disappear();
      await settle();
      expect(s.getUserMedia).toHaveBeenCalledTimes(1);
      expect(s.onLost).not.toHaveBeenCalled();
      s.expectReleased();
    });

    it('is reported once when there is no other one', async () => {
      const s = setup();
      await s.capture.start(vi.fn());
      const gone = named('NotFoundError');
      s.getUserMedia.mockRejectedValueOnce(gone);
      defined(s.tracks[0]).disappear();
      await settle();
      expect(s.onLost.mock.calls).toEqual([[gone]]);
      expect(s.getUserMedia).toHaveBeenCalledTimes(2);
      s.expectReleased();
    });

    it('stop() while the new one is being opened ends everything, without a report', async () => {
      const s = setup();
      await s.capture.start(vi.fn());
      const waiting = s.getUserMedia.hold();
      defined(s.tracks[0]).disappear();
      await settle();
      s.capture.stop();
      waiting.go();
      await settle();
      expect(s.tracks).toHaveLength(2);
      expect(s.onLost).not.toHaveBeenCalled();
      s.expectReleased();
    });

    it('means nothing when its capture is already over', async () => {
      const s = setup();
      await s.capture.start(vi.fn());
      const old = defined(s.tracks[0]);
      s.capture.stop();
      old.disappear();
      await settle();
      expect(s.getUserMedia).toHaveBeenCalledTimes(1);
      s.expectReleased();

      const onChunk = vi.fn();
      await s.capture.start(onChunk);
      old.disappear();
      await settle();
      expect(s.getUserMedia).toHaveBeenCalledTimes(2);
      s.expectOneRuns(onChunk);
    });
  });

  it('an error inside the worklet ends the capture and is reported once, without a second try', async () => {
    const s = setup();
    await s.capture.start(vi.fn());
    const old = defined(s.worklets[0]);
    old.onprocessorerror?.();
    old.onprocessorerror?.();
    await settle();
    expect(s.onLost).toHaveBeenCalledTimes(1);
    expect(s.getUserMedia).toHaveBeenCalledTimes(1);
    s.expectReleased();

    const onChunk = vi.fn();
    await s.capture.start(onChunk);
    old.onprocessorerror?.();
    expect(s.onLost).toHaveBeenCalledTimes(1);
    s.expectOneRuns(onChunk);
  });

  it('a node that refuses to disconnect does not keep the microphone open', async () => {
    const s = setup();
    await s.capture.start(vi.fn());
    for (const node of s.nodes) node.disconnect.mockImplementation(broken);
    s.capture.stop();
    expect(s.tracks.filter((track) => track.open)).toHaveLength(0);
    expect(s.capture.getIsRunning()).toBe(false);
  });
});
