import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveAgentId, DEFAULT_AGENT_CONFIG } from '../src/audio/agent-config';
import { SettingsStore } from '../src/app/store/settings-store';
import { createMemoryStorage } from './helpers/memory-storage';

describe('resolveAgentId', () => {
  it('prefers a non-empty URL parameter', () => {
    expect(resolveAgentId('agent_store', '?agent_id=agent_url')).toEqual({ id: 'agent_url', source: 'url' });
  });
  it('falls back to the store value', () => {
    expect(resolveAgentId('agent_store', '')).toEqual({ id: 'agent_store', source: 'settings' });
  });
  it('ignores blank values and falls back to the default', () => {
    expect(resolveAgentId('   ', '?agent_id=%20')).toEqual({ id: DEFAULT_AGENT_CONFIG.agentId, source: 'default' });
  });
  it('the default that the settings hand back was not stored by anybody', () => {
    expect(resolveAgentId(DEFAULT_AGENT_CONFIG.agentId, '').source).toBe('default');
  });
});

describe('agent id persistence', () => {
  it('a saved agent survives an unrelated settings write and a reload', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setStudio('agentId', 'agent_byo123');
    store.setUser('volume', 0.5);
    expect(store.getEffective('agentId')).toBe('agent_byo123');
    const reloaded = new SettingsStore(storage);
    expect(reloaded.getEffective('agentId')).toBe('agent_byo123');
  });
  it.each(['avatar_settings_v1', 'elevenlabs_agent_id'])(
    'the retired default agent that an older version stored in %s is forgotten',
    (key) => {
      // Older versions stored every setting, also those that nobody had changed.
      const old = 'agent_4901m0gnjzpctesttesttest';
      const storage = createMemoryStorage();
      storage.setItem(key, key === 'avatar_settings_v1' ? JSON.stringify({ schemaVersion: 1, studio: { agentId: old } }) : old);
      expect(resolveAgentId(new SettingsStore(storage).getEffective('agentId'), '').source).toBe('default');
    }
  );
  it('no key but the present entry gets the id', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setStudio('agentId', 'agent_byo123');
    expect(Object.keys(storage.dump())).toEqual(['avatar_settings_v1']);
  });
});

describe('public build', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** The switch is read when the module is loaded, so every case loads the modules anew. */
  async function load(publicDemo: string) {
    vi.stubEnv('VITE_PUBLIC_DEMO', publicDemo);
    vi.resetModules();
    const config = await import('../src/audio/agent-config');
    const settings = await import('../src/app/store/settings-store');
    return { ...config, ...settings };
  }

  it('ships no default agent, and an agent of the visitor still wins', async () => {
    const { DEFAULT_AGENT_CONFIG, SettingsStore, resolveAgentId } = await load('1');
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    const idOf = (from: InstanceType<typeof SettingsStore>, search = '') => resolveAgentId(from.getEffective('agentId'), search).id;
    // Lengths, so that a failure never prints the id into a log.
    expect(DEFAULT_AGENT_CONFIG.agentId.length).toBe(0);
    expect(idOf(store).length).toBe(0);
    expect(idOf(store, '?agent_id=agent_url')).toBe('agent_url');
    store.setStudio('agentId', 'agent_byo123');
    expect(idOf(store)).toBe('agent_byo123');
    store.setStudio('agentId', '');
    expect(idOf(store).length).toBe(0);
    expect(idOf(new SettingsStore(storage)).length).toBe(0);
  });

  it.each([
    ['the public build', '1', ''],
    ['the public build, an id stored', '1', 'agent_stored'],
    ['the normal build', '', ''],
    ['the normal build, an id stored', '', 'agent_stored'],
  ])('in a frame only the address names the agent: %s', async (_name, publicDemo, stored) => {
    const { SettingsStore, resolveAgentId } = await load(publicDemo);
    const store = new SettingsStore(createMemoryStorage());
    if (stored) store.setStudio('agentId', stored);
    const inFrame = (search: string) => {
      const { id, source } = resolveAgentId(store.getEffective('agentId'), search, true);
      return [id.length, source]; // the length, so that a failure never prints the id of the owner
    };
    expect(inFrame('')).toEqual([0, 'none']);
    expect(inFrame('?agent_id=')).toEqual([0, 'none']);
    expect(inFrame('?agent_id=%20')).toEqual([0, 'none']);
    expect(inFrame('?agent_id=agent_url')).toEqual([9, 'url']);
    const outside = resolveAgentId(store.getEffective('agentId'), '', false).source;
    expect(outside).toBe(stored ? 'settings' : publicDemo ? 'none' : 'default');
  });

  it('keeps the default agent in every other build', async () => {
    const { DEFAULT_AGENT_CONFIG } = await load('');
    expect(DEFAULT_AGENT_CONFIG.agentId.length).toBeGreaterThan(0);
  });
});
