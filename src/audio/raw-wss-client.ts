import { ServerToClientMsg, ClientToServerMsg, AudioEventPayload, UserAudioChunkMsg } from '../types/audio';
import type { VoiceBackendEvents, VoiceToolCall } from '../types/voice';
import { DEFAULT_AGENT_CONFIG } from './agent-config';

const MAX_RECONNECT_ATTEMPTS = 5;
/** A connection must have been live this long before the attempts are given back. */
const STABLE_MS = 10_000;

/** The words of a close message that names the longest duration of a call. Nobody has recorded the real one yet. */
const TIME_LIMIT = /time[ _-]limit|max(imum)?[ _-](call[ _-]|conversation[ _-])?duration/i;

/** The words of a close message when the credits, the calls of the day or the calls at the same time are used up. */
const USED_UP = /quota|credits?\b|(daily|call|concurren\w*)[ _-](call[ _-])?limit/i;

type EndReason = Parameters<VoiceBackendEvents['ended']>[0];

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface WssClientCallbacks {
  onAudioChunk?: (payload: AudioEventPayload) => void;
  /** Audio with a lower event id than this belongs to the interrupted answer. */
  onInterruption?: (firstValidEventId: number) => void;
  /** The whole answer has been sent (`agent_response_complete`). */
  onReplyDone?: () => void;
  onToolCall?: (call: VoiceToolCall) => void;
  /** The call is over and nothing is tried again. The cause is in the console. */
  onEnded?: (reason: EndReason) => void;
  onUserTranscript?: (text: string) => void;
  onAgentResponse?: (text: string) => void;
  onAgentCorrection?: (correctedText: string) => void;
  onVadScore?: (score: number) => void;
  onStateChange?: (state: ConnectionState) => void;
  /** The agent has greeted: a conversation has begun. Everything in it can be missing. */
  onMetadata?: (meta: { conversationId?: string; outputFormat?: string; inputFormat?: string }) => void;
}

/**
 * Listens at the socket of one call. It never gets what goes out, only type and size: the sound of the microphone
 * cannot reach it.
 */
export interface WireTap {
  connecting(): void;
  opened(): void;
  failed(): void;
  /** The message as it came, before anybody has read it. */
  received(data: unknown): void;
  sent(type: string, bytes: number): void;
  closed(code: number, reason: string): void;
  /** The call is over. `page`: this side has ended it, for the visitor or because of a limit. */
  ended(by: EndReason | 'page'): void;
}

/** The words of the server can hold anything, also an id, so only their kind is printed and recorded. */
export function kindOfReason(reason: string): string {
  if (reason === '') return 'none';
  if (/quota|credit|limit|exceed/i.test(reason)) return 'limit';
  if (/auth|allow|forbid|permission|denied/i.test(reason)) return 'refused';
  if (/time|idle|inactiv/i.test(reason)) return 'timeout';
  return 'other';
}

/** The name of a sound format of the service, or `other`: the field can hold anything, also an id. */
export function formatName(name: string): string {
  return /^(pcm|mp3|opus|ulaw|alaw)_\d{4,6}(_\d{1,3})?$/.test(name) ? name : 'other';
}

export class RawWssClient {
  private ws: WebSocket | null = null;
  private agentId: string;
  private callbacks: WssClientCallbacks;

  private state: ConnectionState = 'disconnected';
  private intentionalClose = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  /** The present attempt has failed. The words of the browser are not kept: they can name the address with the id. */
  private hasSocketError = false;
  /** When the present connection received its metadata, or null before that. */
  private liveSinceMs: number | null = null;

