/**
 * SettingsStore v1 (Phase 11): a single schema, precedence defaults → studio → user,
 * locks, persistence (StorageLike), profile export/import.
 *
 * Precedence (F11; refined after review A1 — a lock freezes the current value):
 *   locked ? (user key: user[key] ?? default | studio key: studio[key] ?? default)
 *          : (user[key] ?? studio[key] ?? default)
 *
 * `setUser` on a locked key is a no-op (UI-05).
 *
 * The stored entry holds only what differs from the defaults (`changedSettings`); an exported file is complete,
 * so it keeps its values on another version of the app.
 */
import {
  changedSettings,
  DEFAULT_SETTINGS,
  isRecord,
  SettingsStateV1,
  StorageLike,
  UserSettings,
  StudioSettings,
  validateSettings,
} from './settings-schema';
import { BLOB_KEY, migrateLegacy } from './migrate';
import { Unsub } from '../events';

export type SettingsListener = (state: SettingsStateV1) => void;

const USER_KEYS: ReadonlyArray<keyof UserSettings> = [
  'uiMode',
  'volume',
  'theme',
  'scenePreset',
  'scenePresetManual',
  'animationSource',
  'micDeviceId',
  'readAnswers',
];

const STUDIO_KEYS: ReadonlyArray<keyof StudioSettings> = ['agentId', 'a2fUrl', 'lipSyncEngine', 'calibration', 'visemeOverrides', 'locks'];

const NOT_A_PROFILE = 'Import rejected: this file is not an avatar profile.';

/** A group with values, none of which belongs to it. */
function isForeignGroup(group: Record<string, unknown>, known: readonly string[]): boolean {
  const keys = Object.keys(group);
  return keys.length > 0 && !keys.some((key) => known.includes(key));
}

function cloneState(state: SettingsStateV1): SettingsStateV1 {
  return JSON.parse(JSON.stringify(state)) as SettingsStateV1;
}

export class SettingsStore {
  private state: SettingsStateV1;
  private readonly listeners = new Set<SettingsListener>();

  constructor(
    private readonly storage: StorageLike,
    private readonly now: () => number = Date.now
  ) {
    this.state = this.loadInitialState();
  }

  private loadInitialState(): SettingsStateV1 {
    let raw: string | null;
    try {
      raw = this.storage.getItem(BLOB_KEY);
    } catch {
      raw = null;
    }

    if (raw !== null) {
      try {
        const result = validateSettings(JSON.parse(raw) as unknown);
        if (result.ok) return result.value;
        console.warn('[SettingsStore] Poisoned settings blob — using defaults:', result.error);
      } catch (error) {
        console.warn('[SettingsStore] Corrupted settings blob JSON — using defaults:', error);
      }
      return cloneState(DEFAULT_SETTINGS);
    }

    const migrated = migrateLegacy(this.storage, this.now);
    return migrated ?? cloneState(DEFAULT_SETTINGS);
  }

  public getState(): SettingsStateV1 {
    return cloneState(this.state);
  }

  public getEffective<T = unknown>(path: string): T {
    const locked = this.state.studio.locks[path] === true;
    const isUserKey = USER_KEYS.includes(path as keyof UserSettings);
    const userValue = (this.state.user as unknown as Record<string, unknown>)[path];
    const studioValue = (this.state.studio as unknown as Record<string, unknown>)[path];
    const defaults =
      (DEFAULT_SETTINGS.user as unknown as Record<string, unknown>)[path] ??
      (DEFAULT_SETTINGS.studio as unknown as Record<string, unknown>)[path];
    // A lock freezes the CURRENT value of the key (CONTEXT:53,57): the tweaker takes away from the user
    // the right to change it, but does not overwrite the value with its own. User and studio keys are
    // disjoint, so the source of the frozen value is the right profile —
    // the earlier `studioValue ?? defaults` for a user key dropped it back to the default.
    const value = locked ? (isUserKey ? (userValue ?? defaults) : (studioValue ?? defaults)) : (userValue ?? studioValue ?? defaults);
    // Defensive copy of object values (review A1 / P2): `calibration` and `visemeOverrides`
    // must not leak as live references into the store internals — an outside mutation bypasses validation.
    if (value !== null && typeof value === 'object') {
      return JSON.parse(JSON.stringify(value)) as T;
    }
    return value as T;
  }

