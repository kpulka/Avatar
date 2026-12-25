/**
 * VoiceSession: the only writer of the conversation state.
 *
 * It opens the microphone, connects a `VoiceBackend`, plays the answers through `SpeechOutput` and decides whose
 * turn it is. It knows no provider, no DOM and no event bus, so a whole conversation runs in a test.
 */
import { generateEnergyFallbackAlignment } from '../audio/energy-fallback';
import { micErrorCode } from '../audio/mic-capture';
import type { Answer, CutReason } from '../app/app-types';
import type {
  ClientTool,
  SessionState,
  VoiceAudioChunk,
  VoiceBackend,
  VoiceBackendEvents,
  VoiceErrorCode,
  VoiceToolCall,
} from '../types/voice';
import type { Playback, SpeechOutput } from './speech-output';

/** From the open microphone to the greeting of the agent. */
export const CONNECT_LIMIT_MS = 8000;
/** Five attempts with pauses of 1, 2, 4, 8 and 16 s take 31 s. The limit also ends an attempt that hangs. */
export const RECONNECT_LIMIT_MS = 35_000;
/** Without an end marker an answer is over when it was heard and no chunk came for this long. */
export const ANSWER_GRACE_MS = 300;
/** Without an end marker a skipped answer is over after this long without a chunk. */
export const SKIP_QUIET_MS = 2000;

export interface VoiceSessionDeps {
  backend: VoiceBackend;
  output: SpeechOutput;
  tools: readonly ClientTool[];
  /** Opens the microphone, unmuted. Aborting the signal releases it, also while the browser still asks. */
  openMic(onPcm: (pcm: Int16Array) => void, signal: AbortSignal): Promise<void>;
  /** The microphone itself stops recording. Every call, also one that changes nothing, discards the chunk begun before it. */
  muteMic(muted: boolean): void;
  /** Called on a change only. */
  onState(state: Readonly<SessionState>): void;
  /** Comes after the state `off`, in the same task. */
  onError(code: VoiceErrorCode): void;
  onText(role: 'user' | 'agent', text: string, corrected: boolean): void;
}

/** One timer that is set, set again or cleared. */
class Alarm {
  private id: ReturnType<typeof setTimeout> | null = null;

  public get isSet(): boolean {
    return this.id !== null;
  }

  public set(ms: number, ring: () => void): void {
    this.clear();
    this.id = setTimeout(() => {
      this.id = null;
      ring();
    }, ms);
  }

  public clear(): void {
    if (this.id !== null) clearTimeout(this.id);
    this.id = null;
  }
}

export class VoiceSession {
  private state: Readonly<SessionState> = { phase: 'off', turn: 'user', muted: false };
  /** The present call. Aborting it releases the microphone and the connection. */
  private run: AbortController | null = null;
  /** The last claim for answers. It stays open over several answers. */
  private playback: Playback | null = null;
  /** Counts the connections. The answer of a tool belongs to the conversation that asked for it. */
  private conversation = 0;
  /** The visitor has spoken and no sound of the answer has come yet. */
  private answerDue = false;
  /** The text of the due answer has come. */
  private answerTextSeen = false;
  /** The answer whose chunks came last. It is open until its end was seen. */
  private answer: Answer | undefined;
  /** Answers whose text has not come yet, the oldest first. The service sends the texts in the order of the answers. */
  private textless: Answer[] = [];
  /** Texts that came before the first chunk of their answer. */
  private waitingTexts: string[] = [];
  /** Audio with a lower event id belongs to an answer that the server has interrupted. */
  private firstValidEventId = 0;
  /** Set while the rest of a skipped answer is dropped. */
  private readonly skipped = new Alarm();
  /** Set while everything was heard, but more of the answer may come. */
  private readonly grace = new Alarm();
  private readonly limit = new Alarm();

  constructor(private readonly deps: VoiceSessionDeps) {}

  public getState(): Readonly<SessionState> {
    return this.state;
  }

