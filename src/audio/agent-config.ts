/**
 * Integration config for the ElevenAgents conversational agent (docs/2)
 */
export interface AgentConfig {
  /** Identifier of the public or private agent */
  agentId: string;
  /** Base URL of the WebSocket endpoint */
  wssBaseUrl: string;
  /** Audio format of the microphone input */
  inputAudioFormat: 'pcm_16000';
  /** List of subscribed client events */
  clientEvents: string[];
  /** Name and role of the avatar */
  systemRole: string;
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  // The public build (npm run build:public) ships without an agent. The bundler removes the id from its output.
  agentId: import.meta.env.VITE_PUBLIC_DEMO === '1' ? '' : 'agent_9701maqm9w46fw4teaa8bma2ht1v',
  wssBaseUrl: 'wss://api.elevenlabs.io/v1/convai/conversation',
  inputAudioFormat: 'pcm_16000',
  clientEvents: [
    'audio',
    'interruption',
    'user_transcript',
    'agent_response',
    'ping',
    'vad_score',
    'agent_response_correction',
    'client_tool_call',
  ],
  systemRole: 'Conversational 3D Avatar Assistant',
};

export type AgentIdSource = 'url' | 'settings' | 'default';

/** Resolve URL, settings, and default agent IDs in order of precedence. */
export function resolveAgentId(
  storeValue: string | undefined,
  search: string = typeof window !== 'undefined' && window.location ? window.location.search : ''
): { id: string; source: AgentIdSource } {
  const fromUrl = new URLSearchParams(search).get('agent_id')?.trim();
  if (fromUrl) return { id: fromUrl, source: 'url' };
  const fromStore = storeValue?.trim();
  if (fromStore) return { id: fromStore, source: 'settings' };
  return { id: DEFAULT_AGENT_CONFIG.agentId, source: 'default' };
}
