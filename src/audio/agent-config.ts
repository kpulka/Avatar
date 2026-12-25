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
  // This id is public, like everything here. So the agent behind it must have no access to private data (no mail, no
  // calendar, no notes) and needs the limits of agent_configs/avatar.json.
  // The public build (npm run build:public) ships without an agent. The bundler removes the id from its output.
  agentId: import.meta.env.VITE_PUBLIC_DEMO === '1' ? '' : 'agent_9701maqm9w46fw4teaa8bma2ht1v',
  wssBaseUrl: 'wss://api.elevenlabs.io/v1/convai/conversation',
};

export type AgentIdSource = 'url' | 'settings' | 'default' | 'none';

/**
 * The agent that a call would use, and where its id comes from: the address, then the settings, then the build.
 * In a frame of another page only the address counts. Otherwise the owner of the build would pay for the visitors of
 * strangers, or an id that somebody saved in this browser would answer on the page of a customer.
 */
export function resolveAgentId(
  storeValue: string | undefined,
  search: string = typeof window !== 'undefined' && window.location ? window.location.search : '',
  isFramed: boolean = typeof window !== 'undefined' && window.self !== window.top
): { id: string; source: AgentIdSource } {
  const fromUrl = new URLSearchParams(search).get('agent_id')?.trim();
  if (fromUrl) return { id: fromUrl, source: 'url' };
  if (isFramed) return { id: '', source: 'none' };
  const byDefault = DEFAULT_AGENT_CONFIG.agentId;
  const fromStore = storeValue?.trim();
  // Without a stored value the settings hand back the default.
  if (fromStore && fromStore !== byDefault) return { id: fromStore, source: 'settings' };
  return { id: byDefault, source: byDefault ? 'default' : 'none' };
}
