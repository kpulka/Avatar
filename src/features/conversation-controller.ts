/**
 * ConversationController: puts `VoiceSession` into the app. It translates the session into bus events and into
 * messages for an embedding page, and it opens the microphone. It decides nothing about the conversation itself.
 * It also owns the recorded demo, because a conversation ends the demo and a demo never begins during a conversation.
 */
import { micErrorCode, type MicCapture } from '../audio/mic-capture';
import { MicMeter } from '../audio/mic-level';
import type { EmbedBridge } from '../prod/embed-bridge';
import type { TypedEventBus } from '../app/events';
import type { AppEvents, ConversationService, VoiceState } from '../app/app-types';
import { voiceErrorText } from '../app/copy';
import type { ClientTool, SessionPhase, SessionState, VoiceBackend, VoiceErrorCode } from '../types/voice';
import type { SpeechOutput } from './speech-output';
import { DemoPlayer } from './demo-player';
import { VoiceSession } from './voice-session';

export interface ConversationControllerDeps {
  backend: VoiceBackend;
  mic: MicCapture;
  output: SpeechOutput;
  tools: readonly ClientTool[];
  embedBridge: EmbedBridge;
  events: TypedEventBus<AppEvents>;
  /** Speaks a phrase without a call (`avatar:say` of an embedding page). */
  say: (text: string) => void;
  /** False while no avatar stands on the stage: still loading, or the file is missing. */
  hasAvatar: () => boolean;
  /** The agent that a call would use. Its id is empty when none is known. */
  getAgent: ConversationService['getAgent'];
}

/** The microphone always records at this rate (`VoiceBackend.sendMic`). */
const MIC_RATE = 16_000;

export class ConversationController implements ConversationService {
  private readonly session: VoiceSession;
  private readonly demo: DemoPlayer;
  private voiceState: VoiceState = 'idle';
  private phase: SessionPhase = 'off';
  /** The present or last call has been live: the page then offers "Start again", not "Try again". */
  private wasLive = false;
  private readonly meter = new MicMeter();
  /** The visitor can speak now, so the level of the microphone is shown. */
  private isHearing = false;

  constructor(private readonly deps: ConversationControllerDeps) {
    const { backend, mic, output, tools, embedBridge, events } = deps;
    this.session = new VoiceSession({
      backend,
      output,
      tools,
      openMic: (onPcm, signal) => {
        signal.addEventListener('abort', () => mic.stop(), { once: true });
        return mic.start((pcm) => {
          onPcm(pcm);
          this.measure(pcm);
        });
      },
      muteMic: (muted) => mic.setMuted(muted),
      onState: (state) => {
        events.emit('voice:session', state);
        this.setHearing(state);
        this.publishPhase(state.phase);
        this.publishVoiceState();
      },
      onError: (code) => this.report(code, this.wasLive),
      onText: (role, text, corrected) => {
        if (role === 'user') events.emit('transcript:user', text);
        else if (!corrected) events.emit('transcript:agent', text); // a correction is only for the embedding page
        embedBridge.notifyTranscript(role, text);
      },
      onUnheard: () => events.emit('answer:unheard', undefined),
      onConversation: (report) => embedBridge.notifyConversation(report),
    });
    this.demo = new DemoPlayer({ output, events, isFree: () => deps.hasAvatar() && this.session.getState().phase === 'off' });
    mic.onLost = (error) => this.session.fail(micErrorCode(error));
    mic.onDropped = () => {
      if (this.isHearing) this.clearLevel(); // the bar would stand at its last value until the new one is open
    };
    embedBridge.setCallbacks({
      onConnect: () => void this.start(),
      onDisconnect: () => this.session.stop('host'),
      onInterrupt: () => this.skip(),
      onSay: (text) => {
        if (this.isStageReady()) deps.say(text);
      },
    });
  }

