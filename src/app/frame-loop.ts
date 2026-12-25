/** One picture after the other: the updates in a fixed order, and twice a second the frame rate. */
import type { Scope } from './scope';
import { AdaptiveResolution } from '../core/adaptive-resolution';
import type { AppRenderer } from '../core/renderer';
import type { AnimationController } from '../features/animation-controller';
import type { CaptionTimeline } from '../features/caption-timeline';
import type { SceneController } from '../features/scene-controller';
import type { ScenePresetController } from '../features/scene-preset-controller';
import type { TelemetryManager } from '../prod/telemetry';
import { ANIM_DEFAULTS } from '../realism/anim-config';

export interface FrameLoopDeps {
  renderer: AppRenderer;
  animation: AnimationController;
  captions: CaptionTimeline;
  scene: SceneController;
  scenePresets: ScenePresetController;
  telemetry: TelemetryManager;
}

/** Returns the function that starts the loop. */
export function createFrameLoop(deps: FrameLoopDeps, scope: Scope): () => void {
  const { renderer, animation, captions, scene, scenePresets, telemetry } = deps;
  let lastTimestamp = performance.now();
  let rafId = 0;
  let frameCount = 0;
  let fpsWindowStart = performance.now();
  const adaptiveRes = AdaptiveResolution.create(renderer.maxPixelRatio);
  const animate = (timestamp: number): void => {
    rafId = requestAnimationFrame(animate);
    const deltaMs = timestamp - lastTimestamp;
    lastTimestamp = timestamp;
    const dt = Math.min(ANIM_DEFAULTS.frame.dtCapSec, deltaMs / 1000);

    // Face morphs first, so renderer.render (inside scene.update) draws this frame's pose.
    animation.update(dt);
    captions.update();
    scene.update(dt, timestamp);
    scenePresets.update(dt);

    // FPS for telemetry — 500 ms window.
    frameCount += 1;
    const elapsed = timestamp - fpsWindowStart;
    if (elapsed >= 500) {
      const fps = Math.round((frameCount * 1000) / elapsed);
      telemetry.updateFps(fps, deltaMs);
      if (!document.hidden) {
        const nextRatio = adaptiveRes.update(fps, timestamp);
        if (nextRatio !== null) renderer.setPixelRatio(nextRatio);
      }
      frameCount = 0;
      fpsWindowStart = timestamp;
    }
  };
  scope.add(() => cancelAnimationFrame(rafId));
  return () => {
    rafId = requestAnimationFrame(animate);
  };
}
