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
  ConversationEnd,
  ConversationReport,
  SessionState,
  VoiceAudioChunk,
  VoiceBackend,
  VoiceBackendEvents,
  VoiceErrorCode,
  VoiceToolCall,
} from '../types/voice';
import { Alarm } from './alarm';
import type { Playback, SpeechOutput } from './speech-output';

/** From the open microphone to the greeting of the agent. */
export const CONNECT_LIMIT_MS = 8000;
/** Five attempts with pauses of 1, 2, 4, 8 and 16 s take 31 s. The limit also ends an attempt that hangs. */
export const RECONNECT_LIMIT_MS = 35_000;
/** Without an end marker an answer is over when it was heard and no chunk came for this long. */
export const ANSWER_GRACE_MS = 300;
/** Without an end marker a skipped answer is over after this long without a chunk. */
export const SKIP_QUIET_MS = 2000;
/** After this long without a sign of the answer the state says so. The call goes on: the agent may use a slow tool. */
export const ANSWER_WAIT_MS = 12_000;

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
  /** The answer in preparation ends without sound: the server has stopped it, or it was only text. */
  onUnheard(): void;
  /** Comes before the state that follows from it: the start before `live`, the end before `reconnecting` or `off`. */
  onConversation(report: ConversationReport): void;
}

/** The texts of `owed` cut answers may still come. `answer` is the first one that began to sound since then. */
interface Doubt {
  owed: number;
  answer: Answer | null;
}

