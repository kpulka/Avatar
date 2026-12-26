import { MicResampler } from './pcm-resampler';

/** Whether the microphone is muted. The number goes up at every change and comes back with each chunk. */
export interface MuteState {
  muted: boolean;
  generation: number;
}

export interface MicChunk {
  generation: number;
  chunk: Int16Array<ArrayBuffer>;
}

// The TypeScript library has no types for the scope of an audio worklet.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options?: { processorOptions?: MuteState }) => AudioWorkletProcessor
): void;

/**
 * Runs on the audio thread, so a slow 3D frame cannot drop speech: microphone blocks in, chunks for the voice server
 * out. While muted it records nothing. 'stop' ends it; the browser keeps a processor for as long as process() returns
 * true.
 */
class MicProcessor extends AudioWorkletProcessor {
  private running = true;
  private state: MuteState;
  private readonly resampler = new MicResampler(sampleRate, (chunk) => {
    const message: MicChunk = { generation: this.state.generation, chunk };
    this.port.postMessage(message, [chunk.buffer]);
  });

  constructor(options?: { processorOptions?: MuteState }) {
    super();
    this.state = options?.processorOptions ?? { muted: false, generation: 0 };
    this.port.onmessage = (event: MessageEvent<MuteState | 'stop'>) => {
      if (event.data === 'stop') {
        this.running = false;
        this.port.close(); // an open port stays in memory, one for each call
        return;
      }
      this.state = event.data;
      this.resampler.reset(); // a chunk never holds sound from both sides of a mute
    };
  }

  public process(inputs: Float32Array[][]): boolean {
    const block = inputs[0]?.[0]; // missing until the microphone delivers its first sound
    if (block && !this.state.muted) this.resampler.push(block);
    return this.running;
  }
}

registerProcessor('mic-capture', MicProcessor);
