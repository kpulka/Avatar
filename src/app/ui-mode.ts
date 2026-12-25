/**
 * UI mode: `user` (default) and `studio` (tools) — Phase 11.
 *
 * Studio access: `?studio=1` or the Ctrl+Shift+D shortcut; the choice persists in `user.uiMode`.
 * Effect: `body[data-mode]` (layer visibility via CSS).
 *
 * A locked `uiMode` keeps visitors in the user layer: a stored `studio` and the shortcut do not count, only the
 * address `?studio=1` opens the Studio. Leaving the Studio always works.
 * In a frame of another page the Studio does not exist without `?studio=1`: the visitors there are not its users.
 */
import { SettingsStore } from './store/settings-store';
import { UiMode } from './store/settings-schema';
import { Unsub } from './events';

export type { UiMode };

export interface UiModeEnv {
  /** Query string (e.g. window.location.search) — injected for tests. */
  search: string;
  /** Element on which we set data-mode (usually document.body). */
  body: { setAttribute(name: string, value: string): void };
  /** The page stands in a frame of another page. */
  isFramed?: boolean;
}

export interface KeyboardTarget {
  addEventListener(type: 'keydown', handler: (event: KeyboardEventLike) => void): void;
  removeEventListener?(type: 'keydown', handler: (event: KeyboardEventLike) => void): void;
}

export interface KeyboardEventLike {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  target: unknown;
  preventDefault?(): void;
}

export interface UiModeController {
  getMode(): UiMode;
  set(mode: UiMode): void;
  toggle(): void;
  /** False in a frame whose address does not ask for the Studio: then no control may offer it. */
  canOpenStudio(): boolean;
  onChange(listener: (mode: UiMode) => void): Unsub;
  apply(): void;
  attachShortcut(target: KeyboardTarget): Unsub;
}

/** Whether a keyboard event target is a text-entry control (global shortcuts must not fire there). */
export function isEditableTarget(target: unknown): boolean {
  if (target === null || typeof target !== 'object') return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  const tag = (element.tagName ?? '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || element.isContentEditable === true;
}

export function createUiMode(store: SettingsStore, env: UiModeEnv): UiModeController {
  const fromUrl = new URLSearchParams(env.search).get('studio') === '1';
  const canOpenStudio = fromUrl || !env.isFramed;
  const isLocked = (): boolean => store.isLocked('uiMode');
  // ?studio=1 is session-only (Phase 11.2): a shared link must not turn later visits into Studio.
  // Locked: only ?studio=1 opens the Studio. That is also the way back to the lock itself.
  let mode: UiMode = fromUrl ? 'studio' : isLocked() || !canOpenStudio ? 'user' : store.getEffective<UiMode>('uiMode');

  const listeners = new Set<(mode: UiMode) => void>();

  const apply = (): void => {
    env.body.setAttribute('data-mode', mode);
  };

  const set = (next: UiMode): void => {
    if (next === mode) {
      apply();
      return;
    }
    if (next === 'studio' && !canOpenStudio) return;
    if (next === 'studio' && isLocked()) {
      console.warn('[UiMode] Mode switching is locked by the studio — ignoring.');
      return;
    }
    mode = next;
    if (!isLocked()) store.setUser('uiMode', next);
    apply();
    for (const listener of [...listeners]) listener(next);
  };

  apply();

  return {
    getMode: () => mode,
    set,
    canOpenStudio: () => canOpenStudio,
    toggle: () => set(mode === 'user' ? 'studio' : 'user'),
    onChange: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    apply,
    attachShortcut: (target: KeyboardTarget): Unsub => {
      const handler = (event: KeyboardEventLike): void => {
        if (!event.ctrlKey || !event.shiftKey) return;
        if (event.key.toLowerCase() !== 'd') return;
        if (isEditableTarget(event.target) || !canOpenStudio) return;
        event.preventDefault?.();
        set(mode === 'user' ? 'studio' : 'user');
      };
      target.addEventListener('keydown', handler);
      return () => {
        target.removeEventListener?.('keydown', handler);
      };
    },
  };
}