  public start(): Promise<void> {
    this.stopDemo();
    if (!this.isStageReady()) return Promise.resolve();
    if (this.session.getState().phase === 'off' && !this.hasAgent()) {
      this.report('rejected', false);
      return Promise.resolve();
    }
    return this.session.start();
  }

  public hasAgent(): boolean {
    return this.getAgent().id !== '';
  }

  public getAgent(): ReturnType<ConversationService['getAgent']> {
    return this.deps.getAgent();
  }

  public stop(): Promise<void> {
    this.session.stop();
    return Promise.resolve();
  }

  public toggleMute(): void {
    this.session.setMuted(!this.session.getState().muted);
  }

  public skip(): void {
    if (this.session.getState().turn === 'agent') {
      this.session.skip();
    } else if (this.deps.output.sounding) {
      this.deps.output.cancel('client_interrupted'); // a sample, a demo, or the last sentence after a hang-up
    }
  }

  /** Finds out whether a recorded clip exists. */
  public prepareDemo(): Promise<void> {
    return this.demo.prepare();
  }

  public playDemo(): Promise<void> {
    return this.demo.play();
  }

  public stopDemo(): void {
    this.demo.stop();
  }

  public setInputDevice(deviceId: string | null): void {
    this.deps.mic.setDeviceId(deviceId);
  }

  public listInputDevices(): Promise<Array<{ id: string; label: string }>> {
    return this.deps.mic.listDevices();
  }

  /** Connected to `SpeechOutput`: speech without a call also has a `voice:state`. */
  public onSounding(): void {
    this.publishVoiceState();
  }

  public dispose(): void {
    this.stopDemo();
    this.session.stop();
    this.deps.mic.onLost = () => undefined;
    this.deps.mic.onDropped = () => undefined;
    this.deps.embedBridge.setCallbacks({ onConnect: undefined, onDisconnect: undefined, onInterrupt: undefined, onSay: undefined });
  }

  private isStageReady(): boolean {
    const isReady = this.deps.hasAvatar();
    if (!isReady) console.warn('[Conversation] Not started: there is no avatar on the stage.');
    return isReady;
  }

  private report(code: VoiceErrorCode, wasLive: boolean): void {
    this.deps.events.emit('voice:error', code);
    this.deps.embedBridge.notifyError(code, voiceErrorText(code, wasLive).sentence);
  }

  private publishPhase(phase: SessionPhase): void {
    if (phase === this.phase) return;
    this.phase = phase;
    if (phase === 'live') this.wasLive = true;
    else if (phase === 'mic-prompt') this.wasLive = false;
    this.deps.embedBridge.notifyPhase(phase);
  }

  private setHearing({ phase, turn, muted, paused }: Readonly<SessionState>): void {
    const isHearing = phase === 'live' && turn === 'user' && !muted && !paused;
    if (isHearing === this.isHearing) return;
    this.isHearing = isHearing;
    if (!isHearing) this.clearLevel();
  }

  private clearLevel(): void {
    this.meter.reset();
    this.deps.events.emit('mic:level', 0);
  }

  private measure(pcm: Int16Array): void {
    const level = this.isHearing ? this.meter.push(pcm, MIC_RATE) : null;
    if (level !== null) this.deps.events.emit('mic:level', level);
  }

  /** `voice:state` has four values and stays as it is for pages that embed the avatar. */
  private publishVoiceState(): void {
    const next = this.toVoiceState();
    if (next === this.voiceState) return;
    this.voiceState = next;
    this.deps.events.emit('voice:state', next);
    this.deps.embedBridge.notifyStateChange(next);
  }

  private toVoiceState(): VoiceState {
    const { phase, turn } = this.session.getState();
    if (phase === 'off') {
      const { output } = this.deps;
      return output.sounding && output.owner() !== 'compare' ? 'speaking' : 'idle';
    }
    if (turn === 'agent') return 'speaking';
    // It says whose turn it is, not whether the microphone is on: muted is still "listening".
    return phase === 'live' && turn === 'user' ? 'listening' : 'thinking';
  }
}
