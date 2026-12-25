/**
 * The settings in one table: group, default and check of each. Types, defaults, reading and the lists of keys come
 * from it, so a new setting is one new line.
 *
 * What is stored counts as untrusted: unknown keys are left out, numbers are limited, reserved keys
 * (`__proto__`/`constructor`/`prototype`) are refused (prototype pollution and DoS via import, T-11-01/T-11-02).
 */
import { CalibrationProfile, DEFAULT_CALIBRATION_PROFILE, LEGACY_SYNC_OFFSETS, SYNC_CLOCK_VERSION } from '../../lipsync/calibration';
import { VisemeOverrideMap } from '../../lipsync/viseme-overrides';
import { DEFAULT_LIP_SYNC_ENGINE, LipSyncEngine, parseLipSyncEngine } from '../../lipsync/lipsync-engine';
import { DEFAULT_AGENT_CONFIG } from '../../audio/agent-config';

/** Default address of the local A2F wrapper (eventually cloud too, in Phase 10). */
const DEFAULT_A2F_URL = 'http://127.0.0.1:8000';

/** Maximum number of viseme override entries (DoS protection, T-11-02). */
export const MAX_VISEME_OVERRIDES = 512;

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type UiMode = 'user' | 'studio';
export type ThemeMode = 'dark' | 'light';
export type { LipSyncEngine };