  /** Call it directly in the click. It never rejects: a failure is reported by `onError`. */
  public async start(): Promise<void> {
    if (this.run) return;
    const run = new AbortController();
    this.run = run;
    const { signal } = run;
    const { deps } = this;
    const playback = this.claimOutput(); // still in the click: unlocks the sound and stops a running sample
    this.set({ phase: 'mic-prompt', turn: 'user', muted: false });
    try {
      await playback.unlocked;
    } catch (error) {
      if (signal.aborted) return;
      console.warn('[VoiceSession] The browser does not allow sound:', error);
      this.finish('mic-missing'); // the microphone uses the same audio device, so nobody is asked for it
      return;
    }
    if (signal.aborted) return;
    try {
      const opened = deps.openMic((pcm) => {
        if (!signal.aborted && this.state.phase === 'live' && !this.state.muted) deps.backend.sendMic(pcm);
      }, signal);
      // The microphone starts unmuted, but the visitor may have muted while the sound was being unlocked.
      if (this.state.muted) deps.muteMic(true);
      await opened;
    } catch (error) {
      if (signal.aborted) return;
      console.warn('[VoiceSession] The microphone could not be opened:', error);
      this.finish(micErrorCode(error));
      return;
    }
    if (signal.aborted) return;
    this.set({ phase: 'connecting' });
    if (signal.aborted) return; // whoever was told "connecting" has ended the call: no limit may outlive it
    this.limit.set(CONNECT_LIMIT_MS, () => this.finish('unreachable'));
    deps.backend.connect(this.events(signal), signal);
  }

  public stop(): void {
    this.finish(null);
  }

  /** Ends the call because of something outside of it, for example a microphone that was unplugged. */
  public fail(code: VoiceErrorCode): void {
    this.finish(code);
  }

  public setMuted(muted: boolean): void {
    if (!this.run) return;
    this.deps.muteMic(muted);
    this.set({ muted });
  }

  /** Stops the present answer. What still arrives of it is dropped. */
  public skip(): void {
    if (this.state.turn !== 'agent') return;
    this.cancelPlayback('client_interrupted');
    this.dropAnswer();
  }

  /** Everything the provider may report about one call. After its end nothing gets through. */
  private events(signal: AbortSignal): VoiceBackendEvents {
    const guard =
      <A extends unknown[]>(handle: (...args: A) => void) =>
      (...args: A): void => {
        if (!signal.aborted) handle(...args);
      };
    return {
      ready: guard(() => {
        this.limit.clear();
        this.firstValidEventId = 0; // ids start again with every conversation
        this.leaveConversation();
        // The microphone starts a new chunk: the one begun without a connection is not for this conversation.
        this.deps.muteMic(this.state.muted);
        this.set({ phase: 'live', turn: this.idleTurn() });
      }),

      reconnecting: guard(() => {
        if (this.state.phase !== 'live') return; // a first connection stays "connecting", and its limit goes on
        this.limit.set(RECONNECT_LIMIT_MS, () => this.finish('unreachable'));
        this.leaveConversation();
        this.set({ phase: 'reconnecting', turn: this.idleTurn() });
      }),

      audio: guard((chunk) => this.onAudio(chunk)),

      replyDone: guard(() => {
        this.endOfTextOnly();
        this.endReply();
        this.settle();
      }),

      agentText: guard((text, corrected) => {
        if (!corrected) {
          this.answerTextSeen = true;
          this.assignText(text);
        }
        this.deps.onText('agent', text, corrected);
      }),

      userText: guard((text) => {
        this.endReply(); // what comes now belongs to the next answer
        this.forgetTexts();
        this.answerDue = true;
        this.answerTextSeen = false;
        this.deps.onText('user', text, false);
        this.settle();
      }),

      interrupted: guard((firstValidEventId) => {
        this.firstValidEventId = Math.max(this.firstValidEventId, firstValidEventId);
        // The server has stopped the answer itself, so a skip ends too: going on would swallow the next answer.
        this.endReply();
        this.waitingTexts = [];
        this.cancelPlayback('user_interrupted');
        this.settle();
      }),

      toolCall: guard((call) => void this.runTool(call, signal)),

      ended: guard((reason) => {
        // After "goodbye" the call is over at once, but the visitor hears the sentence to its end.
        if (reason === 'agent') this.playback = null;
        this.finish(reason === 'agent' ? null : reason);
      }),
    };
  }

  /** Which audio is dropped: docs/2, "Which audio is dropped". */
  private onAudio({ pcm, sampleRate, alignment, eventId, isLast }: VoiceAudioChunk): void {
    if (eventId < this.firstValidEventId) return; // the answer that the server stopped
    const hasSound = pcm.length > 0;
    if (this.skipped.isSet) {
      if (isLast) this.endReply();
      else if (hasSound) this.dropRestOfReply();
      return;
    }
    if (hasSound || !isLast) this.openAnswer();
    else this.endOfTextOnly();
    if (isLast) this.endReply();
    if (!hasSound) {
      if (isLast) this.settle();
      else if (this.grace.isSet) this.onHeard();
      return;
    }
    this.grace.clear();
    this.answerDue = false;
    const playback = this.playback?.active ? this.playback : this.claimOutput();
    const mouth = { alignment: alignment ?? generateEnergyFallbackAlignment(pcm, sampleRate) };
    playback.play(pcm, sampleRate, mouth, this.answer);
    this.set({ turn: 'agent' });
  }