export class VoiceSession {
  private state: Readonly<SessionState> = { phase: 'off', turn: 'user', muted: false };
  /** The present call. Aborting it releases the microphone and the connection. */
  private run: AbortController | null = null;
  /** The last claim for answers. It stays open over several answers. */
  private playback: Playback | null = null;
  /** Counts the connections. The answer of a tool belongs to the conversation that asked for it. */
  private conversation = 0;
  /** The conversation that the service has greeted and that has not ended. */
  private greeted: { id: string | null; atMs: number } | null = null;
  /** The visitor has spoken and no sound of the answer has come yet. */
  private answerDue = false;
  /** The text of the due answer has come. */
  private answerTextSeen = false;
  /** The answer whose chunks came last. It is open until its end was seen. */
  private answer: Answer | undefined;
  /**
   * Which text belongs to which answer. A text belongs to the oldest answer that has none, and without one to the next
   * answer. When an answer is cut before its text has come, or a question follows it, nobody knows whether that text
   * still comes: so the next text is dropped, and the next answer has a caption only if one more text comes before its
   * sound. With the end of that answer the doubt is over, whatever came; the last text that came in doubt is kept for the
   * answer after it, in case it gets no other.
   */
  private doubt: Doubt | null = null;
  /** Answers whose text has not come yet, the oldest first. Empty while there is a doubt. */
  private textless: Answer[] = [];
  /** The last text that came in doubt and was not dropped. */
  private spareText: string | undefined;
  /** The answer that the server has interrupted had no text. A correction replaces that text, so it is not owed any more. */
  private isTextReplaceable = false;
  /** A text was dropped, and no answer has begun since then. Perhaps it was all of the next answer. */
  private hasDroppedText = false;
  /** The sound has said that an answer is over. The message "agent_response_complete" that may follow says the same again. */
  private isEndSeen = false;
  /** Texts that came before the first chunk of their answer. */
  private waitingTexts: string[] = [];
  /** Audio with a lower event id belongs to an answer that the server has interrupted. */
  private firstValidEventId = 0;
  /** Set while the rest of a skipped answer is dropped. */
  private readonly skipped = new Alarm();
  /** Set while everything was heard, but more of the answer may come. */
  private readonly grace = new Alarm();
  private readonly limit = new Alarm();
  /** Runs while the turn is `thinking` and no tool works. */
  private readonly overdue = new Alarm();
  /** Tools of the present conversation that have not answered yet. */
  private runningTools = 0;
  private endSoundWatch: (() => void) | null = null;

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
    this.watchSound();
    this.set({ phase: 'mic-prompt', turn: 'user', muted: false });
    try {
      await playback.unlocked;
    } catch (error) {
      if (signal.aborted) return;
      console.warn('[VoiceSession] The browser does not allow sound:', error);
      this.fail('mic-missing'); // the microphone uses the same audio device, so nobody is asked for it
      return;
    }
    if (signal.aborted) return;
    // The question of the browser may stand as long as the visitor likes, and it may stop the sound meanwhile.
    this.leaveSound();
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
      this.fail(micErrorCode(error));
      return;
    }
    if (signal.aborted) return;
    this.watchSound();
    this.set({ phase: 'connecting' });
    if (signal.aborted) return; // whoever was told "connecting" has ended the call: no limit may outlive it
    this.limit.set(CONNECT_LIMIT_MS, () => this.fail('unreachable'));
    deps.backend.connect(this.events(signal), signal);
  }

  public stop(by: 'visitor' | 'host' = 'visitor'): void {
    this.finish(by);
  }

  /** Ends the call because of something outside of it, for example a microphone that was unplugged. */
  public fail(code: VoiceErrorCode): void {
    this.finish(code, code);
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
      ready: guard((conversationId) => {
        this.limit.clear();
        this.firstValidEventId = 0; // ids start again with every conversation
        this.leaveConversation('connection-lost');
        this.greeted = { id: conversationId ?? null, atMs: performance.now() };
        this.deps.onConversation({ state: 'started', conversationId: this.greeted.id });
        // The microphone starts a new chunk: the one begun without a connection is not for this conversation.
        this.deps.muteMic(this.state.muted);
        this.set({ phase: 'live', turn: this.idleTurn() });
      }),

      reconnecting: guard(() => {
        if (this.state.phase !== 'live') return; // a first connection stays "connecting", and its limit goes on
        this.limit.set(RECONNECT_LIMIT_MS, () => this.fail('unreachable'));
        this.leaveConversation('connection-lost');
        this.set({ phase: 'reconnecting', turn: this.idleTurn() });
      }),

      audio: guard((chunk) => this.onAudio(chunk)),

      replyDone: guard(() => {
        if (!this.isEndSeen) this.endOfTextOnly();
        this.isEndSeen = false;
        this.endReply();
        this.settle();
      }),

      agentText: guard((text, corrected) => {
        if (corrected) this.replaceText();
        else this.assignText(text);
        this.deps.onText('agent', text, corrected);
      }),

      userText: guard((text) => {
        this.endReply(); // what comes now belongs to the next answer
        this.isEndSeen = false;
        this.waitingTexts = [];
        this.spareText = undefined;
        this.hasDroppedText = false;
        if (this.doubt?.owed === 0) this.doubt = null; // every text has come before the question
        this.doubtTexts(this.textless.length);
        this.answerDue = true;
        this.answerTextSeen = false;
        this.deps.onText('user', text, false);
        this.settle();
        this.waitAgain();
      }),

      interrupted: guard((firstValidEventId) => {
        this.firstValidEventId = Math.max(this.firstValidEventId, firstValidEventId);
        // Of an answer that is due, also of the greeting, there may be no sign yet: neither sound nor text.
        const isUnseen = !this.answerTextSeen && (this.answerDue || !this.answer);
        this.waitingTexts = [];
        this.hasDroppedText = false;
        this.isEndSeen = false;
        this.isTextReplaceable = this.doubtCutAnswers(isUnseen ? 1 : 0);
        // The server has stopped the answer itself, so a skip ends too: going on would swallow the next answer.
        this.endReply();
        this.cancelPlayback('user_interrupted');
        this.deps.onUnheard();
        this.settle();
      }),

      toolCall: guard((call) => void this.runTool(call, signal)),

      ended: guard((reason) => {
        if (reason === 'unreachable' || reason === 'rejected') {
          this.fail(reason);
          return;
        }
        // After "goodbye" the call is over at once, but the visitor hears the sentence to its end.
        this.playback = null;
        this.finish('agent', null, reason === 'time-limit');
      }),
    };
  }

  /** Which audio is dropped: docs/2, "Which audio is dropped". */
  private onAudio({ pcm, sampleRate, alignment, eventId, isLast }: VoiceAudioChunk): void {
    if (eventId < this.firstValidEventId) return; // the answer that the server stopped
    const hasSound = pcm.length > 0;
    if (isLast) this.isEndSeen = true;
    if (this.skipped.isSet) {
      if (isLast) this.endReply();
      else if (hasSound) this.dropRestOfReply();
      return;
    }
    if (!hasSound && !isLast) return; // it says nothing, so it neither begins an answer nor makes one longer
    if (hasSound) this.openAnswer(isLast);
    else this.endOfTextOnly();
    if (isLast) this.endReply();
    if (!hasSound) {
      this.settle();
      return;
    }
    this.grace.clear();
    this.answerDue = false;
    const playback = this.playback?.active ? this.playback : this.claimOutput();
    const mouth = { alignment: alignment ?? generateEnergyFallbackAlignment(pcm, sampleRate) };
    playback.play(pcm, sampleRate, mouth, this.answer);
    // A listener of the sound may have ended the call. A hang-up of the agent leaves the playback active.
    if (playback.active && this.playback === playback) this.set({ turn: 'agent' });
  }

  /** A chunk belongs to the open answer. Without one it begins the next. */
  private openAnswer(isLast: boolean): void {
    if (this.isReplyOpen()) return;
    this.isEndSeen = isLast;
    const text = this.waitingTexts.shift();
    this.answer = { text: text ?? '', isOver: false };
    this.hasDroppedText = false;
    if (this.doubt) this.doubt.answer = this.answer;
    else if (text === undefined) this.textless.push(this.answer);
  }

  private assignText(text: string): void {
    const { doubt } = this;
    if (doubt && doubt.owed > 0) {
      doubt.owed--;
      this.isTextReplaceable = false;
      this.hasDroppedText = true;
      return; // no sign of the answer that is due either
    }
    if (doubt) this.spareText = text;
    if (!doubt?.answer) {
      this.doubt = null;
      const answer = this.textless.shift();
      if (answer) answer.text = text;
      else this.waitingTexts.push(text);
    }
    this.answerTextSeen = true;
    this.waitAgain();
  }

  private replaceText(): void {
    if (this.isTextReplaceable && this.doubt && --this.doubt.owed === 0) this.doubt = null;
    this.isTextReplaceable = false;
  }

  /** Nobody waits for the texts of these answers any more, but they can still come. */
  private doubtTexts(count: number): void {
    this.textless = [];
    if (count > 0) this.doubt = { owed: (this.doubt?.owed ?? 0) + count, answer: null };
  }

  /** Call it before the turn changes. Returns whether a text is missing. `unseen`: cut answers of which nothing has come. */
  private doubtCutAnswers(unseen = 0): boolean {
    const isTextMissing = this.state.turn === 'agent' && this.answer?.text === '';
    const count = Math.max(this.textless.length, isTextMissing ? 1 : 0) + unseen;
    this.spareText = undefined;
    this.doubtTexts(count);
    // What waits for the next answer may be the late text of a cut one.
    if (count > 0) for (const text of this.waitingTexts.splice(0)) this.assignText(text);
    return count > 0;
  }

  /** An end marker without an open answer: what was due has a text at most, and that text belongs to no sound. */
  private endOfTextOnly(): void {
    if (!this.isReplyOpen() && (this.waitingTexts.length > 0 || this.hasDroppedText || this.spareText !== undefined)) {
      if (this.hasDroppedText) this.doubt = null;
      this.waitingTexts = [];
      this.spareText = undefined;
      this.hasDroppedText = false;
      this.deps.onUnheard();
    }
    if (this.answerTextSeen) this.answerDue = false;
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
    this.doubtCutAnswers();
    if (this.isReplyOpen()) this.dropRestOfReply();
    this.settle();
  }

  /** No document says which event ids belong to one answer, so a skip ends at an end marker or after a quiet moment. */
  private dropRestOfReply(): void {
    this.skipped.set(SKIP_QUIET_MS, () => this.endReply());
  }

  private endReply(): void {
    const { answer, doubt } = this;
    const isDropped = this.skipped.isSet;
    this.skipped.clear();
    if (!answer || answer.isOver) return;
    answer.isOver = true;
    if (isDropped) return; // the doubt about its text goes on
    if (doubt) {
      if (doubt.answer === answer) this.doubt = null;
    } else if (answer.text === '' && this.spareText !== undefined) {
      answer.text = this.spareText;
      this.spareText = undefined;
      this.textless = [];
    } else if (answer.text !== this.spareText) this.spareText = undefined;
  }

  /** The connection has changed: nothing more comes of the answer that was open or due. Queued sound stays. */
  private leaveConversation(reason: ConversationEnd): void {
    const { greeted } = this;
    this.greeted = null;
    if (greeted) {
      const durationSec = Math.round((performance.now() - greeted.atMs) / 100) / 10;
      this.deps.onConversation({ state: 'ended', conversationId: greeted.id, reason, durationSec });
    }
    this.conversation++;
    this.endReply();
    this.answer = undefined;
    this.doubt = null;
    this.textless = [];
    this.spareText = undefined;
    this.waitingTexts = [];
    this.isTextReplaceable = false;
    this.hasDroppedText = false;
    this.isEndSeen = false;
    this.grace.clear();
    this.answerDue = false;
    this.answerTextSeen = false;
    this.runningTools = 0;
  }

  /** A sign of the agent or a new question: the waiting begins anew. */
  private waitAgain(): void {
    this.set({ slow: false });
    this.watchForAnswer();
  }

  private watchForAnswer(): void {
    this.overdue.clear();
    if (this.state.turn !== 'thinking' || this.runningTools > 0) return;
    this.overdue.set(ANSWER_WAIT_MS, () => this.set({ slow: true }));
  }

  private watchSound(): void {
    this.endSoundWatch = this.deps.output.watch({
      paused: (paused) => this.set({ paused }),
      lost: () => this.fail('sound-lost'),
    });
  }

  private leaveSound(): void {
    this.endSoundWatch?.();
    this.endSoundWatch = null;
    this.set({ paused: false });
  }

  private async runTool(call: VoiceToolCall, signal: AbortSignal): Promise<void> {
    const { conversation } = this;
    let result: string;
    let isError = false;
    this.runningTools++;
    this.waitAgain();
    try {
      const tool = this.deps.tools.find((entry) => entry.name === call.name);
      if (!tool) throw new Error(`Unknown tool: ${call.name}`);
      result = await tool.run(call.args);
    } catch (error) {
      isError = true;
      result = error instanceof Error ? error.message : String(error);
    }
    if (signal.aborted || conversation !== this.conversation) return;
    if (call.expectsResult) this.deps.backend.sendToolResult(call.id, result, isError);
    this.runningTools--;
    this.waitAgain();
  }

  private finish(reason: ConversationEnd, error: VoiceErrorCode | null = null, timeUp = false): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.abort();
    this.limit.clear();
    this.leaveConversation(reason);
    this.endSoundWatch?.();
    this.endSoundWatch = null;
    this.cancelPlayback('stopped');
    this.set({ phase: 'off', turn: 'user', muted: false, paused: false, timeUp });
    if (error) this.deps.onError(error);
  }

  private set(patch: Partial<SessionState>): void {
    const last = this.state;
    const { phase, turn, muted, paused, slow } = { ...last, ...patch };
    const next: SessionState = { phase, turn, muted };
    if (paused) next.paused = true;
    if (slow && turn === 'thinking') next.slow = true;
    if (patch.timeUp) next.timeUp = true;
    const isSame =
      phase === last.phase && turn === last.turn && muted === last.muted && next.paused === last.paused && next.slow === last.slow;
    if (isSame) return;
    this.state = next;
    if (turn !== last.turn) this.watchForAnswer();
    this.deps.onState(next);
  }
}