  public isLocked(path: string): boolean {
    return this.state.studio.locks[path] === true;
  }

  public setUser(path: string, value: unknown): void {
    if (!USER_KEYS.includes(path as keyof UserSettings)) {
      console.warn(`[SettingsStore] setUser: unknown path '${path}' — ignoring.`);
      return;
    }
    if (this.isLocked(path)) {
      console.warn(`[SettingsStore] setUser: '${path}' locked by the studio — no-op.`);
      return;
    }
    this.update((draft) => {
      (draft.user as unknown as Record<string, unknown>)[path] = value;
    });
  }

  public setStudio(path: string, value: unknown): void {
    if (!STUDIO_KEYS.includes(path as keyof StudioSettings)) {
      console.warn(`[SettingsStore] setStudio: unknown path '${path}' — ignoring.`);
      return;
    }
    this.update((draft) => {
      (draft.studio as unknown as Record<string, unknown>)[path] = value;
    });
  }

  public setLock(path: string, locked: boolean): void {
    this.update((draft) => {
      if (locked) {
        draft.studio.locks[path] = true;
      } else {
        delete draft.studio.locks[path];
      }
    });
  }

  public subscribe(listener: SettingsListener): Unsub {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public exportProfile(): string {
    return JSON.stringify(
      {
        schemaVersion: 1,
        exportedAt: new Date(this.now()).toISOString(),
        profile: this.state,
      },
      null,
      2
    );
  }

  public importProfile(json: string): { ok: boolean; error?: string; value?: SettingsStateV1 } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json) as unknown;
    } catch {
      return { ok: false, error: 'Import failed: not valid JSON.' };
    }

    const candidate =
      typeof parsed === 'object' && parsed !== null && 'profile' in (parsed as Record<string, unknown>)
        ? (parsed as Record<string, unknown>).profile
        : parsed;

    // validateSettings fills every gap with a default, so any other JSON file would reset all settings.
    if (!isRecord(candidate) || !Object.hasOwn(candidate, 'schemaVersion')) return { ok: false, error: NOT_A_PROFILE };
    const result = validateSettings(candidate);
    if (!result.ok) {
      return { ok: false, error: `Import rejected: ${result.error}` };
    }
    // `schemaVersion` is a common name; an exported profile always has both groups.
    if (!isRecord(candidate.user) || !isRecord(candidate.studio)) return { ok: false, error: NOT_A_PROFILE };
    // Another program can use the same group names. A profile without any value stands for the defaults.
    if (isForeignGroup(candidate.user, USER_KEYS) || isForeignGroup(candidate.studio, STUDIO_KEYS)) {
      return { ok: false, error: NOT_A_PROFILE };
    }

    const previous = this.state;
    this.state = result.value;
    if (!this.persist()) {
      // The page reloads after an import, so a profile that is not stored would be lost without a word.
      this.state = previous;
      return { ok: false, error: 'Import rejected: this browser does not store settings for this page.' };
    }
    this.notify();
    return { ok: true, value: this.getState() };
  }

  public reset(): void {
    this.state = cloneState(DEFAULT_SETTINGS);
    this.persist();
    this.notify();
  }

  private update(mutator: (draft: SettingsStateV1) => void): void {
    const draft = cloneState(this.state);
    mutator(draft);
    const result = validateSettings(draft);
    if (!result.ok) {
      console.warn(`[SettingsStore] Write rejected by validation: ${result.error}`);
      return;
    }
    this.state = result.value;
    this.persist();
    this.notify();
  }

  /** Returns whether the browser took the entry. */
  private persist(): boolean {
    try {
      this.storage.setItem(BLOB_KEY, JSON.stringify(changedSettings(this.state)));
      return true;
    } catch (error) {
      console.warn('[SettingsStore] Could not save settings:', error);
      return false;
    }
  }

  private notify(): void {
    const snapshot = this.getState();
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch (error) {
        console.warn('[SettingsStore] Subscriber error:', error);
      }
    }
  }
}