/** localStorage-compatible interface (injected — tests run in a node env). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function isValidA2fUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** A prototype-less map (no inherited keys): Object.create(null) is typed any, so the cast lives here once. */
function nullProtoRecord<T extends object>(): T {
  return Object.create(null) as T;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasReservedKeys(source: Record<string, unknown>): boolean {
  return Object.keys(source).some((key) => RESERVED_KEYS.has(key));
}

function sanitizeCalibration(value: unknown): CalibrationProfile {
  if (!isRecord(value) || hasReservedKeys(value)) {
    return { ...DEFAULT_CALIBRATION_PROFILE };
  }
  const profile: CalibrationProfile = { ...DEFAULT_CALIBRATION_PROFILE };
  for (const key of Object.keys(DEFAULT_CALIBRATION_PROFILE) as Array<keyof CalibrationProfile>) {
    const raw = value[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      profile[key] = raw;
    }
  }
  return migrateSyncClock(profile, value);
}

const LEGACY_SYNC_OFFSET_MAP: Readonly<Record<number, number>> = { 90: 20, 100: 30, 120: 40 };

/**
 * One-time migration (Phase 11.2 D-6): offsets saved before the audible clock compensated for
 * ctx.currentTime. Preset values map to the new residuals; custom values lose the ~70 ms typical latency.
 */
function migrateSyncClock(profile: CalibrationProfile, stored: Record<string, unknown>): CalibrationProfile {
  if (stored.clockVersion === SYNC_CLOCK_VERSION) {
    profile.clockVersion = SYNC_CLOCK_VERSION;
    return profile;
  }
  const storedOffset = stored.syncOffsetMs;
  if (typeof storedOffset === 'number' && Number.isFinite(storedOffset)) {
    if ((LEGACY_SYNC_OFFSETS as readonly number[]).includes(storedOffset)) {
      profile.syncOffsetMs = LEGACY_SYNC_OFFSET_MAP[storedOffset] ?? profile.syncOffsetMs;
    } else {
      profile.syncOffsetMs = Math.max(-150, Math.min(400, storedOffset - 70));
    }
  }
  profile.clockVersion = SYNC_CLOCK_VERSION;
  return profile;
}

function sanitizeVisemeOverrides(value: unknown): VisemeOverrideMap {
  const result = nullProtoRecord<VisemeOverrideMap>();
  if (!isRecord(value)) return result;
  if (hasReservedKeys(value)) return result;
  let total = 0;
  for (const [visemeKey, shapesRaw] of Object.entries(value)) {
    if (RESERVED_KEYS.has(visemeKey)) return nullProtoRecord<VisemeOverrideMap>();
    if (!isRecord(shapesRaw) || hasReservedKeys(shapesRaw)) continue;
    const shapes: Record<string, number> = {};
    for (const [shapeKey, raw] of Object.entries(shapesRaw)) {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
      shapes[shapeKey] = Math.max(0, Math.min(1, raw));
      total += 1;
      if (total > MAX_VISEME_OVERRIDES) return nullProtoRecord<VisemeOverrideMap>();
    }
    result[visemeKey] = shapes;
  }
  return result;
}

function sanitizeLocks(value: unknown): Record<string, boolean> {
  const locks = nullProtoRecord<Record<string, boolean>>();
  if (!isRecord(value)) return locks;
  for (const [key, raw] of Object.entries(value)) {
    if (RESERVED_KEYS.has(key)) continue;
    // Older versions had a lock of its own for the second half of the choice of a scene.
    if (raw === true) locks[key === 'scenePresetManual' ? 'scenePreset' : key] = true;
  }
  return locks;
}

/** The visitor sets it, or the Studio does. */
type Group = 'user' | 'studio';

interface Setting<G extends Group, T> {
  group: G;
  /** The default. */
  initial: T;
  /** The value to use for what is stored, or undefined when nothing usable is there: then the default counts. */
  read: (raw: unknown) => T | undefined;
}

const user = <T>(initial: T, read: (raw: unknown) => T | undefined): Setting<'user', T> => ({ group: 'user', initial, read });
const studio = <T>(initial: T, read: (raw: unknown) => T | undefined): Setting<'studio', T> => ({ group: 'studio', initial, read });

const text = (raw: unknown): string | undefined => (typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined);
const flag = (raw: unknown): boolean | undefined => (typeof raw === 'boolean' ? raw : undefined);
const oneOf =
  <T extends string>(...values: readonly T[]) =>
  (raw: unknown): T | undefined =>
    values.find((value) => value === raw);

/** The default agent until 2026-12-25. It takes no calls any more, and older versions stored it without being asked. */
const RETIRED_AGENT = 'agent_4901m0gnjzpc';
const agentId = (raw: unknown): string | undefined => (text(raw)?.startsWith(RETIRED_AGENT) ? undefined : text(raw));

const SETTINGS = {
  uiMode: user<UiMode>('user', oneOf('user', 'studio')),
  volume: user<number>(1, (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : undefined)),
  theme: user<ThemeMode>('dark', oneOf('dark', 'light')),
  /** Which scene is seen says `seenScene`: without a choice by hand the theme brings its own. */
  scenePreset: user<string>('studio-dark', text),
  scenePresetManual: user<boolean>(false, flag),
  animationSource: user<string>('viseme', text),
  micDeviceId: user<string | null>(null, text),
  /** A screen reader announces what is said in a conversation and in the demo (captions.ts). */
  readAnswers: user<boolean>(true, flag),

  agentId: studio<string>(DEFAULT_AGENT_CONFIG.agentId, agentId),
  a2fUrl: studio<string>(DEFAULT_A2F_URL, (raw) => (typeof raw === 'string' && isValidA2fUrl(raw) ? raw.trim() : undefined)),
  lipSyncEngine: studio<LipSyncEngine>(DEFAULT_LIP_SYNC_ENGINE, parseLipSyncEngine), // 'phoneme' of before 17-04 is 'phoneme-en'
  calibration: studio<CalibrationProfile>({ ...DEFAULT_CALIBRATION_PROFILE }, sanitizeCalibration),
  visemeOverrides: studio<VisemeOverrideMap>({}, sanitizeVisemeOverrides),
  /** Name of a setting → true: its value cannot be changed. */
  locks: studio<Record<string, boolean>>({}, sanitizeLocks),
};

export type SettingKey = keyof typeof SETTINGS;
type ValueOf<K extends SettingKey> = (typeof SETTINGS)[K]['initial'];
type KeyOf<G extends Group> = { [K in SettingKey]: (typeof SETTINGS)[K]['group'] extends G ? K : never }[SettingKey];
export type UserKey = KeyOf<'user'>;
export type StudioKey = KeyOf<'studio'>;
/** What can have a lock. The two halves of the choice of a scene have one lock, `scenePreset`. */
export type LockableKey = Exclude<SettingKey, 'locks' | 'scenePresetManual'>;

export type UserSettings = { [K in UserKey]: ValueOf<K> };
export type StudioSettings = { [K in StudioKey]: ValueOf<K> };
export type SettingValues = UserSettings & StudioSettings;

export interface SettingsStateV1 {
  schemaVersion: 1;
  user: UserSettings;
  studio: StudioSettings;
}

/** The group of a setting; undefined for a name that is none. */
export function groupOf(key: string): Group | undefined {
  return Object.hasOwn(SETTINGS, key) ? SETTINGS[key as SettingKey].group : undefined;
}

function build(valueOf: (key: SettingKey, group: Group) => unknown): SettingsStateV1 {
  const state = { schemaVersion: 1, user: {} as Record<string, unknown>, studio: {} as Record<string, unknown> };
  for (const [key, { group }] of Object.entries(SETTINGS)) state[group][key] = valueOf(key as SettingKey, group);
  return state as unknown as SettingsStateV1; // each key of the table has got its value
}

export const DEFAULT_SETTINGS: SettingsStateV1 = build((key) => SETTINGS[key].initial);

/** The scene on the stage: the one chosen by hand, otherwise the one that belongs to the theme. */
export function seenScene({ theme, scenePreset, scenePresetManual }: UserSettings): string {
  if (scenePresetManual) return scenePreset;
  if (theme === 'light') return 'light';
  return scenePreset === 'light' ? DEFAULT_SETTINGS.user.scenePreset : scenePreset;
}

/**
 * Turns an unknown object into a complete state: defaults for what is missing or not usable.
 * Returns an error only when the input is not an object or the schemaVersion is unsupported
 * or reserved keys are detected at the top level.
 */
export function validateSettings(raw: unknown): { ok: true; value: SettingsStateV1 } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Settings must be a JSON object.' };
  }
  if (hasReservedKeys(raw)) {
    return { ok: false, error: 'Settings contain reserved keys (__proto__/constructor/prototype).' };
  }
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) {
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- message text only; an object version prints as [object Object] on purpose
    const version = String(raw.schemaVersion);
    return { ok: false, error: `Unsupported schema version: ${version}.` };
  }

  const usable = (group: unknown): Record<string, unknown> => (isRecord(group) && !hasReservedKeys(group) ? group : {});
  const stored = { user: usable(raw.user), studio: usable(raw.studio) };
  const value = build((key, group) => {
    const read = SETTINGS[key].read(stored[group][key]);
    return read === undefined ? DEFAULT_SETTINGS[group][key as never] : read;
  });

  // A lock keeps the scene that is seen when it comes, also the one of the theme. The entries of older versions,
  // where the theme changed a locked scene all the same, show the same picture as before.
  if (value.studio.locks.scenePreset === true) {
    value.user.scenePreset = seenScene(value.user);
    value.user.scenePresetManual = true;
  }
  return { ok: true, value };
}

/**
 * What differs from the defaults. A new default then reaches everyone who did not change the value.
 * A locked key is kept, because a lock freezes its value.
 */
export function changedSettings(state: SettingsStateV1): object {
  const { user, studio } = state;
  const pick = (values: object, defaults: object): object =>
    Object.fromEntries(
      Object.entries(values).filter(
        ([key, value]) => studio.locks[key] === true || JSON.stringify(value) !== JSON.stringify((defaults as Record<string, unknown>)[key])
      )
    );
  return { schemaVersion: 1, user: pick(user, DEFAULT_SETTINGS.user), studio: pick(studio, DEFAULT_SETTINGS.studio) };
}
