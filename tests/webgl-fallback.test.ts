// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const FALLBACK = '<canvas id="avatar-canvas"></canvas><div id="webgl-fallback" class="overlay hidden"></div>';

/** Loads `main.ts` as the page does. Returns the errors that reach the window. */
async function openPage(): Promise<unknown[]> {
  const errors: unknown[] = [];
  const onError = (event: ErrorEvent): void => {
    event.preventDefault();
    errors.push(event.error);
  };
  const listen = vi.spyOn(window, 'addEventListener');
  await import('../src/main');
  const start = listen.mock.calls.find(([type]) => type === 'DOMContentLoaded')?.[1] as EventListener;
  window.addEventListener('error', onError);
  window.dispatchEvent(new Event('DOMContentLoaded'));
  window.removeEventListener('error', onError);
  window.removeEventListener('DOMContentLoaded', start);
  return errors;
}

const isFallbackShown = (): boolean => document.querySelector('#webgl-fallback:not(.hidden) .error-card') !== null;

describe('start without WebGL', () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = FALLBACK;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.doUnmock('../src/app/container');
    vi.restoreAllMocks();
  });

  it('shows the fallback when the renderer cannot be built, and asks no other canvas for a context', async () => {
    const asked: string[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      asked.push(this.id);
      return null;
    });
    expect(await openPage()).toEqual([]);
    expect(isFallbackShown()).toBe(true);
    expect(new Set(asked)).toEqual(new Set(['avatar-canvas']));
  });

  it('does not blame WebGL for another error at the start', async () => {
    const fault = new Error('a fault in the application');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
    vi.doMock('../src/app/container', () => ({
      WebGLUnavailableError: class extends Error {},
      createApp: () => {
        throw fault;
      },
    }));
    expect(await openPage()).toEqual([fault]);
    expect(isFallbackShown()).toBe(false);
  });
});
