import { beforeEach, describe, expect, it } from 'vitest';
import type { AudioEngine } from '../src/audio/audio-engine';
import { FaceController } from '../src/lipsync/face-controller';
import type { EyeLookWeights, FaceDriver, FramesClip } from '../src/types/avatar';

const SHAPES = ['jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookOutLeft', 'eyeLookInRight'];

/** A clip that carries its own eyes: closed lids and a look to the side stay behind when it ends. */
const CLIP: FramesClip = {
  shapes: SHAPES,
  fps: 60,
  frames: [{ timeSec: 0, weights: { jawOpen: 0.5, eyeBlinkLeft: 0.7, eyeBlinkRight: 0.7, eyeLookOutLeft: 0.6, eyeLookInRight: 0.6 } }],
  carriesEyes: true,
};

const GAZE: EyeLookWeights = {
  eyeLookInLeft: 0,
  eyeLookOutLeft: 0.2,
  eyeLookUpLeft: 0,
  eyeLookDownLeft: 0,
  eyeLookInRight: 0.2,
  eyeLookOutRight: 0,
  eyeLookUpRight: 0,
  eyeLookDownRight: 0,
};
const GAZE_MORPH_WEIGHT = 0.35;

describe('the eyes while the face relaxes from a clip with its own eyes', () => {
  let writes: Array<[string, number]>;
  let wallMs: number;
  let face: FaceController;

  const written = (shape: string): number[] => writes.filter(([s]) => s === shape).map(([, w]) => w);

  /** The clip has moved the eyes, then the mode changes: the face eases out and the eyes are free again. */
  function relaxOneFrame(): void {
    face.setAnimationMode('frames');
    face.feedFrames(CLIP, 0, 0);
    face.render(1 / 60);
    expect(written('eyeBlinkLeft')).toEqual([0.7]);
    expect(written('eyeLookOutLeft')).toEqual([0.6]);
    face.setAnimationMode('viseme');
    expect(face.getState()).toBe('RELAXING');
    writes.length = 0;
    wallMs = 50;
    face.render(1 / 60);
    expect(face.getState()).toBe('RELAXING');
  }

  beforeEach(() => {
    writes = [];
    wallMs = 0;
    const driver: FaceDriver = {
      applyTargets: () => undefined,
      applyWeight: (shape, weight) => void writes.push([shape, weight]),
      listAvailableShapes: () => SHAPES,
      getSpeechMeshes: () => [],
      getMorphTargetDictionary: () => ({}),
    };
    const engine = { ctx: { currentTime: 0 }, getEpoch: () => 0, hasPendingAudio: () => true };
    face = new FaceController(driver, engine as unknown as AudioEngine, { audibleClock: () => 0, nowMs: () => wallMs });
    face.setBlinkProvider(() => ({ left: 0.1, right: 0.2 }));
  });

  it('only the blink writes the eyelids', () => {
    relaxOneFrame();
    expect(written('eyeBlinkLeft')).toEqual([0.1]);
    expect(written('eyeBlinkRight')).toEqual([0.2]);
  });

  it('only the gaze writes the look', () => {
    face.setGazeProvider(() => GAZE);
    relaxOneFrame();
    expect(written('eyeLookOutLeft')).toEqual([0.2 * GAZE_MORPH_WEIGHT]);
    expect(written('eyeLookInRight')).toEqual([0.2 * GAZE_MORPH_WEIGHT]);
  });

  it('without a gaze the look eases out like the mouth', () => {
    relaxOneFrame();
    const [look] = written('eyeLookOutLeft');
    expect(written('eyeLookOutLeft')).toHaveLength(1);
    expect(look).toBeGreaterThan(0);
    expect(look).toBeLessThan(0.6);
  });
});
