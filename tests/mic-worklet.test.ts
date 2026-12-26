import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { MIC_CHUNK_SAMPLES } from '../src/audio/pcm-resampler';
import { defined } from './helpers/defined';

/** The part of a processor that the browser calls. */
interface Processor {
  readonly port: { onmessage: ((event: { data: unknown }) => void) | null; postMessage: Mock; close: Mock };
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

/** What the processor has sent to the page. */
const chunksOf = (processor: Processor) =>
  processor.port.postMessage.mock.calls as Array<[{ generation: number; chunk: Int16Array }, ArrayBuffer[]]>;

/** A number of 128-sample blocks of one level. */
function feed(processor: Processor, blocks: number, level: number): void {
  for (let i = 0; i < blocks; i++) processor.process([[new Float32Array(128).fill(level)]]);
}

const mute = (processor: Processor, muted: boolean, generation: number): void =>
  defined(processor.port.onmessage ?? undefined)({ data: { muted, generation } });

describe('microphone worklet', () => {
  it('turns one second of microphone blocks into 25 ms chunks and hands their memory over', async () => {
    const { name, processor } = await loadProcessor();
    expect(name).toBe('mic-capture');
    for (let i = 0; i < 375; i++) expect(processor.process([[new Float32Array(128).fill(0.25)]])).toBe(true);

    const posted = chunksOf(processor);
    expect(posted.length).toBeGreaterThanOrEqual(39);
    expect(posted.length).toBeLessThanOrEqual(40);
    for (const [{ chunk, generation }, handedOver] of posted) {
      expect(generation).toBe(0);
      expect(chunk).toBeInstanceOf(Int16Array);
      expect(chunk).toHaveLength(MIC_CHUNK_SAMPLES);
      expect(handedOver).toEqual([chunk.buffer]);
    }
    expect(defined(posted.at(-1))[0].chunk[0]).toBe(Math.trunc(0.25 * 0x7fff));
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
    defined(processor.port.onmessage ?? undefined)({ data: 'stop' });
    expect(processor.process([[new Float32Array(128)]])).toBe(false);
    expect(processor.port.close).toHaveBeenCalledTimes(1);
  });

  it('records nothing while muted: a chunk that was begun then is not finished later', async () => {
    const { processor } = await loadProcessor();
    mute(processor, true, 1);
    feed(processor, 9, 0.5);
    expect(processor.port.postMessage).not.toHaveBeenCalled();
    mute(processor, false, 2);
    feed(processor, 20, 0);
    const posted = chunksOf(processor);
    expect(posted.length).toBeGreaterThan(0);
    for (const [{ chunk, generation }] of posted) {
      expect(generation).toBe(2);
      expect(chunk.filter((sample) => sample !== 0)).toHaveLength(0);
    }
  });

  it('drops the part of a chunk that was recorded before the mute', async () => {
    const { processor } = await loadProcessor();
    feed(processor, 5, 0.5);
    mute(processor, true, 1);
    mute(processor, false, 2);
    feed(processor, 20, 0);
    for (const [{ chunk }] of chunksOf(processor)) expect(chunk.filter((sample) => sample !== 0)).toHaveLength(0);
  });
});
