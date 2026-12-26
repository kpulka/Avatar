import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  MAX_VISEME_OVERRIDES,
  SettingKey,
  SettingsStateV1,
  StudioKey,
  UserKey,
  validateSettings,
} from '../src/app/store/settings-schema';
import { BLOB_KEY, LEGACY_KEYS, migrateLegacy } from '../src/app/store/migrate';
import { SettingsStore } from '../src/app/store/settings-store';
import { DEFAULT_CALIBRATION_PROFILE, CALIBRATION_PRESETS } from '../src/lipsync/calibration';
import { createMemoryStorage, MemoryStorage } from './helpers/memory-storage';

function buildOverrides(count: number): Record<string, Record<string, number>> {
  const map: Record<string, Record<string, number>> = {};
  for (let i = 0; i < count; i += 1) {
    map[`V${i}`] = { jawOpen: 0.5 };
  }
  return map;
}

/** What the browser really holds, read back from the storage. */
function storedEntry(storage: MemoryStorage): unknown {
  return JSON.parse(storage.getItem(BLOB_KEY) ?? 'null') as unknown;
}

describe('validateSettings (schema)', () => {
  it('rejects reserved keys and does not allow prototype poisoning', () => {
    const evil = JSON.parse('{"__proto__":{"polluted":true}}') as unknown;
    const result = validateSettings(evil);
    expect(result.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it('clamps the volume and validates the A2F URL', () => {
    const high = validateSettings({ schemaVersion: 1, user: { volume: 1.5 } });
    expect(high.ok && high.value.user.volume).toBe(1);
    const low = validateSettings({ schemaVersion: 1, user: { volume: -0.2 } });
    expect(low.ok && low.value.user.volume).toBe(0);

    const bad = validateSettings({ schemaVersion: 1, studio: { a2fUrl: 'javascript:alert(1)' } });
    expect(bad.ok && bad.value.studio.a2fUrl).toBe(DEFAULT_SETTINGS.studio.a2fUrl);
    const good = validateSettings({ schemaVersion: 1, studio: { a2fUrl: 'http://127.0.0.1:8000' } });
    expect(good.ok && good.value.studio.a2fUrl).toBe('http://127.0.0.1:8000');
  });

  it('viseme override map limit: 511 passes, 600 is rejected', () => {
    const small = validateSettings({ schemaVersion: 1, studio: { visemeOverrides: buildOverrides(MAX_VISEME_OVERRIDES - 1) } });
    expect(small.ok).toBe(true);
    if (small.ok) {
      expect(Object.keys(small.value.studio.visemeOverrides)).toHaveLength(MAX_VISEME_OVERRIDES - 1);
    }
    const big = validateSettings({ schemaVersion: 1, studio: { visemeOverrides: buildOverrides(600) } });
    expect(big.ok).toBe(true);
    if (big.ok) {
      expect(Object.keys(big.value.studio.visemeOverrides)).toHaveLength(0);
    }
  });

  it('does not know the dead micSensitivity field', () => {
    expect('micSensitivity' in DEFAULT_SETTINGS.user).toBe(false);
    expect('micSensitivity' in DEFAULT_SETTINGS.studio).toBe(false);
  });

  it('lip-sync engine (17-04): new ids round-trip, legacy "phoneme" becomes "phoneme-en", unknown keeps the default', () => {
    const withEngine = (value: unknown) => validateSettings({ schemaVersion: 1, user: {}, studio: { lipSyncEngine: value } });
    for (const id of ['phoneme-en', 'phoneme-pl', 'char']) {
      const r = withEngine(id);
      expect(r.ok && r.value.studio.lipSyncEngine).toBe(id);
    }
    const legacy = withEngine('phoneme');
    expect(legacy.ok && legacy.value.studio.lipSyncEngine).toBe('phoneme-en');
    const bogus = withEngine('klingon');
    expect(bogus.ok && bogus.value.studio.lipSyncEngine).toBe(DEFAULT_SETTINGS.studio.lipSyncEngine);
    expect(DEFAULT_SETTINGS.studio.lipSyncEngine).toBe('phoneme-en');
  });

  it('rejects an unsupported schema version', () => {
    const result = validateSettings({ schemaVersion: 99 });
    expect(result.ok).toBe(false);
  });
});

describe('calibration sync-clock migration (Phase 11.2 D-6)', () => {
  const calibrationOf = (calibration: Record<string, unknown>) => {
    const result = validateSettings({ schemaVersion: 1, studio: { calibration } });
    if (!result.ok) throw new Error('validateSettings failed');
    return result.value.studio.calibration;
  };

  it('maps legacy preset offsets to the new residuals (100 -> 30)', () => {
    const migrated = calibrationOf({ ...DEFAULT_CALIBRATION_PROFILE, syncOffsetMs: 100, clockVersion: undefined });
    expect(migrated.syncOffsetMs).toBe(30);
    expect(migrated.clockVersion).toBe(2);
    expect(calibrationOf({ syncOffsetMs: 90 }).syncOffsetMs).toBe(20);
    expect(calibrationOf({ syncOffsetMs: 120 }).syncOffsetMs).toBe(40);
  });

  it('shifts custom legacy offsets by -70 ms and clamps (180 -> 110)', () => {
    expect(calibrationOf({ syncOffsetMs: 180 }).syncOffsetMs).toBe(110);
    expect(calibrationOf({ syncOffsetMs: -140 }).syncOffsetMs).toBe(-150);
  });

  it('leaves already-migrated (clockVersion 2) values untouched and is idempotent', () => {
    const v2 = calibrationOf({ ...DEFAULT_CALIBRATION_PROFILE, syncOffsetMs: 100, clockVersion: 2 });
    expect(v2.syncOffsetMs).toBe(100);
    const again = calibrationOf({ ...calibrationOf({ syncOffsetMs: 180 }) });
    expect(again.syncOffsetMs).toBe(110);
  });

  it('keeps the default offset when no offset was stored', () => {
    expect(calibrationOf({ jawScale: 1.1 }).syncOffsetMs).toBe(DEFAULT_CALIBRATION_PROFILE.syncOffsetMs);
  });
});

describe('migrateLegacy', () => {
  const fullProfile = CALIBRATION_PRESETS.expressive;

  function seedLegacy() {
    return createMemoryStorage({
      [LEGACY_KEYS.calibration]: JSON.stringify(fullProfile),
      [LEGACY_KEYS.visemeOverrides]: JSON.stringify({ AA: { jawOpen: 0.5, mouthPucker: 0.25 } }),
      [LEGACY_KEYS.lipSyncEngine]: 'char',
      [LEGACY_KEYS.animationSource]: 'frames',
      [LEGACY_KEYS.agentId]: 'agent_legacy',
      [LEGACY_KEYS.theme]: 'light',
      [LEGACY_KEYS.volume]: '0.5',
      [LEGACY_KEYS.a2fUrl]: 'http://localhost:9000',
      avatar_settings_mic_sensitivity: '1.5',
    });
  }

  it('migrates legacy without losing calibration and visemes, makes a backup and writes the blob', () => {
    const storage = seedLegacy();
    const state = migrateLegacy(storage, () => 1234567890);
    expect(state).not.toBeNull();
    if (!state) return;

    for (const key of Object.keys(DEFAULT_CALIBRATION_PROFILE) as Array<keyof typeof fullProfile>) {
      expect(state.studio.calibration[key]).toBe(fullProfile[key]);
    }
    expect(state.studio.visemeOverrides).toEqual({ AA: { jawOpen: 0.5, mouthPucker: 0.25 } });
    expect(state.studio.lipSyncEngine).toBe('char');
    expect(state.user.animationSource).toBe('frames');
    expect(state.studio.agentId).toBe('agent_legacy');
    expect(state.user.theme).toBe('light');
    expect(state.user.volume).toBe(0.5);
    expect(state.studio.a2fUrl).toBe('http://localhost:9000');

    const dump = storage.dump();
    expect(dump[BLOB_KEY]).toBeDefined();
    expect(Object.keys(dump).some((key) => key.startsWith('avatar_settings_backup_'))).toBe(true);
    expect('micSensitivity' in state.user).toBe(false);
  });

  it('maps the legacy lip-sync engine value "phoneme" to "phoneme-en" and keeps the new ids (17-04)', () => {
    for (const [legacy, expected] of [
      ['phoneme', 'phoneme-en'],
      ['phoneme-pl', 'phoneme-pl'],
      ['char', 'char'],
    ] as const) {
      const storage = createMemoryStorage({ [LEGACY_KEYS.lipSyncEngine]: legacy });
      expect(migrateLegacy(storage, () => 1)?.studio.lipSyncEngine).toBe(expected);
    }
  });

  it('a persisted pre-17-04 blob with lipSyncEngine "phoneme" loads without error (17-04)', () => {
    const storage = createMemoryStorage({
      [BLOB_KEY]: JSON.stringify({ schemaVersion: 1, user: {}, studio: { lipSyncEngine: 'phoneme' } }),
    });
    const store = new SettingsStore(storage);
    expect(store.getEffective('lipSyncEngine')).toBe('phoneme-en');
  });

  it('is idempotent — the second call returns null', () => {
    const storage = seedLegacy();
    expect(migrateLegacy(storage)).not.toBeNull();
    expect(migrateLegacy(storage)).toBeNull();
  });

  it('corrupt calibration JSON does not abort the migration (field default, rest preserved)', () => {
    const storage = createMemoryStorage({
      [LEGACY_KEYS.calibration]: '{oops',
      [LEGACY_KEYS.agentId]: 'agent_ok',
      [LEGACY_KEYS.volume]: '0.8',
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const state = migrateLegacy(storage);
    warn.mockRestore();

    expect(state).not.toBeNull();
    expect(state?.studio.calibration).toEqual(DEFAULT_CALIBRATION_PROFILE);
    expect(state?.studio.agentId).toBe('agent_ok');
    expect(state?.user.volume).toBe(0.8);
  });

  it('old keys alone give the same state on the first and on every later start (20-05)', () => {
    const storage = seedLegacy();
    const first = new SettingsStore(storage).getState();
    expect(first.studio.agentId).toBe('agent_legacy');

    // From the second start on only the new entry is read, and it holds nothing that equals a default.
    expect(new SettingsStore(storage).getState()).toEqual(first);
    expect(storedEntry(storage)).toEqual({
      schemaVersion: 1,
      user: { volume: 0.5, theme: 'light', animationSource: 'frames' },
      studio: {
        agentId: 'agent_legacy',
        a2fUrl: 'http://localhost:9000',
        lipSyncEngine: 'char',
        calibration: fullProfile,
        visemeOverrides: { AA: { jawOpen: 0.5, mouthPucker: 0.25 } },
      },
    });
  });
});

describe('SettingsStore', () => {
  it('applies the precedence defaults → studio → user', () => {
    const store = new SettingsStore(createMemoryStorage());
    expect(store.getEffective('volume')).toBe(1);
    expect(store.getEffective('a2fUrl')).toBe(DEFAULT_SETTINGS.studio.a2fUrl);

    store.setStudio('agentId', 'agent_x');
    expect(store.getEffective('agentId')).toBe('agent_x');

    store.setUser('theme', 'light');
    expect(store.getEffective('theme')).toBe('light');
  });

  it('lock blocks setUser, and the effective value does not change', () => {
    const store = new SettingsStore(createMemoryStorage());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    store.setLock('volume', true);
    const before = store.getEffective('volume');
    store.setUser('volume', 0.3);
    expect(store.getEffective('volume')).toBe(before);
    expect(store.isLocked('volume')).toBe(true);
    warn.mockRestore();

    store.setLock('volume', false);
    store.setUser('volume', 0.3);
    expect(store.getEffective('volume')).toBeCloseTo(0.3);
  });

  it('lock freezes the current user key value (P1 regression — does not drop to default)', () => {
    const store = new SettingsStore(createMemoryStorage());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    store.setUser('volume', 0.42);

    store.setLock('volume', true);
    expect(store.getEffective('volume')).toBeCloseTo(0.42);

    store.setUser('volume', 0.1);
    expect(store.getEffective('volume')).toBeCloseTo(0.42);

    store.setLock('volume', false);
    expect(store.getEffective('volume')).toBeCloseTo(0.42);
    warn.mockRestore();
  });

  it('a locked studio key still uses the studio profile value', () => {
    const store = new SettingsStore(createMemoryStorage());
    const before = store.getEffective('lipSyncEngine');
    store.setLock('lipSyncEngine', true);
    expect(store.getEffective('lipSyncEngine')).toBe(before);
  });

  it('ignores unknown write paths', () => {
    const store = new SettingsStore(createMemoryStorage());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const before = JSON.stringify(store.getState());
    // The types refuse such a name too.
    expect([store.setUser('nope' as never, 1 as never), store.setStudio('nope' as never, 1 as never)]).toEqual([false, false]);
    expect(JSON.stringify(store.getState())).toBe(before);
    warn.mockRestore();
  });

  it('persists state across instances', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setUser('volume', 0.7);
    store.setStudio('lipSyncEngine', 'char');

    const restored = new SettingsStore(storage);
    expect(restored.getEffective('volume')).toBeCloseTo(0.7);
    expect(restored.getEffective('lipSyncEngine')).toBe('char');
  });

  it('export → import is a round trip', () => {
    const store = new SettingsStore(createMemoryStorage());
    store.setUser('volume', 0.42);
    store.setUser('scenePreset', 'cinema');
    store.setUser('scenePresetManual', true);
    store.setStudio('a2fUrl', 'https://a2f.example.com');
    store.setStudio('lipSyncEngine', 'char');
    store.setLock('theme', true);

    const json = store.exportProfile();
    const fresh = new SettingsStore(createMemoryStorage());
    const result = fresh.importProfile(json);

    expect(result.ok).toBe(true);
    expect(fresh.getEffective('volume')).toBeCloseTo(0.42);
    expect(fresh.getEffective('scenePreset')).toBe('cinema');
    expect(fresh.getEffective('a2fUrl')).toBe('https://a2f.example.com');
    expect(fresh.isLocked('theme')).toBe(true);
    expect(fresh.getState()).toEqual(store.getState());
  });

  it('rejects bad JSON and a poisoned import without changing the state', () => {
    const store = new SettingsStore(createMemoryStorage());
    const before = JSON.stringify(store.getState());

    expect(store.importProfile('this is not json').ok).toBe(false);
    expect(store.importProfile('{"__proto__":{"x":1}}').ok).toBe(false);
    expect(JSON.stringify(store.getState())).toBe(before);
  });

  it('reset restores the defaults', () => {
    const store = new SettingsStore(createMemoryStorage());
    store.setUser('volume', 0.1);
    store.setLock('volume', true);
    store.reset();
    expect(store.getEffective('volume')).toBe(1);
    expect(store.isLocked('volume')).toBe(false);
  });
});

describe('a lock stops the change, not only the saving (B-08)', () => {
  it('setUser and setStudio say whether the store took the value', () => {
    const store = new SettingsStore(createMemoryStorage());
    const heard = vi.fn();
    expect([store.setUser('volume', 0.4), store.setStudio('lipSyncEngine', 'char')]).toEqual([true, true]);

    store.setLock('volume', true);
    store.setLock('lipSyncEngine', true);
    store.subscribe(heard);
    expect([store.setUser('volume', 0.9), store.setStudio('lipSyncEngine', 'phoneme-pl')]).toEqual([false, false]);
    expect([store.getEffective('volume'), store.getEffective('lipSyncEngine')]).toEqual([0.4, 'char']);
    expect(heard).not.toHaveBeenCalled();
  });

  it('a wrong key or a wrong type does not compile', () => {
    const store = new SettingsStore(createMemoryStorage());
    const never = (): void => {
      // @ts-expect-error -- no such setting
      store.getEffective('volum');
      // @ts-expect-error -- the volume is a number
      store.setUser('volume', '0.5');
      // @ts-expect-error -- a setting of the other group
      store.setUser('agentId', 'agent_x');
      // @ts-expect-error -- no such setting
      store.setLock('background', true);
      // @ts-expect-error -- the theme is no number
      store.setUser('volume', store.getEffective('theme'));
    };
    expect(never).toBeTypeOf('function');
  });

  it('the scene and "chosen by hand" change together, or not at all', () => {
    const store = new SettingsStore(createMemoryStorage());
    const heard = vi.fn();
    store.subscribe(heard);
    const choice = () => [store.getEffective('scenePreset'), store.getEffective('scenePresetManual')];

    expect(store.chooseScene('cinema')).toBe(true);
    expect([heard.mock.calls.length, ...choice()]).toEqual([1, 'cinema', true]);
    expect(store.chooseScene(null)).toBe(true); // follow the theme
    expect([heard.mock.calls.length, ...choice()]).toEqual([2, 'studio-dark', false]);

    store.chooseScene('studio-soft');
    store.setLock('scenePreset', true);
    expect([store.chooseScene('cinema'), store.chooseScene(null), store.setUser('scenePresetManual', false)]).toEqual([
      false,
      false,
      false,
    ]);
    expect(choice()).toEqual(['studio-soft', true]);
  });

  it('locking the background keeps the scene that the theme has brought', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setUser('theme', 'light');
    store.setLock('scenePreset', true);
    store.setUser('theme', 'dark');
    for (const read of [store, new SettingsStore(storage)]) {
      expect([read.getEffective('scenePreset'), read.getEffective('scenePresetManual')]).toEqual(['light', true]);
    }
  });

  it.each([
    ['light theme', { theme: 'light', scenePreset: 'studio-dark' }, 'light'],
    ['dark theme', { scenePreset: 'studio-dark' }, 'studio-dark'],
    ['light theme, a scene chosen by hand', { theme: 'light', scenePreset: 'cinema', scenePresetManual: true }, 'cinema'],
  ])('a background that was locked before this version shows what it showed then: %s', (_name, user, scene) => {
    const entry = JSON.stringify({ schemaVersion: 1, user, studio: { locks: { scenePreset: true } } });
    const store = new SettingsStore(createMemoryStorage({ [BLOB_KEY]: entry }));
    store.setUser('theme', 'dark');
    expect(store.getEffective('scenePreset')).toBe(scene);
  });
});

it('v1.4 final R10: a lock of the choice by hand from an older entry locks the background', () => {
  const entry = JSON.stringify({ schemaVersion: 1, user: {}, studio: { locks: { scenePresetManual: true } } });
  const store = new SettingsStore(createMemoryStorage({ [BLOB_KEY]: entry }));
  expect([store.isLocked('scenePreset'), store.chooseScene('cinema')]).toEqual([true, false]);
  expect(store.getEffective('scenePreset')).toBe('studio-dark');
});

describe('the old keys are read once and never written (R14)', () => {
  const OLD = {
    [LEGACY_KEYS.visemeOverrides]: '{"M":null,"A":{"jawOpen":0.5,"mouthClose":"x"},"B":[]}',
    [LEGACY_KEYS.theme]: 'light',
    [LEGACY_KEYS.volume]: '0.2',
    [LEGACY_KEYS.agentId]: 'agent_old',
    [LEGACY_KEYS.lipSyncEngine]: 'char',
  };

  it('the present entry wins over old keys that say something else, also after two reloads and a change', () => {
    const present = {
      schemaVersion: 1,
      user: { volume: 0.7 },
      studio: { agentId: 'agent_new', visemeOverrides: { AA: { jawOpen: 0.3 } } },
    };
    const storage = createMemoryStorage({ ...OLD, [BLOB_KEY]: JSON.stringify(present) });
    for (let reload = 0; reload < 3; reload++) {
      const store = new SettingsStore(storage);
      expect(store.getState()).toEqual({
        ...DEFAULT_SETTINGS,
        user: { ...DEFAULT_SETTINGS.user, volume: 0.7 },
        studio: { ...DEFAULT_SETTINGS.studio, agentId: 'agent_new', visemeOverrides: { AA: { jawOpen: 0.3 } } },
      });
      store.setUser('volume', 0.6);
      store.setUser('volume', 0.7);
    }
    expect(storage.dump()).toEqual({ ...OLD, [BLOB_KEY]: JSON.stringify(present) });
  });

  it('without a present entry the old keys are taken over; what is broken in them is left out', () => {
    const storage = createMemoryStorage(OLD);
    for (let reload = 0; reload < 3; reload++) {
      const store = new SettingsStore(storage);
      const { theme, volume } = store.getState().user;
      const { agentId, lipSyncEngine, visemeOverrides } = store.getState().studio;
      expect({ theme, volume, agentId, lipSyncEngine, visemeOverrides }).toEqual({
        theme: 'light',
        volume: 0.2,
        agentId: 'agent_old',
        lipSyncEngine: 'char',
        visemeOverrides: { A: { jawOpen: 0.5 }, M: undefined, B: undefined },
      });
    }
    expect(storage.dump()).toMatchObject(OLD);
  });

  it.each(['null', '[{"jawOpen":1}]', '"text"', '{broken'])('old overrides that are no map (%s): none', (stored) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = new SettingsStore(createMemoryStorage({ [LEGACY_KEYS.visemeOverrides]: stored }));
    expect(store.getEffective('visemeOverrides')).toEqual({});
    vi.restoreAllMocks();
  });
});

describe('stored entry: only what differs from the defaults (20-05)', () => {
  /** Every setting with a value that is not its default. The type makes a new setting join this list. */
  const ALL_CHANGED: SettingsStateV1 = {
    schemaVersion: 1,
    user: {
      uiMode: 'studio',
      volume: 0.35,
      theme: 'light',
      scenePreset: 'cinema',
      scenePresetManual: true,
      animationSource: 'frames',
      micDeviceId: 'mic-7',
      readAnswers: false,
    },
    studio: {
      agentId: 'agent_of_the_owner',
      a2fUrl: 'http://192.168.0.5:8000',
      lipSyncEngine: 'char',
      calibration: { ...CALIBRATION_PRESETS.expressive, syncOffsetMs: 180 },
      visemeOverrides: { AA: { jawOpen: 0.4 } },
      locks: { volume: true },
    },
  };

  it('a first visit stores no value', () => {
    const storage = createMemoryStorage();
    expect(new SettingsStore(storage).getState()).toEqual(DEFAULT_SETTINGS);
    expect(storedEntry(storage)).toEqual({ schemaVersion: 1, user: {}, studio: {} });
  });

  it('holds a changed value, and the value of a locked key even when it equals the default', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setUser('volume', 0.7);
    expect(storedEntry(storage)).toEqual({ schemaVersion: 1, user: { volume: 0.7 }, studio: {} });

    store.setLock('theme', true);
    expect(storedEntry(storage)).toEqual({
      schemaVersion: 1,
      user: { volume: 0.7, theme: 'dark' },
      studio: { locks: { theme: true } },
    });

    store.setLock('theme', false);
    store.setUser('volume', DEFAULT_SETTINGS.user.volume);
    expect(storedEntry(storage)).toEqual({ schemaVersion: 1, user: {}, studio: {} });
  });

  it('a later default reaches a visitor who changed only the volume', () => {
    const storage = createMemoryStorage();
    new SettingsStore(storage).setUser('volume', 0.7);

    const today = DEFAULT_SETTINGS.studio.a2fUrl;
    DEFAULT_SETTINGS.studio.a2fUrl = 'http://later-default.example:8000';
    try {
      const later = new SettingsStore(storage);
      expect(later.getEffective('a2fUrl')).toBe('http://later-default.example:8000');
      expect(later.getEffective('volume')).toBe(0.7);
    } finally {
      DEFAULT_SETTINGS.studio.a2fUrl = today;
    }
  });

  it('each setting survives a reload on its own', () => {
    for (const [key, value] of Object.entries({ ...ALL_CHANGED.user, ...ALL_CHANGED.studio })) {
      const storage = createMemoryStorage();
      const store = new SettingsStore(storage);
      if (key in ALL_CHANGED.user) store.setUser(key as UserKey, value as never);
      else store.setStudio(key as StudioKey, value as never);

      const reloaded = new SettingsStore(storage);
      expect(reloaded.getEffective(key as SettingKey), key).toEqual(value);
      expect(reloaded.getState(), key).toEqual(store.getState());
    }
  });

  it('a complete entry of an older version loads with its values and is short after the next change', () => {
    // What the first version of the app stored: all keys, the engine id of that time, no clockVersion.
    const old = {
      schemaVersion: 1,
      user: {
        uiMode: 'user',
        volume: 0.35,
        theme: 'dark',
        scenePreset: 'cinema',
        scenePresetManual: true,
        animationSource: 'viseme',
        micDeviceId: null,
      },
      studio: {
        agentId: 'agent_of_the_owner',
        a2fUrl: 'http://127.0.0.1:8000',
        lipSyncEngine: 'phoneme',
        calibration: {
          jawScale: 1,
          closeScale: 0.6,
          puckerScale: 1,
          funnelScale: 1,
          rollScale: 1,
          teethExposureScale: 1,
          smileScale: 1,
          coarticulationSpeed: 22,
          syncOffsetMs: 100,
        },
        visemeOverrides: {},
        locks: {},
      },
    };
    const calibration = { ...old.studio.calibration, syncOffsetMs: 30, clockVersion: 2 };
    const storage = createMemoryStorage({ [BLOB_KEY]: JSON.stringify(old) });

    const store = new SettingsStore(storage);
    const loaded = store.getState();
    const user = { ...old.user, readAnswers: true }; // added later, so the default
    expect(loaded).toEqual({ ...old, user, studio: { ...old.studio, lipSyncEngine: 'phoneme-en', calibration } });
    expect(storage.getItem(BLOB_KEY)).toBe(JSON.stringify(old)); // reading writes nothing

    store.setUser('volume', 0.4);
    expect(storedEntry(storage)).toEqual({
      schemaVersion: 1,
      user: { volume: 0.4, scenePreset: 'cinema', scenePresetManual: true },
      studio: { agentId: 'agent_of_the_owner', calibration },
    });
    expect(new SettingsStore(storage).getState()).toEqual({ ...loaded, user: { ...loaded.user, volume: 0.4 } });
  });

  it('a broken entry loads the defaults and is not touched before the next change', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = '{"schemaVersion":1,"user":{"volu';
    const storage = createMemoryStorage({ [BLOB_KEY]: broken });
    const store = new SettingsStore(storage);
    expect(store.getState()).toEqual(DEFAULT_SETTINGS);
    expect(storage.getItem(BLOB_KEY)).toBe(broken);

    store.setUser('volume', 0.7);
    expect(storedEntry(storage)).toEqual({ schemaVersion: 1, user: { volume: 0.7 }, studio: {} });
    warn.mockRestore();
  });

  it('a storage that throws stops neither the start nor a change for this visit', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const blocked = (): never => {
      throw new Error('storage is blocked');
    };
    const store = new SettingsStore({ getItem: blocked, setItem: blocked, removeItem: blocked });
    expect(store.getState()).toEqual(DEFAULT_SETTINGS);

    store.setUser('volume', 0.7);
    expect(store.getEffective('volume')).toBe(0.7);
    warn.mockRestore();
  });
});

