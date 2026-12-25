/**
 * Takes over the settings of v1.0, which had one localStorage key each, into the `avatar_settings_v1` entry.
 * Nothing else in the app reads or writes the old keys.
 *
 * - reads them ONLY when the present entry does not exist (idempotence),
 * - before the first write creates a backup `avatar_settings_backup_<ts>` of the raw keys,
 * - a corrupted JSON in one field does not abort the migration (default for that field, the rest kept),
 * - `avatar_settings_mic_sensitivity` is ignored (dead field, UI-05),
 * - the old keys are NOT removed.
 */
import { changedSettings, SettingsStateV1, StorageLike, validateSettings } from './settings-schema';

export const BLOB_KEY = 'avatar_settings_v1';

/** Setting → its old key. */
export const LEGACY_KEYS = {
  calibration: 'avatar_lip_calibration_profile_v3',
  visemeOverrides: 'avatar_viseme_overrides_v1',
  lipSyncEngine: 'avatar_lipsync_engine',
  animationSource: 'avatar_anim_source',
  agentId: 'elevenlabs_agent_id',
  theme: 'avatar_settings_theme',
  volume: 'avatar_settings_volume',
  a2fUrl: 'avatar_a2f_url',
} as const;

function readRaw(storage: StorageLike, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    console.warn('[Migrate] Corrupted JSON in a legacy key — using the default field value:', error);
    return undefined;
  }
}

/**
 * Builds the v1 blob from legacy keys. Returns `null` when the blob already exists.
 * On success it saves the backup and the blob to storage.
 */
export function migrateLegacy(storage: StorageLike, now: () => number = Date.now): SettingsStateV1 | null {
  if (readRaw(storage, BLOB_KEY) !== null) return null;

  const rawCalibration = readRaw(storage, LEGACY_KEYS.calibration);
  const rawOverrides = readRaw(storage, LEGACY_KEYS.visemeOverrides);
  const rawEngine = readRaw(storage, LEGACY_KEYS.lipSyncEngine);
  const rawAnimSource = readRaw(storage, LEGACY_KEYS.animationSource);
  const rawAgentId = readRaw(storage, LEGACY_KEYS.agentId);
  const rawTheme = readRaw(storage, LEGACY_KEYS.theme);
  const rawVolume = readRaw(storage, LEGACY_KEYS.volume);
  const rawA2fUrl = readRaw(storage, LEGACY_KEYS.a2fUrl);

  // The check of the schema leaves out what is missing or broken.
  const candidate = {
    schemaVersion: 1,
    user: {
      theme: rawTheme,
      volume: rawVolume !== null ? Number.parseFloat(rawVolume) : undefined,
      animationSource: rawAnimSource,
    },
    studio: {
      agentId: rawAgentId,
      a2fUrl: rawA2fUrl,
      lipSyncEngine: rawEngine,
      calibration: parseJson(rawCalibration),
      visemeOverrides: parseJson(rawOverrides),
    },
  };

  const result = validateSettings(candidate);
  if (!result.ok) return null; // cannot happen: `candidate` is an object of this version
  const state = result.value;

  try {
    const backup: Record<string, string> = {};
    for (const key of Object.values(LEGACY_KEYS)) {
      const value = readRaw(storage, key);
      if (value !== null) backup[key] = value;
    }
    if (Object.keys(backup).length > 0) {
      storage.setItem(`avatar_settings_backup_${now()}`, JSON.stringify(backup));
    }
    storage.setItem(BLOB_KEY, JSON.stringify(changedSettings(state)));
  } catch (error) {
    console.warn('[Migrate] Could not save the settings backup/blob:', error);
  }

  return state;
}
