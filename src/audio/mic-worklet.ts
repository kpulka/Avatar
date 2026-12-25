import { MicResampler } from './pcm-resampler';

// The TypeScript library has no types for the scope of an audio worklet.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/**
 * Runs on the audio thread, so a slow 3D frame cannot drop speech: microphone blocks in, chunks for the voice server
 * out. Any message ends it. The browser keeps a processor for as long as process() returns true.
 */
class MicProcessor extends AudioWorkletProcessor {
  private running = true;
  private readonly resampler = new MicResampler(sampleRate, (chunk) => this.port.postMessage(chunk, [chunk.buffer]));

  constructor() {
    super();
    this.port.onmessage = () => {
      this.running = false;
      this.port.close(); // an open port stays in memory, one for each call
    };
  }

  public process(inputs: Float32Array[][]): boolean {
    const block = inputs[0]?.[0]; // missing until the microphone delivers its first sound
    if (block) this.resampler.push(block);
    return this.running;
  }
}

registerProcessor('mic-capture', MicProcessor);
