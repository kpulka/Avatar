import { describe, expect, it, vi } from 'vitest';
import { createUiMode, KeyboardEventLike } from '../src/app/ui-mode';
import { SettingsStore } from '../src/app/store/settings-store';
import { createMemoryStorage } from './helpers/memory-storage';

function makeEnv(search: string) {
  const attrs: Record<string, string> = {};
  return {
    search,
    body: {
      setAttribute: (name: string, value: string) => {
        attrs[name] = value;
      },
    },
    attrs,
  };
}

function makeKeyTarget() {
  let handler: ((event: KeyboardEventLike) => void) | null = null;
  const remove = vi.fn();
  return {
    remove,
    get handler() {
      return handler;
    },
    target: {
      addEventListener: (_type: 'keydown', h: (event: KeyboardEventLike) => void) => {
        handler = h;
      },
      removeEventListener: remove,
    },
  };
}

describe('UiMode', () => {
  it('?studio=1 applies only to this visit', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    const env = makeEnv('?studio=1');
    expect(createUiMode(store, env).getMode()).toBe('studio');
    expect(env.attrs['data-mode']).toBe('studio');
    expect(store.getEffective('uiMode')).toBe('user');
    expect(createUiMode(new SettingsStore(storage), makeEnv('')).getMode()).toBe('user');
  });

  it('without a query it starts from the persisted uiMode, and the toggle saves the choice', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    const env = makeEnv('');
    const uiMode = createUiMode(store, env);

    expect(uiMode.getMode()).toBe('user');
    expect(env.attrs['data-mode']).toBe('user');

    uiMode.toggle();
    expect(uiMode.getMode()).toBe('studio');
    expect(env.attrs['data-mode']).toBe('studio');
    expect(store.getState().user.uiMode).toBe('studio');

    // Persistence: a new store on the same storage starts in studio.
    const restored = createUiMode(new SettingsStore(storage), makeEnv(''));
    expect(restored.getMode()).toBe('studio');
  });

  it('the Ctrl+Shift+D shortcut toggles it and ignores edit fields', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    const uiMode = createUiMode(store, makeEnv(''));
    const key = makeKeyTarget();
    const unsub = uiMode.attachShortcut(key.target);

    key.handler?.({
      key: 'D',
      ctrlKey: true,
      shiftKey: true,
      target: { tagName: 'DIV' },
      preventDefault: vi.fn(),
    });
    expect(uiMode.getMode()).toBe('studio');

    key.handler?.({
      key: 'D',
      ctrlKey: true,
      shiftKey: true,
      target: { tagName: 'INPUT' },
      preventDefault: vi.fn(),
    });
    expect(uiMode.getMode()).toBe('studio');

    key.handler?.({
      key: 'D',
      ctrlKey: false,
      shiftKey: true,
      target: { tagName: 'DIV' },
      preventDefault: vi.fn(),
    });
    expect(uiMode.getMode()).toBe('studio');

    unsub();
    expect(key.remove).toHaveBeenCalledTimes(1);
  });

  it('in a frame nothing opens the Studio: not the shortcut, not a stored choice', () => {
    const store = new SettingsStore(createMemoryStorage());
    store.setUser('uiMode', 'studio');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const uiMode = createUiMode(store, { ...makeEnv(''), isFramed: true });
    expect([uiMode.getMode(), uiMode.canOpenStudio()]).toEqual(['user', false]);
    const key = makeKeyTarget();
    uiMode.attachShortcut(key.target);
    const preventDefault = vi.fn();
    key.handler?.({ key: 'D', ctrlKey: true, shiftKey: true, target: null, preventDefault });
    uiMode.set('studio');
    uiMode.toggle();
    expect(uiMode.getMode()).toBe('user');
    expect(preventDefault).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('in a frame the address can open the Studio', () => {
    const uiMode = createUiMode(new SettingsStore(createMemoryStorage()), { ...makeEnv('?studio=1'), isFramed: true });
    expect([uiMode.getMode(), uiMode.canOpenStudio()]).toEqual(['studio', true]);
    uiMode.set('user');
    uiMode.toggle();
    expect(uiMode.getMode()).toBe('studio');
  });

  it.each([false, true])('onChange hears the Studio opening and closing, also with the lock on (locked: %s)', (locked) => {
    const store = new SettingsStore(createMemoryStorage());
    store.setLock('uiMode', locked);
    const uiMode = createUiMode(store, makeEnv(locked ? '?studio=1' : ''));
    const heard: string[] = [];
    const unsub = uiMode.onChange((mode) => heard.push(mode));
    if (!locked) uiMode.set('studio');
    uiMode.set('studio'); // no change, no call
    uiMode.set('user');
    expect(heard).toEqual(locked ? ['user'] : ['studio', 'user']);

    unsub();
    store.setLock('uiMode', false);
    uiMode.set('studio');
    expect(heard).toHaveLength(locked ? 1 : 2);
  });

  it('a locked uiMode does not switch the mode', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setLock('uiMode', true);
    const uiMode = createUiMode(store, makeEnv(''));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    uiMode.toggle();
    expect(uiMode.getMode()).toBe('user');
    warn.mockRestore();
  });

  it('locked: a visit starts in the user layer, also when "studio" was stored before the lock', () => {
    const storage = createMemoryStorage();
    const store = new SettingsStore(storage);
    store.setUser('uiMode', 'studio');
    store.setLock('uiMode', true);

    const env = makeEnv('');
    expect(createUiMode(new SettingsStore(storage), env).getMode()).toBe('user');
    expect(env.attrs['data-mode']).toBe('user');
  });

  it('locked: ?studio=1 opens the Studio, leaving works, and nothing else opens it again', () => {
    const store = new SettingsStore(createMemoryStorage());
    store.setLock('uiMode', true);
    const env = makeEnv('?studio=1');
    const uiMode = createUiMode(store, env);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(uiMode.getMode()).toBe('studio');

    uiMode.set('user');
    expect(uiMode.getMode()).toBe('user');
    expect(env.attrs['data-mode']).toBe('user');
    expect(warn).not.toHaveBeenCalled();

    uiMode.toggle();
    expect(uiMode.getMode()).toBe('user');
    expect(env.attrs['data-mode']).toBe('user');
    warn.mockRestore();
  });
});
