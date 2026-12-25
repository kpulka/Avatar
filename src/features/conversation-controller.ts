/**
 * ConversationController (Phase 11, 11-02) — extracted from `main.ts`.
 *
 * Responsible for: conversation start/stop, mute, barge-in, the sound of the live answers (through
 * `SpeechOutput`) and the embed bridge (postMessage). Emits only STATE events on the bus; does not touch the DOM.
 */
import { ElevenAgentsSpeechBackend, MicAccessError } from '../audio/speech-backend';
import { EmbedBridge } from '../prod/embed-bridge';
import { TypedEventBus } from '../app/events';
import { AppEvents, ConversationService } from '../app/app-types';
import { t } from '../app/copy';
import type { Playback, SpeechOutput, SpeechOwner } from './speech-output';

export interface ConversationControllerDeps {
  speechBackend: ElevenAgentsSpeechBackend;
  output: SpeechOutput;
  embedBridge: EmbedBridge;
  events: TypedEventBus<AppEvents>;
  /** Speaks a phrase without the agent (`avatar:say` of an embedding page). */
  say: (text: string) => void;
}

export class ConversationController implements ConversationService {
  private readonly speechBackend: ElevenAgentsSpeechBackend;
  private readonly output: SpeechOutput;
  private readonly say: (text: string) => void;
  private readonly embedBridge: EmbedBridge;
  private readonly events: TypedEventBus<AppEvents>;
  private startPromise: Promise<void> | null = null;
  /** The last claim for answers of the agent. It stays open over several answers. */
  private live: Playback | null = null;

  constructor(deps: ConversationControllerDeps) {
    this.speechBackend = deps.speechBackend;
    this.output = deps.output;
    this.say = deps.say;
    this.embedBridge = deps.embedBridge;
    this.events = deps.events;
    this.setupBackendCallbacks();
    this.setupEmbedBridge();
  }

  private setupBackendCallbacks(): void {
    this.speechBackend.onError = (err) => {
      this.events.emit('voice:error', err.message);
      this.events.emit('toast', { message: err.message, type: 'error' });
      void this.stop().catch(() => undefined);
    };

    this.speechBackend.onStateChange = (state) => this.publishState(state);

    this.speechBackend.onUserTranscript = (text) => {
      this.events.emit('transcript:user', text);
      this.embedBridge.notifyTranscript('user', text);
    };

    this.speechBackend.onAgentResponse = (text) => {
      this.events.emit('transcript:agent', text);
      this.embedBridge.notifyTranscript('agent', text);
    };

    // After a barge-in the server sends the text that was actually spoken: it REPLACES the stale caption.
    this.speechBackend.onAgentCorrection = (text) => {
      this.events.emit('transcript:agent', text);
      this.embedBridge.notifyTranscript('agent', text);
    };

    this.speechBackend.onAudioChunk = (pcm, alignment, sampleRate) => {
      if (!this.live?.active) this.live = this.output.claim('live');
      return this.live.play(pcm, sampleRate, { alignment });
    };

    this.speechBackend.onInterruption = (reason) => this.live?.cancel(reason);
  }

  private publishState(state: AppEvents['voice:state']): void {
    this.events.emit('voice:state', state);
    this.embedBridge.notifyStateChange(state);
  }

  private setupEmbedBridge(): void {
    this.embedBridge.setCallbacks({
      onConnect: () => {
        if (!this.speechBackend.getIsRunning()) {
          this.start().catch(() => undefined);
        }
      },
      onDisconnect: () => {
        this.stop().catch(() => undefined);
      },
      onInterrupt: () => this.interrupt(),
      onSay: (text) => this.say(text),
    });
  }

  /**
   * Teardown for the composition root: ends a running session (WSS closed, microphone tracks
   * stopped; the composition root cancels the sound), then detaches every callback this
   * controller installed on the backend and the embed bridge so nothing can emit on, or start a
   * session for, a disposed app.
   */
  public dispose(): void {
    void this.speechBackend.stop().catch(() => undefined);
    const noop = (): void => undefined;
    this.speechBackend.onError = noop;
    this.speechBackend.onStateChange = noop;
    this.speechBackend.onUserTranscript = noop;
    this.speechBackend.onAgentResponse = noop;
    this.speechBackend.onAgentCorrection = noop;
    this.speechBackend.onAudioChunk = () => 0;
    this.speechBackend.onInterruption = noop;
    this.embedBridge.setCallbacks({
      onConnect: undefined,
      onDisconnect: undefined,
      onInterrupt: undefined,
      onSay: undefined,
    });
  }

  public start(): Promise<void> {
    if (this.speechBackend.getIsRunning()) return Promise.resolve();
    if (this.startPromise) return this.startPromise;
    const pending = this.startSession();
    this.startPromise = pending;
    void pending
      .finally(() => {
        if (this.startPromise === pending) this.startPromise = null;
      })
      .catch(() => undefined);
    return pending;
  }

  private async startSession(): Promise<void> {
    // Every call starts with the microphone on, also after a call that ended muted.
    this.events.emit('voice:muted', false);
    try {
      await this.speechBackend.start();
    } catch (error) {
      const message = error instanceof MicAccessError ? error.message : t('toast.connectionError', { message: (error as Error).message });
      this.events.emit('voice:error', message);
      this.events.emit('toast', { message, type: 'error' });
      throw error;
    }
  }

  public async stop(): Promise<void> {
    this.live?.cancel('stopped');
    await this.speechBackend.stop();
  }

  public async toggle(): Promise<void> {
    if (this.speechBackend.getIsRunning() || this.startPromise) {
      // 15-05 de-spam: session lifecycle is shown by the dock button + status pill, not by a toast.
      await this.stop();
      return;
    }
    await this.start().catch(() => undefined);
  }

  public toggleMute(): void {
    const muted = !this.speechBackend.getIsMuted();
    this.speechBackend.setMuted(muted);
    // 15-05 de-spam: the mute state is shown by the dock button (label, icon, aria-pressed).
    this.events.emit('voice:muted', muted);
  }

  public isMuted(): boolean {
    return this.speechBackend.getIsMuted();
  }

  public isRunning(): boolean {
    return this.speechBackend.getIsRunning();
  }

  public interrupt(): void {
    // 15-05 de-spam: barge-in feedback is the caption flash + the face relaxing, not a popup.
    this.output.cancel('client_interrupted');
    if (this.speechBackend.getIsRunning()) this.speechBackend.triggerInterruption();
  }

  /** Speech without a call has no other source for the state. During a call it changes nothing: the microphone stays open. */
  public onSounding(owner: SpeechOwner, sounding: boolean): void {
    if (owner !== 'demo' && owner !== 'studio') return;
    if (this.speechBackend.getIsRunning()) return;
    this.publishState(sounding ? 'speaking' : 'idle');
  }

  public setInputDevice(deviceId: string | null): void {
    this.speechBackend.setInputDevice(deviceId);
  }

  public async listInputDevices(): Promise<Array<{ id: string; label: string }>> {
    return this.speechBackend.listInputDevices();
  }
}
