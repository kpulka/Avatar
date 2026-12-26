import type { CharAlignment } from './avatar';

/** Where the call is. `off` before the first call and after every end. */
export type SessionPhase = 'off' | 'mic-prompt' | 'connecting' | 'live' | 'reconnecting';
/** Whose turn it is. `thinking`: the visitor has spoken and the answer has not begun. */
export type Turn = 'user' | 'thinking' | 'agent';
export interface SessionState {
  phase: SessionPhase;
  turn: Turn;
  muted: boolean;
  /** The browser has stopped the sound: nothing is heard and nothing is recorded. Absent while everything runs. */
  paused?: boolean;
  /** The answer is long overdue. Only with the turn `thinking`; absent otherwise. The call goes on. */
  slow?: boolean;
  /** The service has ended the call because of its time limit. Only with the phase `off`, until the next call; absent otherwise. */
  timeUp?: boolean;
}

/** Why a call failed. `src/app/copy.ts` holds the sentences. */
export type VoiceErrorCode = 'mic-denied' | 'mic-missing' | 'unreachable' | 'rejected' | 'no-calls-left' | 'sound-lost';

/** Why a conversation is over. `agent`: the service or the agent has hung up. `connection-lost`: the next greeting begins a new one. */
export type ConversationEnd = 'visitor' | 'host' | 'agent' | 'connection-lost' | VoiceErrorCode;

/** One conversation is one greeting of the service: it bills and stores by it. Each has exactly one start and one end. */
export type ConversationReport =
  | { state: 'started'; conversationId: string | null }
  | { state: 'ended'; conversationId: string | null; reason: ConversationEnd; durationSec: number };

export interface VoiceAudioChunk {
  /** 16-bit PCM, mono, little endian. Empty when only `isLast` is reported. */
  pcm: Uint8Array;
  sampleRate: number;
  /** Letters with times that fit this chunk, or null when the provider sent none. */
  alignment: CharAlignment | null;
  /** `Infinity` when the provider sent none: such a chunk never counts as old. */
  eventId: number;
  /** The provider says that this chunk ends the answer. Not every agent does. */
  isLast: boolean;
}

export interface VoiceToolCall {
  id: string;
  name: string;
  args: unknown;
  expectsResult: boolean;
}

/** What a voice provider reports: facts only. It knows nothing about playback, the face or the page. */
export interface VoiceBackendEvents {
  /** A conversation has begun, with the id that the provider gave it. Comes again after every reconnect. */
  ready(conversationId?: string): void;
  audio(chunk: VoiceAudioChunk): void;
  /** The provider stopped the answer. Audio with a lower event id belongs to it. */
  interrupted(firstValidEventId: number): void;
  /** The whole answer was sent: a second signal besides `isLast`. */
  replyDone(): void;
  userText(text: string): void;
  /** Text of the answer. `corrected`: it comes again after an interruption, with what was really said. */
  agentText(text: string, corrected: boolean): void;
  toolCall(call: VoiceToolCall): void;
  /** The connection was lost and is being opened again. */
  reconnecting(): void;
  /** The call is over. No event follows. `time-limit`: the provider allows no longer call. `no-calls-left`: the credits or the calls are used up. */
  ended(reason: 'agent' | 'time-limit' | 'unreachable' | 'rejected' | 'no-calls-left'): void;
}

/** One voice provider. */
export interface VoiceBackend {
  /** Opens a call. Aborting the signal closes it, and no event follows. */
  connect(events: VoiceBackendEvents, signal: AbortSignal): void;
  /** Always 16 kHz mono. A provider that wants another rate converts it. */
  sendMic(pcm: Int16Array): void;
  sendToolResult(id: string, result: string, isError: boolean): void;
}

/** Something the agent can do in the page. */
export interface ClientTool {
  name: string;
  /** Returns the answer for the agent, or throws with a reason for the agent. */
  run(args: unknown): string | Promise<string>;
}