describe('import of a profile (20-05)', () => {
  it.each([
    ['the package.json of another project', '{"name":"my-app","version":"1.0.0"}'],
    ['a profile of something else', '{"profile":{"name":"Anna"}}'],
    ['a list', '[]'],
    ['an empty profile', '{"schemaVersion":1,"exportedAt":"2026-01-01T00:00:00.000Z","profile":null}'],
    ['a file that only shares the version field', '{"schemaVersion":1,"name":"other"}'],
    ['groups that are not objects', '{"schemaVersion":1,"user":[],"studio":3}'],
    ['a foreign file with the same group names', '{"schemaVersion":1,"user":{"name":"Alice"},"studio":{"name":"Film"}}'],
    ['known keys in the wrong group', '{"schemaVersion":1,"user":{"agentId":"foreign"},"studio":{}}'],
    ['known keys in the wrong group, both', '{"schemaVersion":1,"user":{"agentId":"foreign"},"studio":{"volume":0.1}}'],
  ])('refuses %s and changes nothing', (_name, json) => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setUser('volume', 0.42);
    const state = store.getState();
    const entry = storage.getItem(BLOB_KEY);
    const listener = vi.fn();
    store.subscribe(listener);

    expect(store.importProfile(json)).toEqual({ ok: false, error: 'Import rejected: this file is not an avatar profile.' });
    expect(store.getState()).toEqual(state);
    expect(storage.getItem(BLOB_KEY)).toBe(entry);
    expect(listener).not.toHaveBeenCalled();
  });

  it('takes a profile without any value: it stands for the defaults', () => {
    const store = new SettingsStore(createMemoryStorage());
    store.setUser('volume', 0.42);
    expect(store.importProfile('{"schemaVersion":1,"user":{},"studio":{}}').ok).toBe(true);
    expect(store.getEffective('volume')).toBe(1);
  });

  it('names the version of a profile that is too new', () => {
    const store = new SettingsStore(createMemoryStorage());
    expect(store.importProfile('{"schemaVersion":99}').error).toContain('Unsupported schema version');
  });

  it('accepts a file that an older version of the app exported', () => {
    const store = new SettingsStore(createMemoryStorage());
    const result = store.importProfile(
      JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2026-09-02T10:00:00.000Z',
        profile: {
          schemaVersion: 1,
          user: { uiMode: 'user', volume: 0.5, theme: 'light', scenePreset: 'cinema', scenePresetManual: true },
          studio: { agentId: 'agent_of_the_owner', lipSyncEngine: 'phoneme', calibration: { jawScale: 1.1, syncOffsetMs: 100 } },
        },
      })
    );
    expect(result.ok).toBe(true);
    expect(store.getEffective('volume')).toBe(0.5);
    expect(store.getEffective('scenePreset')).toBe('cinema');
    expect(store.getEffective('agentId')).toBe('agent_of_the_owner');
    expect(store.getEffective('lipSyncEngine')).toBe('phoneme-en');
    expect(store.getEffective('calibration')).toEqual({ ...DEFAULT_CALIBRATION_PROFILE, jawScale: 1.1, syncOffsetMs: 30 });
  });

  it('refuses a profile that the browser cannot store, because the page reloads after an import', () => {
    const author = new SettingsStore(createMemoryStorage());
    author.setUser('volume', 0.42);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setUser('volume', 0.7);
    const state = store.getState();
    const listener = vi.fn();
    store.subscribe(listener);
    storage.setItem = () => {
      throw new Error('the quota is used up');
    };

    expect(store.importProfile(author.exportProfile())).toEqual({
      ok: false,
      error: 'Import rejected: this browser does not store settings for this page.',
    });
    expect(store.getState()).toEqual(state);
    expect(listener).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
