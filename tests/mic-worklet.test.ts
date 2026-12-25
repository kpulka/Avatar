import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { MIC_CHUNK_SAMPLES } from '../src/audio/pcm-resampler';
import { defined } from './helpers/defined';

/** The part of a processor that the browser calls. */
interface Processor {
  readonly port: { onmessage: (() => void) | null; postMessage: Mock; close: Mock };
  process(inputs: Float32Array[][]): boolean;
}

/** Runs the worklet module in a stand-in for the scope of the audio thread and builds the processor it registers. */
async function loadProcessor(): Promise<{ name: string; processor: Processor }> {
  const registered: Array<[string, new () => Processor]> = [];
  vi.stubGlobal('sampleRate', 48000);
  vi.stubGlobal(
    'AudioWorkletProcessor',
    class {
      readonly port = { onmessage: null, postMessage: vi.fn(), close: vi.fn() };
    }
  );
  vi.stubGlobal('registerProcessor', (name: string, processor: new () => Processor) => registered.push([name, processor]));
  vi.resetModules();
  await import('../src/audio/mic-worklet');
  expect(registered).toHaveLength(1);
  const [name, MicProcessor] = defined(registered[0]);
  return { name, processor: new MicProcessor() };
}

afterEach(() => vi.unstubAllGlobals());

describe('microphone worklet', () => {
  it('turns one second of microphone blocks into 25 ms chunks and hands their memory over', async () => {
    const { name, processor } = await loadProcessor();
    expect(name).toBe('mic-capture');
    for (let i = 0; i < 375; i++) expect(processor.process([[new Float32Array(128).fill(0.25)]])).toBe(true);

    const posted = processor.port.postMessage.mock.calls as Array<[Int16Array, ArrayBuffer[]]>;
    expect(posted.length).toBeGreaterThanOrEqual(39);
    expect(posted.length).toBeLessThanOrEqual(40);
    for (const [chunk, handedOver] of posted) {
      expect(chunk).toBeInstanceOf(Int16Array);
      expect(chunk).toHaveLength(MIC_CHUNK_SAMPLES);
      expect(handedOver).toEqual([chunk.buffer]);
    }
    expect(defined(posted.at(-1))[0][0]).toBe(Math.trunc(0.25 * 0x7fff));
  });

  it('waits while the microphone has no signal yet', async () => {
    const { processor } = await loadProcessor();
    expect(processor.process([[]])).toBe(true);
    expect(processor.process([])).toBe(true);
    expect(processor.port.postMessage).not.toHaveBeenCalled();
  });

  it('ends after the first message and leaves nothing behind: neither itself nor its port', async () => {
    const { processor } = await loadProcessor();
    expect(processor.process([[new Float32Array(128)]])).toBe(true);
    expect(processor.port.close).not.toHaveBeenCalled();
    defined(processor.port.onmessage ?? undefined)();
    expect(processor.process([[new Float32Array(128)]])).toBe(false);
    expect(processor.port.close).toHaveBeenCalledTimes(1);
  });
});
