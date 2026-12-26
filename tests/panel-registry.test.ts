// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { PanelContext, PanelDefinition, PanelHandle, PanelRegistry } from '../src/ui/studio/panel-registry';

function fakeContext(container: HTMLElement = document.createElement('div')): PanelContext {
  const noopHandle = () => ({ show: vi.fn(), hide: vi.fn(), destroy: vi.fn() });
  return {
    store: {} as PanelContext['store'],
    events: { on: () => () => undefined, emit: vi.fn() } as unknown as PanelContext['events'],
    services: {} as PanelContext['services'],
    ui: {
      toast: noopHandle(),
      loader: noopHandle() as unknown as PanelContext['ui']['loader'],
      modal: { open: vi.fn(), close: vi.fn(), isOpen: vi.fn(), destroy: vi.fn() },
    },
    container,
  };
}

function makeDefinition(id: string, visibleIn: 'user' | 'studio', mountImpl: (ctx: PanelContext) => PanelHandle): PanelDefinition {
  return {
    id,
    title: `Panel ${id}`,
    icon: 'settings',
    visibleIn,
    mount: mountImpl,
  };
}

/** A panel with one visible element; `afterBuild` can throw, like a panel that fails in the middle of its mount. */
function visiblePanel(id: string, afterBuild: () => void = () => undefined): PanelDefinition {
  return makeDefinition(id, 'user', ({ container }) => {
    const node = document.createElement('p');
    node.dataset.panel = id;
    container.append(node);
    afterBuild();
    return { destroy: () => node.remove() };
  });
}

/** The panels that stand in this container, in the order of the page. */
function panelsIn(container: HTMLElement): Array<string | undefined> {
  return [...container.querySelectorAll<HTMLElement>('[data-panel]')].map((node) => node.dataset.panel);
}

describe('PanelRegistry', () => {
  it('list(mode) returns only the panels of the given layer', () => {
    const registry = new PanelRegistry();
    registry.register(makeDefinition('a', 'user', () => ({ destroy: vi.fn() })));
    registry.register(makeDefinition('b', 'studio', () => ({ destroy: vi.fn() })));
    registry.register(makeDefinition('c', 'studio', () => ({ destroy: vi.fn() })));

    expect(registry.list('user').map((panel) => panel.id)).toEqual(['a']);
    expect(registry.list('studio').map((panel) => panel.id)).toEqual(['b', 'c']);
  });

  it('mount is idempotent — the previous handle gets destroy()', () => {
    const registry = new PanelRegistry();
    const firstDestroy = vi.fn();
    const secondDestroy = vi.fn();
    const mount = vi.fn().mockReturnValueOnce({ destroy: firstDestroy }).mockReturnValueOnce({ destroy: secondDestroy });
    registry.register(makeDefinition('a', 'studio', mount));

    const ctx = fakeContext();
    registry.mount('a', ctx);
    expect(registry.isMounted('a')).toBe(true);

    registry.mount('a', ctx);
    expect(firstDestroy).toHaveBeenCalledTimes(1);
    expect(mount).toHaveBeenCalledTimes(2);
    expect(registry.isMounted('a')).toBe(true);
  });

  it('a mount error reaches the error boundary with a retry action', () => {
    const renderError = vi.fn();
    let attempt = 0;
    const registryWithError = new PanelRegistry({ renderError });
    registryWithError.register(
      makeDefinition('broken', 'studio', () => {
        attempt += 1;
        if (attempt === 1) throw new Error('boom');
        return { destroy: vi.fn() };
      })
    );

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ctx = fakeContext();
    const handle = registryWithError.mount('broken', ctx);
    warn.mockRestore();

    expect(handle).toBeNull();
    expect(renderError).toHaveBeenCalledTimes(1);
    const [, definition, retry] = renderError.mock.calls[0] as [HTMLElement, PanelDefinition, () => void];
    expect(definition.id).toBe('broken');
    expect(registryWithError.isMounted('broken')).toBe(false);

    retry();
    expect(registryWithError.isMounted('broken')).toBe(true);
  });

  it('destroyAll destroys all mounted panels', () => {
    const registry = new PanelRegistry();
    const destroyA = vi.fn();
    const destroyB = vi.fn();
    registry.register(makeDefinition('a', 'studio', () => ({ destroy: destroyA })));
    registry.register(makeDefinition('b', 'studio', () => ({ destroy: destroyB })));

    const ctx = fakeContext();
    registry.mount('a', ctx);
    registry.mount('b', ctx);
    registry.destroyAll();

    expect(destroyA).toHaveBeenCalledTimes(1);
    expect(destroyB).toHaveBeenCalledTimes(1);
    expect(registry.isMounted('a')).toBe(false);
    expect(registry.isMounted('b')).toBe(false);
  });

  it('a panel that fails takes only itself down, and a retry puts it back in its place', () => {
    const registry = new PanelRegistry();
    let attempts = 0;
    registry.register(visiblePanel('first'));
    registry.register(
      visiblePanel('second', () => {
        attempts += 1;
        if (attempts === 1) throw new Error('boom');
      })
    );
    registry.register(visiblePanel('third'));

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ctx = fakeContext();
    for (const panel of registry.list('user')) registry.mount(panel.id, ctx);
    warn.mockRestore();

    expect(panelsIn(ctx.container)).toEqual(['first', 'third']);
    expect(ctx.container.querySelectorAll('.panel-error')).toHaveLength(1);
    // The slots make no boxes of their own, so the style sheet sees the panels as before.
    expect([...ctx.container.children].map((slot) => getComputedStyle(slot).display)).toEqual(['contents', 'contents', 'contents']);

    ctx.container.querySelector<HTMLButtonElement>('.panel-error button')?.click();
    expect(ctx.container.querySelectorAll('.panel-error')).toHaveLength(0);
    expect(panelsIn(ctx.container)).toEqual(['first', 'second', 'third']);
  });

  it('destroyAll leaves an empty container, also after a failed mount', () => {
    const registry = new PanelRegistry();
    registry.register(visiblePanel('good'));
    registry.register(
      visiblePanel('bad', () => {
        throw new Error('boom');
      })
    );

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ctx = fakeContext();
    registry.mount('good', ctx);
    registry.mount('bad', ctx);
    warn.mockRestore();
    expect(ctx.container.childElementCount).toBeGreaterThan(0);

    registry.destroyAll();
    expect(ctx.container.childElementCount).toBe(0);
  });

  it('mounts again where it is asked to: into a container that was emptied from outside, or into another one', () => {
    const registry = new PanelRegistry();
    registry.register(visiblePanel('a'));
    const ctx = fakeContext();
    registry.mount('a', ctx);

    ctx.container.replaceChildren(); // as the tabs of the Studio do before every mount
    registry.mount('a', ctx);
    expect(panelsIn(ctx.container)).toEqual(['a']);

    const other = fakeContext();
    registry.mount('a', other);
    expect(panelsIn(other.container)).toEqual(['a']);
    expect(ctx.container.childElementCount).toBe(0);
  });

  it('an unknown panel is safely skipped', () => {
    const registry = new PanelRegistry();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(registry.mount('nope', fakeContext())).toBeNull();
    warn.mockRestore();
  });
});
