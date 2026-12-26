// @vitest-environment jsdom
/** The end of the renderer while shaders still compile (R05). The stand-in polls like `WebGLRenderer.compileAsync` of three r174. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AppRenderer } from '../src/core/renderer';

const gpu = vi.hoisted(() => ({ isReady: false, isBroken: false, log: [] as string[] }));

vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal<typeof import('three')>()),
  WebGLRenderer: class {
    shadowMap = {};
    private isDisposed = false;
    setPixelRatio(): void {}
    setSize(): void {}
    compileAsync(): Promise<void> {
      if (gpu.isBroken) return Promise.reject(new Error('no shaders'));
      return new Promise((resolve) => {
        const poll = (): void => {
          // three has forgotten the program by then, and calls `isReady()` on undefined
          if (this.isDisposed) gpu.log.push('asked a renderer that is gone');
          else if (gpu.isReady) resolve();
          else setTimeout(poll, 10);
        };
        poll();
      });
    }
    dispose(): void {
      this.isDisposed = true;
      gpu.log.push('disposed');
    }
  },
}));

const compile = (renderer: AppRenderer): Promise<void> => renderer.compile(new THREE.Group(), new THREE.Camera(), new THREE.Scene());

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(gpu, { isReady: false, isBroken: false, log: [] });
});
afterEach(() => void vi.useRealTimers());

describe('AppRenderer', () => {
  it('goes at once when nothing compiles', async () => {
    const renderer = new AppRenderer({ canvas: document.createElement('canvas') });
    gpu.isReady = true;
    await compile(renderer);
    renderer.dispose();
    expect(gpu.log).toEqual(['disposed']);
  });

  it('waits for shaders that still compile, and for whoever waits for them', async () => {
    const renderer = new AppRenderer({ canvas: document.createElement('canvas') });
    const load = async (): Promise<void> => {
      await compile(renderer);
      await Promise.resolve();
      gpu.log.push('avatar released');
    };
    void load();
    void load();
    renderer.dispose();
    renderer.dispose();
    await vi.advanceTimersByTimeAsync(200);
    expect(gpu.log).toEqual([]);
    gpu.isReady = true;
    await vi.advanceTimersByTimeAsync(200);
    expect(gpu.log).toEqual(['avatar released', 'avatar released', 'disposed']);
    expect(vi.getTimerCount()).toBe(0);
  });

  // F10
  it('waits at most 5 s: whoever waits for the shaders goes on, then the renderer goes', async () => {
    const renderer = new AppRenderer({ canvas: document.createElement('canvas') });
    void compile(renderer).then(() => gpu.log.push('avatar released'));
    renderer.dispose();
    await vi.advanceTimersByTimeAsync(4900);
    expect(gpu.log).toEqual([]);
    await vi.advanceTimersByTimeAsync(110);
    expect(gpu.log.slice(0, 2)).toEqual(['avatar released', 'disposed']);
  });

  it('a compilation that fails does not keep it', async () => {
    const renderer = new AppRenderer({ canvas: document.createElement('canvas') });
    gpu.isBroken = true;
    const compiled = compile(renderer);
    renderer.dispose();
    await expect(compiled).rejects.toThrow('no shaders');
    await vi.advanceTimersByTimeAsync(200);
    expect(gpu.log).toEqual(['disposed']);
  });
});