  /** A chunk belongs to the open answer. Without one it begins the next. */
  private openAnswer(): void {
    if (this.isReplyOpen()) return;
    this.answer = { text: this.waitingTexts.shift() ?? '', isOver: false };
    if (this.answer.text === '') this.textless.push(this.answer);
  }

  private assignText(text: string): void {
    const answer = this.textless.shift();
    if (answer) answer.text = text;
    else if (!this.isReplyOpen()) this.waitingTexts.push(text);
    // Otherwise it is a second text inside one answer. The next answer must not get it.
  }

  /** An end marker without an open answer: what was due has a text at most, and that text belongs to no sound. */
  private endOfTextOnly(): void {
    if (!this.isReplyOpen()) this.waitingTexts = [];
    if (this.answerTextSeen) this.answerDue = false;
  }

  private forgetTexts(): void {
    this.textless = [];
    this.waitingTexts = [];
  }

  private isReplyOpen(): boolean {
    return this.answer?.isOver === false;
  }

  private claimOutput(): Playback {
    const playback: Playback = this.deps.output.claim('live', {
      drained: () => {
        if (this.playback === playback) this.onHeard();
      },
      cancelled: () => {
        // Somebody else speaks now. Same rule as a skip; our own cancel has cleared the field before.
        if (this.playback === playback && this.state.turn === 'agent') this.dropAnswer();
      },
    });
    this.playback = playback;
    return playback;
  }

  /** Cuts the sound of the answers, not the sound of somebody else. */
  private cancelPlayback(reason: CutReason): void {
    const playback = this.playback;
    this.playback = null;
    playback?.cancel(reason);
  }

  /** Sound of an answer is still queued or on its way to the ear. */
  private isSpeaking(): boolean {
    return this.playback?.active === true && this.deps.output.sounding;
  }

  /** The turn when no answer is expected. */
  private idleTurn(): 'agent' | 'user' {
    return this.isSpeaking() ? 'agent' : 'user';
  }

  /** The queue was heard. The answer is over when its end was seen, otherwise after a short wait for more. */
  private onHeard(): void {
    if (!this.isReplyOpen()) this.settle();
    else {
      this.grace.set(ANSWER_GRACE_MS, () => {
        this.endReply();
        this.settle();
      });
    }
  }

  /** Nothing more of the present answer is expected. The turn changes now, or when the rest was heard. */
  private settle(): void {
    if (this.isSpeaking()) return;
    this.grace.clear();
    this.set({ turn: this.answerDue ? 'thinking' : 'user' });
  }

  /** The sound of the answer was cut. What still comes of it is dropped. */
  private dropAnswer(): void {
    if (this.isReplyOpen()) this.dropRestOfReply();
    this.settle();
  }

  /** No document says which event ids belong to one answer, so a skip ends at an end marker or after a quiet moment. */
  private dropRestOfReply(): void {
    this.skipped.set(SKIP_QUIET_MS, () => this.endReply());
  }

  private endReply(): void {
    this.skipped.clear();
    if (this.answer) this.answer.isOver = true;
  }

  /** The connection has changed: nothing more comes of the answer that was open or due. Queued sound stays. */
  private leaveConversation(): void {
    this.conversation++;
    this.endReply();
    this.forgetTexts();
    this.grace.clear();
    this.answerDue = false;
    this.answerTextSeen = false;
  }

  private async runTool(call: VoiceToolCall, signal: AbortSignal): Promise<void> {
    const { conversation } = this;
    let result: string;
    let isError = false;
    try {
      const tool = this.deps.tools.find((entry) => entry.name === call.name);
      if (!tool) throw new Error(`Unknown tool: ${call.name}`);
      result = await tool.run(call.args);
    } catch (error) {
      isError = true;
      result = error instanceof Error ? error.message : String(error);
    }
    if (call.expectsResult && !signal.aborted && conversation === this.conversation) {
      this.deps.backend.sendToolResult(call.id, result, isError);
    }
  }

  private finish(error: VoiceErrorCode | null): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.abort();
    this.limit.clear();
    this.leaveConversation();
    this.cancelPlayback('stopped');
    this.set({ phase: 'off', turn: 'user', muted: false });
    if (error) this.deps.onError(error);
  }

  private set(patch: Partial<SessionState>): void {
    const next = { ...this.state, ...patch };
    if (next.phase === this.state.phase && next.turn === this.state.turn && next.muted === this.state.muted) return;
    this.state = next;
    this.deps.onState(next);
  }
}
