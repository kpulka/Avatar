// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Loads `main.ts` as the page does. What it puts off waits for `vi.runAllTimers()`. */
async function openPage(): Promise<void> {
  const listen = vi.spyOn(window, 'addEventListener');
  await import('../src/main');
  const start = listen.mock.calls.find(([type]) => type === 'DOMContentLoaded')?.[1] as EventListener;
  window.removeEventListener('DOMContentLoaded', start);
  start(new Event('DOMContentLoaded'));
}

const isFallbackShown = (): boolean => document.querySelector('#webgl-fallback:not(.hidden) .error-card') !== null;

describe('start of the page', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    document.body.innerHTML = '<canvas id="avatar-canvas"></canvas><div id="webgl-fallback" class="overlay hidden"></div>';
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.doUnmock('../src/app/container');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the fallback when the renderer cannot be built, and asks no other canvas for a context', async () => {
    const asked: string[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      asked.push(this.id);
      return null;
    });
    await openPage();
    expect(isFallbackShown()).toBe(true);
    expect(new Set(asked)).toEqual(new Set(['avatar-canvas']));
    expect(vi.getTimerCount()).toBe(0); // no application is built
  }, 30_000); // it loads the whole application, which takes seconds on a busy computer

  it('builds the renderer and the rest in two tasks, and does not blame WebGL for an error in the rest', async () => {
    const fault = new Error('a fault in the application');
    const AppRenderer = vi.fn(class {});
    const createApp = vi.fn(() => {
      throw fault;
    });
    vi.doMock('../src/app/container', () => ({ AppRenderer, createApp }));
    await openPage();
    expect(AppRenderer).toHaveBeenCalledTimes(1);
    expect(createApp).not.toHaveBeenCalled();

    expect(() => vi.runAllTimers()).toThrow(fault);
    expect(createApp).toHaveBeenCalledWith(document.getElementById('avatar-canvas'), AppRenderer.mock.instances[0]);
    expect(isFallbackShown()).toBe(false);
  });
});
