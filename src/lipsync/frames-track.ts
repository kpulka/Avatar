import type { FramesClip, PoseFrame } from '../types/avatar';
import { ANIM_DEFAULTS, clamp01 } from '../realism/anim-config';

const { common } = ANIM_DEFAULTS;

/**
 * Frames track: absolute mouth and face values from Audio2Face (contract v2) on the audible audio clock.
 * It gives values only; `FaceController` writes them and decides when the turn is over.
 */
export class FramesTrack {
  private frames: PoseFrame[] = [];
  private baseSec = 0;
  private shapes: readonly string[] = [];
  /** Same shapes as a Set — O(1) ownership lookups per frame (built once per clip). */
  private shapeSet: ReadonlySet<string> = new Set();
  private eyes = false;
  // Reused result, so that update() allocates nothing.
  private readonly weights: Map<string, number> = new Map();

  /**
   * Takes over a clip. `clip.frames[].timeSec` is RELATIVE — the base (baseSec, from AudioEngine.playChunk)
   * is added in this class exactly once: frame time on the audio axis = baseSec + timeSec.
   */
  public load(clip: FramesClip, baseSec: number): void {
    this.baseSec = baseSec;
    this.frames = [...clip.frames].sort((a, b) => a.timeSec - b.timeSec);
    this.shapes = clip.shapes ?? [];
    this.shapeSet = new Set(this.shapes);
    this.eyes = clip.carriesEyes === true;
  }

  /** Number of pending frames. */
  public get length(): number {
    return this.frames.length;
  }

  /** The clip moves the eyes itself. Stays true after dropFrames(), until reset(). */
  public get carriesEyes(): boolean {
    return this.eyes;
  }

  /** The clip gives absolute values for this shape, so nothing may be blended into it. */
  public owns(shape: string): boolean {
    return this.shapeSet.has(shape);
  }

  /** Forgets the frames; what the clip owns stays known while the face relaxes. */
  public dropFrames(): void {
    this.frames = [];
  }

  /** Forgets the whole clip. */
  public reset(): void {
    this.frames = [];
    this.shapes = [];
    this.shapeSet = new Set();
    this.eyes = false;
  }

  /**
   * The values of all shapes owned by the clip at this time, or null before the first frame.
   * Zero-order hold: keep the last frame with baseSec+timeSec <= now; no smoothing, no addition.
   * Safety: clamp 0..1 + mouthClose cap (common.mouthCloseCap).
   * BORROWED: the returned Map is reused — valid until the next update() call.
   */
  public update(nowSec: number): ReadonlyMap<string, number> | null {
    const base = this.baseSec;
    const buf = this.frames;
    // Last frame whose time has come (binary search).
    let lo = 0;
    let hi = buf.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (base + (buf[mid]?.timeSec ?? Infinity) <= nowSec) {
        // mid in [lo, hi] within buf
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (idx < 0) {
      // Before the first frame (turn start) — wait.
      return null;
    }

    // Drop consumed frames (older than the current one), keep the current one for the next tick.
    // In place (copyWithin + length): no slice() copy per consumed frame.
    if (idx > 0) {
      buf.copyWithin(0, idx);
      buf.length -= idx;
    }
    const frame = buf[0];
    if (!frame) return null; // idx >= 0 means at least one frame survives the drop above

    // The shapes owned by the clip (owned = absolute, zero is meaningful).
    this.weights.clear();
    for (const shape of this.shapes) {
      const raw = frame.weights[shape] ?? 0;
      let w = clamp01(raw);
      if (shape === 'mouthClose') w = Math.min(w, common.mouthCloseCap);
      if (w < common.snapEpsilon) w = 0;
      this.weights.set(shape, w);
    }
    return this.weights;
  }
}
