import { CharAlignment } from './avatar';

/**
 * Events sent from the ElevenAgents server to the client (S2C)
 */
export interface AudioEventPayload {
  /** Can be missing, for example in a last chunk that only carries `is_final`. */
  audio_base_64?: string;
  event_id?: number;
  alignment?: CharAlignment;
  /** Last chunk of this answer. */
  is_final?: boolean;
}

export interface AudioServerMsg {
  type: 'audio';
  audio_event: AudioEventPayload;
}

export interface PingServerMsg {
  type: 'ping';
  ping_event: {
    event_id: number;
    ping_ms?: number;
  };
}

export interface InterruptionServerMsg {
  type: 'interruption';
  /** Audio with a lower event id belongs to the interrupted answer. */
  interruption_event: {
    event_id: number;
  };
}

export interface UserTranscriptServerMsg {
  type: 'user_transcript';
  user_transcription_event: {
    user_transcript: string;
  };
}

export interface AgentResponseServerMsg {
  type: 'agent_response';
  agent_response_event: {
    agent_response: string;
  };
}

/** The whole answer has been sent. Optional event: it must be switched on in the agent. */
export interface AgentResponseCompleteServerMsg {
  type: 'agent_response_complete';
}

export interface AgentCorrectionServerMsg {
  type: 'agent_response_correction';
  agent_response_correction_event: {
    corrected_agent_response: string;
  };
}

export interface VadScoreServerMsg {
  type: 'vad_score';
  vad_score_event?: {
    vad_score: number;
  };
}

export interface ClientToolCallServerMsg {
  type: 'client_tool_call';
  client_tool_call: {
    tool_name: string;
    tool_call_id: string;
    parameters?: unknown;
    event_id?: number;
    expects_response?: boolean;
  };
}

export interface MetadataServerMsg {
  type: 'conversation_initiation_metadata';
  conversation_initiation_metadata_event?: {
    conversation_id?: string;
    agent_output_audio_format?: string;
    user_input_audio_format?: string;
  };
}

export type ServerToClientMsg =
  | AudioServerMsg
  | PingServerMsg
  | InterruptionServerMsg
  | UserTranscriptServerMsg
  | AgentResponseServerMsg
  | AgentResponseCompleteServerMsg
  | AgentCorrectionServerMsg
  | VadScoreServerMsg
  | ClientToolCallServerMsg
  | MetadataServerMsg;

/**
 * Events sent from the client to the ElevenAgents server (C2S)
 */
export interface ClientInitMsg {
  type: 'conversation_initiation_client_data';
}

export interface UserAudioChunkMsg {
  user_audio_chunk: string;
}

export interface PongClientMsg {
  type: 'pong';
  event_id: number;
}

export interface ClientToolResultMsg {
  type: 'client_tool_result';
  tool_call_id: string;
  result: string;
  is_error: boolean;
}

export type ClientToServerMsg = ClientInitMsg | UserAudioChunkMsg | PongClientMsg | ClientToolResultMsg;
