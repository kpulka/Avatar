import type { MicChunk, MuteState } from './mic-worklet';
import workletUrl from './mic-worklet?worker&url';
import type { VoiceErrorCode } from '../types/voice';

/** Why the microphone could not be opened, as the visitor has to hear it. */
export function micErrorCode(error: unknown): VoiceErrorCode {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'mic-denied' : 'mic-missing';
}

/** Builds getUserMedia constraints with an optional device choice (F11). */
export function buildAudioConstraints(deviceId: string | null): MediaTrackConstraints {
  return {
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(deviceId && deviceId.trim() !== '' ? { deviceId: { exact: deviceId } } : {}),
  };
}

/** Takes back what a capture has opened, the last step first. */
function giveBack(undo: Array<() => void>): void {
  for (let step = undo.pop(); step; step = undo.pop()) {
    try {
      step();
    } catch (error) {
      // The step that closes the microphone comes last. Nothing before it may keep it from running.
      console.warn('[MicCapture] Could not release a part of the capture:', error);
    }
  }
}

export class MicCapture {
  /** Called when the microphone is gone and no other one could be opened. */
  public onLost: (error: unknown) => void = () => undefined;
  /** Called as soon as the microphone is gone, before another one is looked for. */
  public onDropped: () => void = () => undefined;

  private audioCtx: AudioContext | null = null;
  private deviceId: string | null = null;
  /** The steps that give the running capture back, or null while no microphone is open. */
  private undo: Array<() => void> | null = null;
  /** Number of the latest start() or stop(). A start() that finds another number after a wait has been overtaken. */
  private run = 0;
  private failedLoads = 0;
  private mute: MuteState = { muted: false, generation: 0 };
  /** The port of the running worklet. */
  private port: MessagePort | null = null;

  constructor(existingCtx?: AudioContext) {
    if (existingCtx) {
      this.audioCtx = existingCtx;
    }
  }

  /** Sets the input device (applied on the next start). */
  public setDeviceId(deviceId: string | null): void {
    this.deviceId = deviceId && deviceId.trim() !== '' ? deviceId : null;
  }

  public getDeviceId(): string | null {
    return this.deviceId;
  }

  /** List of available audio inputs (without permissions the labels may be empty). */
  public async listDevices(): Promise<Array<{ id: string; label: string }>> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((device) => device.kind === 'audioinput')
        .map((device) => ({ id: device.deviceId, label: device.label || 'Microphone' }));
    } catch (error) {
      console.warn('[MicCapture] Could not fetch the device list:', error);
      return [];
    }
  }

  public async unlockAudioContext(): Promise<AudioContext> {
    if (!this.audioCtx) {
      const AudioCtxClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtxClass();
    }

    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    return this.audioCtx;
  }

  /** While muted the worklet records nothing. The mute stays when a lost microphone is replaced. */
  public setMuted(muted: boolean): void {
    this.mute = { muted, generation: this.mute.generation + 1 };
    this.port?.postMessage(this.mute);
  }

  /**
   * Opens the microphone, unmuted. A start that stop() or a newer start() overtakes ends without an error and gives back what
   * it has opened; so does a start that fails.
   */
  public async start(onPcm: (pcm: Int16Array) => void): Promise<void> {
    if (this.undo) return;
    this.mute = { ...this.mute, muted: false }; // the number goes on, so a new worklet is told it
    await this.open(onPcm);
  }

  private async open(onPcm: (pcm: Int16Array) => void): Promise<void> {
    if (this.undo) return;
    const run = ++this.run;
    const undo: Array<() => void> = [];
    try {
      const ctx = await this.unlockAudioContext();
      // Before the browser asks for the microphone: a page that cannot record does not ask.
      await this.loadWorklet(ctx);
      if (run !== this.run) return;

      const stream = await this.openStream(run);
      undo.push(() => stream.getTracks().forEach((track) => track.stop()));
      if (run !== this.run) return;

      const source = ctx.createMediaStreamSource(stream);
      undo.push(() => source.disconnect());
      const node = new AudioWorkletNode(ctx, 'mic-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
        processorOptions: this.mute,
      });
      undo.push(() => {
        node.port.onmessage = null;
        node.port.postMessage('stop'); // the audio context outlives the call, so the processor has to be told
        node.disconnect();
      });
      // The browser runs only nodes that lead to the speakers. The gain of 0 makes sure that nobody hears the microphone.
      const silent = ctx.createGain();
      silent.gain.value = 0;
      undo.push(() => silent.disconnect());

      node.port.onmessage = (event: MessageEvent<MicChunk>) => {
        // A chunk of another time can still be on its way, or wait in the queue of a busy page.
        if (event.data.generation === this.mute.generation) onPcm(event.data.chunk);
      };
      source.connect(node);
      node.connect(silent);
      silent.connect(ctx.destination);

      // Both events can arrive after stop() or after a newer start. Then they mean nothing.
      const isLive = (): boolean => this.undo === undo;
      stream.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (isLive()) void this.recover(onPcm);
      });
      node.onprocessorerror = () => {
        if (!isLive()) return;
        this.stop();
        this.onLost(new Error('The microphone processor stopped.')); // no new start: the same code would fail again
      };
      this.undo = undo;
      this.port = node.port;
      console.debug(`[MicCapture] Microphone active, ${ctx.sampleRate} Hz`);
    } catch (error) {
      if (run === this.run) throw error;
    } finally {
      if (this.undo !== undo) giveBack(undo);
    }
  }

  public stop(): void {
    this.run++;
    if (!this.undo) return;
    const undo = this.undo;
    this.undo = null;
    this.port = null;
    giveBack(undo);
    console.debug('[MicCapture] Microphone stopped.');
  }

  public getIsRunning(): boolean {
    return this.undo !== null;
  }

  /** A browser never asks again for the address of a worklet that failed once, so the next try gets a new one. */
  private async loadWorklet(ctx: AudioContext): Promise<void> {
    try {
      await ctx.audioWorklet.addModule(`${workletUrl}#${this.failedLoads}`);
    } catch (error) {
      this.failedLoads++;
      throw error;
    }
  }

  /** The chosen microphone, or the default one while the chosen one is not connected. The choice itself stays. */
  private async openStream(run: number): Promise<MediaStream> {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: buildAudioConstraints(this.deviceId) });
    } catch (error) {
      const name = (error as { name?: string } | null)?.name;
      const isMissing = this.deviceId !== null && (name === 'OverconstrainedError' || name === 'NotFoundError');
      if (!isMissing || run !== this.run) throw error;
      console.warn('[MicCapture] The chosen microphone is not connected, using the default one.');
      return navigator.mediaDevices.getUserMedia({ audio: buildAudioConstraints(null) });
    }
  }

  /** The browser took the microphone away (never after our own stop): one new start with what is connected now. */
  private async recover(onPcm: (pcm: Int16Array) => void): Promise<void> {
    this.stop();
    const run = this.run;
    this.onDropped();
    if (run !== this.run) return; // the listener ended or restarted the capture
    try {
      await this.open(onPcm);
    } catch (error) {
      this.onLost(error);
    }
  }
}
