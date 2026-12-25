import { handleWebGLFailure } from './ui/webgl-fallback';
import { AppRenderer, createApp } from './app/container';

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

  let renderer: AppRenderer;
  try {
    // This is also the check for WebGL: a context made only to ask would cost another 0.2 to 0.3 s.
    renderer = new AppRenderer({ canvas });
  } catch {
    handleWebGLFailure();
    return;
  }
  // The rest takes as long again. In a task of its own it does not add up to one long block.
  setTimeout(() => createApp(canvas, renderer).start());
}

window.addEventListener('DOMContentLoaded', initApp);
