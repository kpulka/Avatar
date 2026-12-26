import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AudioEngine } from '../src/audio/audio-engine';

class MockAudioBuffer {
  public length: number;
  public sampleRate: number;
  public duration: number;
  private channelData: Float32Array;

  constructor(_channels: number, length: number, sampleRate: number) {
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channelData = new Float32Array(length);
  }

  public copyToChannel(source: Float32Array, _channel: number): void {
    this.channelData.set(source);
  }
}

class MockAudioBufferSourceNode {
  public buffer: MockAudioBuffer | null = null;
  public startTime = 0;
  public onended: (() => void) | null = null;
  public stopped = false;
  public disconnected = false;

  public connect(): void {}
  public disconnect(): void {
    this.disconnected = true;
  }
  public start(time: number): void {
    this.startTime = time;
  }
  public stop(): void {
    this.stopped = true;
  }
}

class MockGainNode {
  public gain = {
    value: 1,
    setValueAtTime: vi.fn(),
  };
  public disconnected = false;
  public connect(): void {}
  public disconnect(): void {
    this.disconnected = true;
  }
}

class MockAudioContext {
  public currentTime = 1.0;
  public state = 'running';
  public sampleRate = 44100;
  public destination = {};

  public createGain(): MockGainNode {
    return new MockGainNode();
  }

  public createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    return new MockAudioBuffer(channels, length, sampleRate);
  }

  public createBufferSource(): MockAudioBufferSourceNode {
    return new MockAudioBufferSourceNode();
  }

  public async resume(): Promise<void> {
    this.state = 'running';
  }

  public close = vi.fn(async (): Promise<void> => {
    this.state = 'closed';
  });
}