  constructor(
    agentId = DEFAULT_AGENT_CONFIG.agentId,
    callbacks: WssClientCallbacks = {},
    private readonly tap?: WireTap
  ) {
    this.agentId = agentId;
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: WssClientCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  /** Starts a new call. It inherits nothing from the call before, so all attempts are available. */
  public connect(agentId?: string): void {
    if (agentId) this.agentId = agentId;

    this.intentionalClose = false;
    this.reconnectAttempts = 0;
    this.hasSocketError = false;
    this.clearReconnectTimer();
    // Without this a socket of the call before would stay open unseen.
    const old = this.ws;
    this.ws = null;
    old?.close(1000, 'Replaced by a new connection');
    this.open();
  }

  /** Opens the next connection of the present call. */
  private open(): void {
    this.liveSinceMs = null;
    this.tap?.connecting();
    this.setState(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    try {
      const socket = new WebSocket(`${DEFAULT_AGENT_CONFIG.wssBaseUrl}?agent_id=${encodeURIComponent(this.agentId)}`);
      this.ws = socket;
      this.bindSocketEvents(socket);
    } catch {
      this.handleSocketFailure();
    }
  }

  private bindSocketEvents(socket: WebSocket): void {
    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.tap?.opened();
      this.setState('connected');
      this.sendJson({ type: 'conversation_initiation_client_data' });
    };

    socket.onmessage = (event: MessageEvent) => {
      if (this.ws !== socket) return;
      this.tap?.received(event.data);
      let msg: ServerToClientMsg;
      try {
        msg = JSON.parse(event.data as string) as ServerToClientMsg;
      } catch {
        console.warn('[RawWssClient] A message is no JSON.'); // the error would quote it
        return;
      }
      try {
        this.handleServerMessage(msg);
      } catch (err) {
        console.error('[RawWssClient] A message handler failed:', err);
      }
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      this.tap?.failed();
      this.hasSocketError = true;
      console.warn('[RawWssClient] WebSocket connection error');
    };

    socket.onclose = (event: CloseEvent) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.tap?.closed(event.code, event.reason);
      if (this.intentionalClose) {
        this.setState('disconnected');
        return;
      }
      // The agent has ended the call. A reconnect would be a new conversation that the owner pays for.
      const isTimeUp = TIME_LIMIT.test(event.reason);
      // Whatever the code is: a new attempt would be refused too.
      if (!isTimeUp && USED_UP.test(event.reason)) {
        this.fail('no-calls-left', `The voice agent has no calls left (code ${event.code}, limit).`);
        return;
      }
      if ((event.code === 1000 || isTimeUp) && this.liveSinceMs !== null) {
        this.tap?.ended('agent');
        this.setState('disconnected');
        this.callbacks.onEnded?.(isTimeUp ? 'time-limit' : 'agent');
        return;
      }
      const fatal = event.code === 1008 || (event.code >= 3000 && event.code < 5000); // 3000: the login or the domain is missing
      if (fatal) {
        const context = this.hasSocketError ? ' WebSocket connection error.' : '';
        this.fail('rejected', `The voice agent rejected the connection (code ${event.code}, ${kindOfReason(event.reason)}).${context}`);
        return;
      }
      // The metadata alone gives nothing back: a server that greets and drops would be called forever.
      if (this.liveSinceMs !== null && performance.now() - this.liveSinceMs >= STABLE_MS) this.reconnectAttempts = 0;
      this.scheduleReconnect();
    };
  }

