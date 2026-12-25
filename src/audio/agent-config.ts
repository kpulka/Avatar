/**
 * Where the page finds its agent (docs/2). The settings of the agent itself are in agent_configs/.
 */
export interface AgentConfig {
  /** Identifier of the public or private agent */
  agentId: string;
  /** Base URL of the WebSocket endpoint */
  wssBaseUrl: string;
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  // The public build (npm run build:public) ships without an agent. The bundler removes the id from its output.
  agentId: import.meta.env.VITE_PUBLIC_DEMO === '1' ? '' : 'agent_9701maqm9w46fw4teaa8bma2ht1v',
  wssBaseUrl: 'wss://api.elevenlabs.io/v1/convai/conversation',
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
