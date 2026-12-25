/** Version of the messages. It grows when a host has to change something; new fields and events do not count. */
const PROTOCOL_VERSION = 1;
const GUIDE = 'See docs/8-embedding.md.';

export interface EmbedConfig {
  /** From the address only: nobody else can choose the agent of a frame. */
  agentId?: string;
  isIframe: boolean;
}

export interface EmbedBridgeCallbacks {
  onConnect?: () => void;
  onDisconnect?: () => void;
  onInterrupt?: () => void;
  onSay?: (text: string) => void;
}

export interface EmbedBridgeOptions {
  /**
   * The only parents that this build accepts; ?parent_origin can narrow the list, never widen it.
   * Default: VITE_EMBED_ORIGINS. Without a list ?parent_origin decides, and without that only the own origin counts.
   */
  allowedOrigins?: string[];
  /** Dev-only escape hatch. Defaults to import.meta.env.DEV. */
  devMode?: boolean;
}

const MAX_SAY_CHARS = 500;

/** Accepts messages only from the direct parent of a framed widget and a trusted origin. */
export class EmbedBridge {
  private callbacks: EmbedBridgeCallbacks = {};
  private config: EmbedConfig;
  /** Empty: nobody, not even the own origin. */
  private readonly trustedOrigins: Set<string>;
  private readonly allowAnyOrigin: boolean;
  private lastTrustedOrigin: string | null = null;
  private messageListener: ((event: MessageEvent) => void) | null = null;

  constructor(callbacks: EmbedBridgeCallbacks = {}, options: EmbedBridgeOptions = {}) {
    this.callbacks = callbacks;
    this.config = this.parseConfigFromUrl();

    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const devMode = options.devMode ?? import.meta.env.DEV;
    const fixed = options.allowedOrigins ?? EmbedBridge.fixedParents();
    const isAnyAsked = params?.get('allow_any_origin') === '1' || params?.get('allow_any_origin') === 'true';
    this.allowAnyOrigin = devMode && !fixed && isAnyAsked;
    this.trustedOrigins = EmbedBridge.chooseParents(fixed, params?.get('parent_origin') ?? '');
    this.explainSetup(fixed !== undefined);

    this.setupMessageListener();
  }

  /** Normalizes a URL/parameter down to the origin only; returns '' when it cannot be parsed. */
  private static normalizeOrigin(value: string): string {
    try {
      const origin = new URL(value).origin;
      return origin === 'null' ? '' : origin;
    } catch {
      return '';
    }
  }

  private static parseOriginList(entries: string[]): string[] {
    return entries.map((entry) => EmbedBridge.normalizeOrigin(entry.trim())).filter((entry) => entry.length > 0);
  }

  /** The list of the build. `undefined`: none was given. One that cannot be read is a list all the same, and trusts nobody. */
  private static fixedParents(): string[] | undefined {
    const list: unknown = import.meta.env.VITE_EMBED_ORIGINS;
    return typeof list === 'string' && list.trim() !== '' ? list.split(',') : undefined;
  }

  private static chooseParents(fixed: string[] | undefined, wish: string): Set<string> {
    const wished = EmbedBridge.parseOriginList(wish.split(','));
    if (fixed) {
      const allowed = EmbedBridge.parseOriginList(fixed);
      return new Set(wish.trim() === '' ? allowed : allowed.filter((origin) => wished.includes(origin)));
    }
    if (wished.length > 0) return new Set(wished);
    return new Set(typeof window === 'undefined' ? [] : [window.location.origin]);
  }

  /** What a developer gets wrong first. Without these lines the frame would only be silent. */
  private explainSetup(isListFixed: boolean): void {
    if (!this.config.isIframe) return;
    if (!this.config.agentId) {
      console.warn(`[EmbedBridge] No agent_id in the address of the frame, so no conversation can start. ${GUIDE}`);
    }
    if (this.allowAnyOrigin || this.canReachParent()) return;
    const cause = isListFixed
      ? 'This build accepts only the parents in VITE_EMBED_ORIGINS, and parent_origin can only narrow that list.'
      : 'Add parent_origin=<origin of your page> to the address of the frame.';
    console.warn(`[EmbedBridge] This frame trusts no parent, so your page gets no events and cannot send commands. ${cause} ${GUIDE}`);
  }

