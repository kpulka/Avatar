import { handleWebGLFailure } from './ui/webgl-fallback';
import { createApp, WebGLUnavailableError } from './app/container';

/**
 * Application bootstrap (Phase 11): the whole composition lives in `src/app/container.ts`,
 * only the start and the answer to a missing WebGL happen here.
 */
function initApp(): void {
  const canvas = document.getElementById('avatar-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    console.error('Could not find the #avatar-canvas canvas element');
    return;
  }

  try {
    createApp(canvas).start();
  } catch (error) {
    // Building the renderer is the check: a context made only to ask would cost another 0.2 to 0.3 s.
    if (!(error instanceof WebGLUnavailableError)) throw error;
    handleWebGLFailure();
  }
}

window.addEventListener('DOMContentLoaded', initApp);
