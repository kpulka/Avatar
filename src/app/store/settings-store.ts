/**
 * SettingsStore: keeps the settings of `settings-schema.ts` in the browser, with locks, export and import.
 *
 * A lock freezes the value of the moment. Then `setUser`, `setStudio` and `chooseScene` change nothing and return
 * false, and the caller must not apply its value either.
 *
 * The stored entry holds only what differs from the defaults (`changedSettings`); an exported file is complete,
 * so it keeps its values on another version of the app.
 */
import {
  changedSettings,
  DEFAULT_SETTINGS,
  groupOf,
  isRecord,
  LockableKey,
  SettingKey,
  SettingsStateV1,
  SettingValues,
  StorageLike,
  StudioKey,
  StudioSettings,
  UserKey,
  UserSettings,
  validateSettings,
} from './settings-schema';
import { BLOB_KEY, migrateLegacy } from './migrate';
import { Unsub } from '../events';

export type SettingsListener = (state: SettingsStateV1) => void;

const NOT_A_PROFILE = 'Import rejected: this file is not an avatar profile.';

/** A group with values, none of which belongs to it. */
function isForeignGroup(values: Record<string, unknown>, group: 'user' | 'studio'): boolean {
  const keys = Object.keys(values);
  return keys.length > 0 && !keys.some((key) => groupOf(key) === group);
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

  public getEffective<K extends SettingKey>(key: K): SettingValues[K] {
    const { user, studio } = this.state;
    const value = ({ ...user, ...studio } as SettingValues)[key];
    // A copy: a change from outside to `calibration` or `visemeOverrides` would bypass the check (review A1 / P2).
    return value !== null && typeof value === 'object' ? (JSON.parse(JSON.stringify(value)) as SettingValues[K]) : value;
  }

  public isLocked(key: SettingKey): boolean {
    const { locks } = this.state.studio;
    return locks[key] === true || (key === 'scenePresetManual' && locks.scenePreset === true);
  }

  /** Returns false when the value is locked: then nothing has changed. */
  public setUser<K extends UserKey>(key: K, value: UserSettings[K]): boolean {
    return this.set('user', key, ({ user }) => {
      user[key] = value;
    });
  }

  /** Returns false when the value is locked: then nothing has changed. */
  public setStudio<K extends StudioKey>(key: K, value: StudioSettings[K]): boolean {
    return this.set('studio', key, ({ studio }) => {
      studio[key] = value;
    });
  }

  /**
   * A scene chosen by hand, or `null`: the scene follows the theme again. Both parts of the choice change at once.
   * Returns false when the background is locked: then nothing has changed.
   */
  public chooseScene(id: string | null): boolean {
    return this.set('user', 'scenePreset', ({ user }) => {
      user.scenePreset = id ?? DEFAULT_SETTINGS.user.scenePreset;
      user.scenePresetManual = id !== null;
    });
  }

  /** Locks the present value; for the background that is the scene on the stage (`validateSettings`). */
  public setLock(key: LockableKey, locked: boolean): void {
    this.update((draft) => {
      if (locked) {
        draft.studio.locks[key] = true;
      } else {
        delete draft.studio.locks[key];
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
    if (isForeignGroup(candidate.user, 'user') || isForeignGroup(candidate.studio, 'studio')) {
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

  private set(group: 'user' | 'studio', key: SettingKey, mutator: (draft: SettingsStateV1) => void): boolean {
    const refusal = groupOf(key) !== group ? 'no such setting' : this.isLocked(key) ? 'locked by the studio' : null;
    if (refusal) {
      console.warn(`[SettingsStore] '${key}' (${group}) stays as it is: ${refusal}.`);
      return false;
    }
    this.update(mutator);
    return true;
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
