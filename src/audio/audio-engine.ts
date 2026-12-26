import { pcmBytesToFloat32 } from './pcm-resampler';

/** ~80 ms prebuffer to absorb network jitter before the first scheduled chunk. */
const PREBUFFER_SEC = 0.08;
/** A queue that still holds more than this is continued without a gap. */
const MIN_LEAD_SEC = 0.005;

/**
 * Web Audio Engine for seamless (gapless) playback of raw PCM (docs/4)
 */
export class AudioEngine {
  public readonly ctx: AudioContext;
  public readonly masterGain: GainNode;

  private activeNodes: AudioBufferSourceNode[] = [];
  private tailTime = 0;
  private epoch = 0;
  private readonly ownsCtx: boolean;
  private disposed = false;

  constructor(existingCtx?: AudioContext) {
    this.ownsCtx = !existingCtx;
    if (existingCtx) {
      this.ctx = existingCtx;
    } else {
      const AudioCtxClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtxClass();
    }

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 1.0;
    this.masterGain.connect(this.ctx.destination);
  }

  /** Outside of a click the browser may leave the promise open for ever. */
  public async unlock(): Promise<void> {
    if (!this.isRunning) await this.ctx.resume();
  }

  /** False while the browser has stopped the sound: `suspended`, or `interrupted` in Safari. The clock stands then. */
  public get isRunning(): boolean {
    return this.ctx.state === 'running';
  }

  /** The browser has stopped or started the sound. Returns the function that ends the news. */
  public onStateChange(listener: () => void): () => void {
    this.ctx.addEventListener('statechange', listener);
    return () => this.ctx.removeEventListener('statechange', listener);
  }

  /**
   * Schedules gapless playback of a PCM chunk on the ctx.currentTime axis.
   * Returns the scheduled sound start time in seconds (for lip-sync synchronization).
   */
  public playChunk(pcmBytes: Uint8Array, sampleRate = 44100, chunkEpoch = this.epoch): number {
    // If a delayed chunk from the previous utterance arrived (race condition), ignore it
    if (chunkEpoch !== this.epoch || this.disposed) {
      return 0;
    }

    const floatData = pcmBytesToFloat32(pcmBytes);
    if (floatData.length === 0) return this.tailTime;

    const buffer = this.ctx.createBuffer(1, floatData.length, sampleRate);
    buffer.copyToChannel(floatData, 0);

    const now = this.ctx.currentTime;
    // Gapless: right after the queue. The prebuffer is only for a new start; in a running queue it would be heard as a gap.
    const startTime = this.tailTime > now + MIN_LEAD_SEC ? this.tailTime : now + PREBUFFER_SEC;
    this.tailTime = startTime + buffer.duration;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.masterGain);

    source.start(startTime);
    this.activeNodes.push(source);

    source.onended = () => {
      const idx = this.activeNodes.indexOf(source);
      if (idx !== -1) {
        this.activeNodes.splice(idx, 1);
      }
      try {
        source.disconnect();
      } catch {
        // Ignore the error if already disconnected
      }
    };

    return startTime;
  }

  /**
   * Immediate sound stop (barge-in):
   * increments the epoch, invalidates scheduled nodes and clears the time tail
   */
  public hardStop(): void {
    this.epoch++;

    for (const node of this.activeNodes) {
      try {
        node.onended = null;
        node.stop();
        node.disconnect();
      } catch {
        // Ignore the error if the node has already expired
      }
    }

    this.activeNodes = [];
    this.tailTime = 0;
    console.debug(`[AudioEngine] hardStop() — epoch: ${this.epoch}`);
  }

  /**
   * Releases audio resources: stops scheduled nodes, disconnects the master gain and
   * closes the AudioContext (only when this engine created it). Idempotent.
   */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.hardStop();
    try {
      this.masterGain.disconnect();
    } catch {
      // Already disconnected
    }
    if (this.ownsCtx && this.ctx.state !== 'closed') {
      // close() rejects when the context is already closing; nothing left to release then.
      void this.ctx.close().catch(() => undefined);
    }
  }

  /** Is sound scheduled beyond `atSec`? What is heard is behind the clock of the context by the output latency. */
  public hasPendingAudio(atSec: number = this.ctx.currentTime): boolean {
    return this.tailTime > atSec;
  }

  public getEpoch(): number {
    return this.epoch;
  }

  public getTailTime(): number {
    return this.tailTime;
  }

  public getActiveNodesCount(): number {
    return this.activeNodes.length;
  }

  public setVolume(volume: number): void {
    this.masterGain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime);
  }
}