describe('AudioEngine', () => {
  let mockCtx: MockAudioContext;
  let engine: AudioEngine;

  beforeEach(() => {
    mockCtx = new MockAudioContext();
    engine = new AudioEngine(mockCtx as unknown as AudioContext);
  });

  it('schedules audio chunk gapless with prebuffer', () => {
    // 4410 samples = 0.1 s at 44.1 kHz (Int16 = 8820 bytes)
    const pcmBytes = new Uint8Array(8820);
    const scheduledStart = engine.playChunk(pcmBytes, 44100);

    // currentTime (1.0) + prebuffer (0.08) = 1.08
    expect(scheduledStart).toBeCloseTo(1.08);
    expect(engine.getTailTime()).toBeCloseTo(1.18); // 1.08 + 0.1s
    expect(engine.getActiveNodesCount()).toBe(1);
  });

  it('schedules consecutive chunks gaplessly against tailTime', () => {
    const chunk1 = new Uint8Array(8820); // 0.1s
    const chunk2 = new Uint8Array(8820); // 0.1s

    const start1 = engine.playChunk(chunk1, 44100);
    const start2 = engine.playChunk(chunk2, 44100);

    expect(start1).toBeCloseTo(1.08);
    // the second chunk should start EXACTLY where the first one ends
    expect(start2).toBeCloseTo(1.18);
    expect(engine.getTailTime()).toBeCloseTo(1.28);
    expect(engine.getActiveNodesCount()).toBe(2);
  });

  it('a chunk that arrives while sound is left follows without a gap', () => {
    engine.playChunk(new Uint8Array(8820), 44100);
    const tail = engine.getTailTime();
    mockCtx.currentTime = tail - 0.05; // less than the prebuffer is left
    expect(engine.playChunk(new Uint8Array(8820), 44100)).toBe(tail);
  });

  it.each([
    ['1 ms before the end of the queue', -0.001],
    ['after the end of the queue', 0.3],
  ])('%s: a new start with the whole prebuffer', (_name, offset) => {
    engine.playChunk(new Uint8Array(8820), 44100);
    mockCtx.currentTime = engine.getTailTime() + offset;
    expect(engine.playChunk(new Uint8Array(8820), 44100)).toBeCloseTo(mockCtx.currentTime + 0.08, 9);
  });

  it('hasPendingAudio() answers for a given time, or for the clock of the context', () => {
    engine.playChunk(new Uint8Array(8820), 44100);
    const tail = engine.getTailTime();
    expect(engine.hasPendingAudio()).toBe(true);
    expect(engine.hasPendingAudio(tail + 0.01)).toBe(false);
    mockCtx.currentTime = tail + 0.01;
    expect(engine.hasPendingAudio()).toBe(false);
    expect(engine.hasPendingAudio(tail - 0.01)).toBe(true); // what is heard is behind the context
  });

  it('hardStop() stops all active nodes, resets tailTime and increments epoch', () => {
    const chunk = new Uint8Array(8820);
    engine.playChunk(chunk, 44100);
    expect(engine.getEpoch()).toBe(0);
    expect(engine.getActiveNodesCount()).toBe(1);

    engine.hardStop();

    expect(engine.getEpoch()).toBe(1);
    expect(engine.getTailTime()).toBe(0);
    expect(engine.getActiveNodesCount()).toBe(0);
  });

  it('rejects stale chunks matching previous epoch', () => {
    const staleEpoch = engine.getEpoch();
    engine.hardStop(); // epoch++ -> 1

    const chunk = new Uint8Array(8820);
    const scheduled = engine.playChunk(chunk, 44100, staleEpoch);

    // Should be ignored
    expect(scheduled).toBe(0);
    expect(engine.getActiveNodesCount()).toBe(0);
  });

  describe('dispose()', () => {
    it('stops pending nodes, disconnects the master gain and ignores later chunks', () => {
      engine.playChunk(new Uint8Array(8820), 44100);
      expect(engine.getActiveNodesCount()).toBe(1);

      engine.dispose();

      expect(engine.getActiveNodesCount()).toBe(0);
      expect((engine.masterGain as unknown as MockGainNode).disconnected).toBe(true);
      expect(engine.playChunk(new Uint8Array(8820), 44100)).toBe(0);
    });

    it('does not close an injected AudioContext it does not own', () => {
      engine.dispose();
      expect(mockCtx.close).not.toHaveBeenCalled();
    });

    it('closes an AudioContext it created itself, exactly once', () => {
      const created = new MockAudioContext();
      class OwnedContext {
        constructor() {
          return created;
        }
      }
      vi.stubGlobal('window', { AudioContext: OwnedContext });
      try {
        const owning = new AudioEngine();
        owning.dispose();
        owning.dispose();
        expect(created.close).toHaveBeenCalledTimes(1);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('is idempotent', () => {
      engine.dispose();
      expect(() => engine.dispose()).not.toThrow();
    });
  });
});

describe('AudioEngine: the state of the audio context', () => {
  function engineWith(state: string) {
    const ctx = Object.assign(new EventTarget(), {
      state,
      resume: vi.fn(async () => undefined),
      createGain: () => ({ gain: { value: 1 }, connect: () => undefined }),
    });
    return { ctx, engine: new AudioEngine(ctx as unknown as AudioContext) };
  }

  it('says when the browser stops or starts the sound, until nobody wants to know', () => {
    const { ctx, engine } = engineWith('running');
    const seen: boolean[] = [];
    const off = engine.onStateChange(() => seen.push(engine.isRunning));
    ctx.state = 'suspended';
    ctx.dispatchEvent(new Event('statechange'));
    ctx.state = 'running';
    ctx.dispatchEvent(new Event('statechange'));
    off();
    ctx.dispatchEvent(new Event('statechange'));
    expect(seen).toEqual([false, true]);
  });

  it.each([
    ['suspended', 1],
    ['interrupted', 1], // Safari, during a telephone call
    ['running', 0],
  ])('unlock() in the state "%s" resumes %i times', async (state, times) => {
    const { ctx, engine } = engineWith(state);
    await engine.unlock();
    expect(ctx.resume).toHaveBeenCalledTimes(times);
  });
});
