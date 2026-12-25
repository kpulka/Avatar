import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { VOICE_ERROR_SLOTS } from '../src/app/copy';
import { EmbedBridge } from '../src/prod/embed-bridge';
import { createMemoryStorage } from './helpers/memory-storage';

class MockWindow extends EventTarget {
  public location = { search: '?agent_id=test-agent', origin: 'https://widget.example' };
  public self = this;
  public top = {};
  public parent: { postMessage: ReturnType<typeof vi.fn> } = { postMessage: vi.fn() };
}
class MockMessageEvent extends Event {
  public data: unknown;
  public origin: string | undefined;
  public source: unknown;
  constructor(init: { data?: unknown; origin?: string; source?: unknown }) {
    super('message');
    this.data = init.data;
    this.origin = init.origin;
    this.source = init.source ?? null;
  }
}
let mockWindow: MockWindow;
function send(data: unknown, origin: string | undefined, source: unknown = mockWindow.parent) {
  mockWindow.dispatchEvent(new MockMessageEvent({ data, origin, source }));
}
const connect = { type: 'avatar:connect' };

describe('EmbedBridge', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    mockWindow = new MockWindow();
    vi.stubGlobal('window', mockWindow);
    vi.stubGlobal('document', { referrer: '' });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('parses supported configuration and emits the ready contract', () => {
    const bridge = new EmbedBridge({}, { devMode: false });
    expect(bridge.getConfig()).toEqual({ agentId: 'test-agent', isIframe: true });
    bridge.notifyReady();
    expect(mockWindow.parent.postMessage).toHaveBeenCalledWith(
      { source: 'avatar_widget', action: 'avatar:ready', payload: { version: 1, config: bridge.getConfig() } },
      'https://widget.example'
    );
  });

  it('accepts same-origin parent messages and dispatches callbacks', () => {
    const onConnect = vi.fn(),
      onDisconnect = vi.fn(),
      onInterrupt = vi.fn(),
      onSay = vi.fn();
    new EmbedBridge({ onConnect, onDisconnect, onInterrupt, onSay }, { devMode: false });
    send(connect, 'https://widget.example');
    send({ type: 'avatar:disconnect' }, 'https://widget.example');
    send({ type: 'avatar:interrupt' }, 'https://widget.example');
    send({ type: 'avatar:say', text: ' hello ' }, 'https://widget.example');
    expect(onConnect).toHaveBeenCalledOnce();
    expect(onDisconnect).toHaveBeenCalledOnce();
    expect(onInterrupt).toHaveBeenCalledOnce();
    expect(onSay).toHaveBeenCalledWith('hello');
  });

  it('ignores messages from a source other than the parent', () => {
    const onConnect = vi.fn();
    new EmbedBridge({ onConnect }, { devMode: false, allowedOrigins: ['https://host.example'] });
    send(connect, 'https://host.example', {});
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('ignores messages when not framed', () => {
    const onConnect = vi.fn();
    mockWindow.parent = mockWindow as unknown as MockWindow['parent'];
    new EmbedBridge({ onConnect }, { devMode: false });
    send(connect, 'https://widget.example');
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('does not trust the document referrer or an empty origin', () => {
    vi.stubGlobal('document', { referrer: 'https://other.example/page' });
    const onConnect = vi.fn();
    new EmbedBridge({ onConnect }, { devMode: false });
    send(connect, 'https://other.example');
    send(connect, undefined);
    send(connect, '');
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('ignores remote agent selection', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    const onConnect = vi.fn();
    new EmbedBridge({ onConnect }, { devMode: false });
    send({ type: 'avatar:set_agent', agentId: 'agent_x' }, 'https://widget.example');
    expect(onConnect).not.toHaveBeenCalled();
    expect(storage.getItem('elevenlabs_agent_id')).toBeNull();
  });

  it.each([false, true])('enables wildcard only when devMode is %s', (devMode) => {
    mockWindow.location.search = '?allow_any_origin=1';
    const onConnect = vi.fn();
    const bridge = new EmbedBridge({ onConnect }, { devMode });
    send(connect, 'https://other.example');
    expect(onConnect).toHaveBeenCalledTimes(devMode ? 1 : 0);
    bridge.emit('x');
    expect(mockWindow.parent.postMessage.mock.calls[0]?.[1]).toBe(devMode ? '*' : 'https://widget.example');
  });

  it('posts to each configured origin before a trusted message and then replies to its origin', () => {
    const bridge = new EmbedBridge({}, { devMode: false, allowedOrigins: ['https://a.example', 'https://b.example'] });
    bridge.emit('ready');
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- test double / mock typing: the value comes from an untyped mock or JSON fixture
    expect(mockWindow.parent.postMessage.mock.calls.map((call) => call[1])).toEqual(['https://a.example', 'https://b.example']);
    mockWindow.parent.postMessage.mockClear();
    send(connect, 'https://b.example');
    bridge.emit('ping');
    expect(mockWindow.parent.postMessage).toHaveBeenCalledOnce();
    expect(mockWindow.parent.postMessage.mock.calls[0]?.[1]).toBe('https://b.example');
  });

  it('reads the parent origin list from the URL', () => {
    mockWindow.location.search = '?parent_origin=https://host.example,https://second.example';
    const bridge = new EmbedBridge({}, { devMode: false });
    expect(bridge.isOriginTrusted('https://second.example')).toBe(true);
    expect(bridge.isOriginTrusted('https://other.example')).toBe(false);
  });

  describe('parents fixed at build time (VITE_EMBED_ORIGINS)', () => {
    const FIXED = 'https://a.example, https://b.example/some/page';
    const own = 'https://widget.example';
    const targets = () => mockWindow.parent.postMessage.mock.calls.map((call) => call[1] as string);

    it.each<[string, string, string, string[]]>([
      ['no wish in the address: the whole list', FIXED, '', ['https://a.example', 'https://b.example']],
      ['the address narrows it', FIXED, '?parent_origin=https://b.example', ['https://b.example']],
      ['the address cannot widen it', FIXED, '?parent_origin=https://b.example,https://evil.example', ['https://b.example']],
      ['nothing in common: nobody', FIXED, '?parent_origin=https://evil.example', []],
      ['the own origin has no special right', FIXED, `?parent_origin=${own}`, []],
      ['an address that cannot be read: nobody', FIXED, '?parent_origin=evil', []],
      ['a list that cannot be read: nobody', 'a.example', '', []],
      ['a list that cannot be read, and a wish: nobody', 'a.example', '?parent_origin=https://a.example', []],
      ['not set: the address decides, as before', '', '?parent_origin=https://evil.example', ['https://evil.example']],
      ['not set and no wish: the own origin, as before', '', '', [own]],
    ])('%s', (_name, fixed, search, trusted) => {
      vi.stubEnv('VITE_EMBED_ORIGINS', fixed);
      // The way out for developers must not open a list either.
      mockWindow.location.search = fixed ? `${search || '?'}&allow_any_origin=1` : search;
      const onConnect = vi.fn();
      const bridge = new EmbedBridge({ onConnect }, { devMode: true });
      bridge.notifyConversation({ state: 'started', conversationId: 'conv_1' });
      expect(targets()).toEqual(trusted);
      const everybody = ['https://a.example', 'https://b.example', 'https://evil.example', own];
      for (const origin of everybody) send(connect, origin);
      expect(onConnect).toHaveBeenCalledTimes(trusted.length);
      expect(everybody.filter((origin) => bridge.isOriginTrusted(origin)).sort()).toEqual([...trusted].sort());
    });
  });

  describe('what the console tells the developer', () => {
    const warnings = () => vi.mocked(console.warn).mock.calls.map(([text]) => String(text));

    it('a frame that nobody can talk to says so once', () => {
      const bridge = new EmbedBridge({}, { devMode: false });
      bridge.notifyReady();
      bridge.notifyPhase('live');
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]).toContain('parent_origin');
    });

    it('a frame without an agent says so once', () => {
      mockWindow.location.search = '?agent_id=%20&parent_origin=https://host.example';
      const bridge = new EmbedBridge({}, { devMode: false });
      expect(bridge.getConfig().agentId).toBeUndefined();
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]).toContain('agent_id');
    });

    it('a parent of the same origin, a named parent and a page without a frame need no hint', () => {
      Object.assign(mockWindow.parent, { location: { origin: 'https://widget.example' } });
      new EmbedBridge({}, { devMode: false });
      mockWindow.location.search = '?agent_id=x&parent_origin=https://host.example';
      new EmbedBridge({}, { devMode: false });
      mockWindow = new MockWindow();
      mockWindow.top = mockWindow;
      mockWindow.location.search = '';
      vi.stubGlobal('window', mockWindow);
      new EmbedBridge({}, { devMode: false });
      expect(warnings()).toEqual([]);
    });
  });

  it('tells the host the phase, the conversation and every error in one form', () => {
    const bridge = new EmbedBridge({}, { devMode: false });
    const ended = { state: 'ended', conversationId: null, reason: 'visitor', durationSec: 3.2 } as const;
    bridge.notifyPhase('reconnecting');
    bridge.notifyConversation(ended);
    bridge.notifyError('mic-denied', 'A sentence.');
    bridge.notifyError('avatar-missing', 'No avatar.', 'No avatar.');
    const sent = mockWindow.parent.postMessage.mock.calls.map(([message]) => message as { action: string; payload: unknown });
    expect(sent.map(({ action, payload }) => [action, payload])).toEqual([
      ['avatar:phase', { phase: 'reconnecting' }],
      ['avatar:conversation', ended],
      ['avatar:error', { error: 'mic-denied', code: 'mic-denied', message: 'A sentence.' }],
      ['avatar:error', { error: 'No avatar.', code: 'avatar-missing', message: 'No avatar.' }],
    ]);
  });

  it('sends nothing when the page is not framed', () => {
    const postMessage = vi.fn();
    Object.assign(mockWindow, { postMessage, parent: mockWindow, top: mockWindow });
    new EmbedBridge({}, { devMode: false }).notifyReady();
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('truncates speech to 500 characters', () => {
    const onSay = vi.fn();
    new EmbedBridge({ onSay }, { devMode: false });
    send({ type: 'avatar:say', text: 'x'.repeat(600) }, 'https://widget.example');
    expect(onSay).toHaveBeenCalledOnce();
    expect(onSay).toHaveBeenCalledWith('x'.repeat(500));
  });

  it('dispose() removes the window message listener and is idempotent', () => {
    const onConnect = vi.fn();
    const bridge = new EmbedBridge({ onConnect }, { devMode: false });

    send(connect, 'https://widget.example');
    expect(onConnect).toHaveBeenCalledOnce();

    bridge.dispose();
    send(connect, 'https://widget.example');
    expect(onConnect).toHaveBeenCalledOnce();

    expect(() => bridge.dispose()).not.toThrow();
  });
});

describe('the guide for customers (docs/8-embedding.md)', () => {
  const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const guide = read('docs/8-embedding.md');

  it('shows the example page as it is, in at most 200 lines', () => {
    expect(guide).toContain(`\`\`\`html\n${read('public/embed-example.html')}\`\`\``);
    expect(guide.trimEnd().split('\n').length).toBeLessThanOrEqual(200);
  });

  it('names every command, every event and every error code', () => {
    const bridge = read('src/prod/embed-bridge.ts');
    const names = [...new Set([...bridge.matchAll(/'(avatar:[a-z_]+)'/g)].map((match) => match[1] as string))];
    expect(names.length).toBeGreaterThanOrEqual(10);
    const codes = ['avatar-missing', ...Object.keys(VOICE_ERROR_SLOTS)];
    expect([...names, ...codes].filter((name) => !guide.includes(`\`${name}\``))).toEqual([]);
  });
});