  private handleServerMessage(msg: ServerToClientMsg): void {
    switch (msg.type) {
      case 'audio': {
        const audioEvent = msg.audio_event;
        if (audioEvent && this.callbacks.onAudioChunk) {
          this.callbacks.onAudioChunk(audioEvent);
        }
        break;
      }

      case 'ping': {
        const pingEvent = msg.ping_event;
        if (pingEvent && typeof pingEvent.event_id === 'number') {
          this.sendJson({ type: 'pong', event_id: pingEvent.event_id });
        }
        break;
      }

      case 'interruption': {
        // The sound has to stop even when the id is missing. 0 marks no audio as old.
        const eventId = msg.interruption_event?.event_id;
        this.callbacks.onInterruption?.(typeof eventId === 'number' ? eventId : 0);
        break;
      }

      case 'agent_response_complete':
        this.callbacks.onReplyDone?.();
        break;

      case 'client_tool_call': {
        const call = msg.client_tool_call;
        if (call) {
          this.callbacks.onToolCall?.({
            id: call.tool_call_id,
            name: call.tool_name,
            args: call.parameters,
            expectsResult: call.expects_response !== false, // when the server does not say it, the agent waits
          });
        }
        break;
      }

      case 'user_transcript': {
        const transcript = msg.user_transcription_event?.user_transcript;
        if (transcript && this.callbacks.onUserTranscript) {
          this.callbacks.onUserTranscript(transcript);
        }
        break;
      }

      case 'agent_response': {
        const response = msg.agent_response_event?.agent_response;
        if (response && this.callbacks.onAgentResponse) {
          this.callbacks.onAgentResponse(response);
        }
        break;
      }

      case 'agent_response_correction': {
        const corrected = msg.agent_response_correction_event?.corrected_agent_response;
        if (corrected && this.callbacks.onAgentCorrection) {
          this.callbacks.onAgentCorrection(corrected);
        }
        break;
      }

      case 'vad_score': {
        const score = msg.vad_score_event?.vad_score;
        if (typeof score === 'number' && this.callbacks.onVadScore) {
          this.callbacks.onVadScore(score);
        }
        break;
      }

      case 'conversation_initiation_metadata': {
        // The message itself means that a conversation has begun, also without its details.
        this.liveSinceMs = performance.now();
        this.hasSocketError = false;
        const meta = msg.conversation_initiation_metadata_event;
        const id: unknown = meta?.conversation_id;
        this.callbacks.onMetadata?.({
          conversationId: typeof id === 'string' && id !== '' ? id : undefined,
          outputFormat: meta?.agent_output_audio_format,
          inputFormat: meta?.user_input_audio_format,
        });
        break;
      }

      default:
        // Other notifications (for example agent_response_metadata)
        break;
    }
  }

  public sendUserAudio(base64Chunk: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const msg: UserAudioChunkMsg = {
        user_audio_chunk: base64Chunk,
      };
      this.sendJson(msg);
    }
  }

  public sendToolResult(id: string, result: string, isError: boolean): void {
    this.sendJson({ type: 'client_tool_result', tool_call_id: id, result, is_error: isError });
  }

  public disconnect(): void {
    if (this.state !== 'disconnected') this.tap?.ended('page');
    this.intentionalClose = true;
    this.reconnectAttempts = 0;
    this.hasSocketError = false;
    this.clearReconnectTimer();
    const socket = this.ws;
    this.ws = null;
    socket?.close(1000, 'Intentional client disconnect');
    this.setState('disconnected');
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      const context = this.hasSocketError ? ' (WebSocket connection error)' : '';
      this.fail('unreachable', `Could not reach the voice agent after ${MAX_RECONNECT_ATTEMPTS} attempts${context}.`);
      return;
    }
    this.reconnectAttempts++;

    // Exponential backoff: 1s, 2s, 4s, 8s, max 16s
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts - 1), 16000);
    console.debug(`[RawWssClient] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})...`);

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalClose) this.open();
    }, delay);
    // Reported after the timer is set, so that a disconnect() from inside the report cancels it.
    this.setState('reconnecting');
  }

  private handleSocketFailure(): void {
    this.tap?.failed();
    this.hasSocketError = true;
    console.error('[RawWssClient] The browser could not open the socket.');
    if (!this.intentionalClose) {
      this.scheduleReconnect();
    } else {
      this.setState('disconnected');
    }
  }

  private fail(reason: EndReason, message: string): void {
    console.error(`[RawWssClient] ${message}`);
    this.clearReconnectTimer();
    this.tap?.ended(reason);
    this.setState('disconnected');
    this.callbacks.onEnded?.(reason);
  }

  private sendJson(msg: ClientToServerMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const text = JSON.stringify(msg);
      this.ws.send(text);
      this.tap?.sent('type' in msg ? msg.type : 'user_audio_chunk', text.length);
    }
  }

  private setState(state: ConnectionState): void {
    this.state = state;
    if (this.callbacks.onStateChange) {
      this.callbacks.onStateChange(state);
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  public getState(): ConnectionState {
    return this.state;
  }
}
