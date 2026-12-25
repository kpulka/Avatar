import { ANIM_DEFAULTS } from '../realism/anim-config';
import { defaultVisemeShapes } from './viseme-overrides';

const { manual } = ANIM_DEFAULTS;

/** Anatomical guard on manual overrides: mouthClose may not exceed jawOpen + margin. */
const guardClose = (close: number, jaw: number): number => Math.min(close, jaw + manual.jawGuardMargin);

export type CalibratorPhoneme = 'A' | 'E' | 'O' | 'U' | 'M' | 'SZ' | 'F';

/**
 * The calibrator vocabulary (A/E/O/U/M/SZ/F) reads the SAME tables as live speech (single source
 * of truth, 17-02): M and F come from the phoneme table, A/E/O/U/SZ from the character table.
 * Table values are effective targets; the profile scale is applied exactly as the scheduler does it.
 */
export function calibratorPose(key: CalibratorPhoneme, scaleForShape: (shape: string) => number): Map<string, number> | null {
  const shapes = defaultVisemeShapes(key);
  return shapes && new Map([...shapes].map(([shape, value]) => [shape, value * scaleForShape(shape)]));
}

/**
 * Pose preview: the weights that the Studio holds by hand (sliders, Viseme Editor, calibrator).
 * It gives values only; `FaceController` writes them while the avatar does not speak.
 */
export class PosePreview {
  private readonly held: Map<string, number> = new Map();

  public hold(shape: string, value: number): void {
    this.held.set(shape, value);
  }

  public release(shape: string): void {
    this.held.delete(shape);
  }

  public clear(): void {
    this.held.clear();
  }

  public get size(): number {
    return this.held.size;
  }

  public holds(shape: string): boolean {
    return this.held.has(shape);
  }

  public shapes(): IterableIterator<string> {
    return this.held.keys();
  }

  /** The held value, safe for the rig. `speechJaw` is the jaw of the speech, used while no hand holds the jaw. */
  public valueOf(shape: string, speechJaw: number): number {
    const value = this.held.get(shape) ?? 0;
    // Anatomical safeguard against the lower lip riding up onto the nose:
    return shape === 'mouthClose' ? guardClose(value, this.held.get('jawOpen') ?? speechJaw) : value;
  }
}