  /** False when no parent can be right: nobody is trusted, or only the own origin and the parent has another one. */
  private canReachParent(): boolean {
    const own = window.location.origin;
    if ([...this.trustedOrigins].some((origin) => origin !== own)) return true;
    try {
      return this.trustedOrigins.has(window.parent.location.origin); // throws for another origin
    } catch {
      return false;
    }
  }

  public parseConfigFromUrl(): EmbedConfig {
    if (typeof window === 'undefined') {
      return { isIframe: false };
    }

    const params = new URLSearchParams(window.location.search);
    const isIframe = window.self !== window.top;

    return {
      agentId: params.get('agent_id')?.trim() || undefined,
      isIframe,
    };
  }

  public getConfig(): EmbedConfig {
    return this.config;
  }

  public setCallbacks(callbacks: EmbedBridgeCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  /** Only a direct parent of a framed widget can control it. */
  public isSourceTrusted(source: MessageEventSource | null | undefined): boolean {
    if (typeof window === 'undefined') return false;
    const parent = window.parent;
    if (!parent || parent === window) return false;
    return source === parent;
  }

  public isOriginTrusted(origin: string | undefined): boolean {
    if (!origin) return false;
    if (this.allowAnyOrigin) return true;
    return this.trustedOrigins.has(origin);
  }

  private targetOrigins(): string[] {
    if (this.allowAnyOrigin) return ['*'];
    if (this.lastTrustedOrigin) return [this.lastTrustedOrigin];
    return [...this.trustedOrigins];
  }

  private setupMessageListener(): void {
    if (typeof window === 'undefined') return;

    this.messageListener = (event: MessageEvent) => {
      if (!this.isSourceTrusted(event.source)) return;
      // event.data is untrusted input from another window: treat it as unknown and narrow it.
      const raw: unknown = event.data;
      if (!raw || typeof raw !== 'object') return;
      const data = raw as { type?: unknown; text?: unknown };

      if (!this.isOriginTrusted(event.origin)) {
        console.warn(`[EmbedBridge] Rejected message from untrusted origin '${event.origin ?? '(missing)'}'. ${GUIDE}`);
        return;
      }

      this.lastTrustedOrigin = event.origin;

      switch (data.type) {
        case 'avatar:connect':
          this.callbacks.onConnect?.();
          break;
        case 'avatar:disconnect':
          this.callbacks.onDisconnect?.();
          break;
        case 'avatar:interrupt':
          this.callbacks.onInterrupt?.();
          break;
        case 'avatar:say':
          if (typeof data.text === 'string') {
            let text = data.text.trim();
            if (text.length > MAX_SAY_CHARS) {
              console.warn(`[EmbedBridge] avatar:say truncated to ${MAX_SAY_CHARS} chars.`);
              text = text.slice(0, MAX_SAY_CHARS);
            }
            if (text) this.callbacks.onSay?.(text);
          }
          break;
      }
    };
    window.addEventListener('message', this.messageListener);
  }

  /** Removes the window message listener. Idempotent. */
  public dispose(): void {
    if (this.messageListener && typeof window !== 'undefined') {
      window.removeEventListener('message', this.messageListener);
    }
    this.messageListener = null;
  }

  /** Sends an event to the page around the frame, if it is trusted. Without a frame there is nobody to tell. */
  public emit(action: string, payload?: unknown): void {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) return;
    const message = { source: 'avatar_widget', action, payload };
    for (const target of this.targetOrigins()) window.parent.postMessage(message, target);
  }

  public notifyReady(): void {
    this.emit('avatar:ready', { version: PROTOCOL_VERSION, config: this.config });
  }

  public notifyStateChange(state: string): void {
    this.emit('avatar:state_change', { state });
  }

  public notifyPhase(phase: string): void {
    this.emit('avatar:phase', { phase });
  }

  /** Carries the id of the conversation, which opens its history to the owner of the agent. It never goes to the console. */
  public notifyConversation(report: { state: 'started' | 'ended'; conversationId: string | null }): void {
    this.emit('avatar:conversation', report);
  }

  public notifyTranscript(speaker: 'user' | 'agent', text: string): void {
    this.emit('avatar:transcript', { speaker, text });
  }

  /** `error` is the field of older hosts. Before there were codes it held a sentence when the avatar was missing. */
  public notifyError(code: string, message: string, error = code): void {
    this.emit('avatar:error', { error, code, message });
  }
}
