import { describe, it, expect } from 'vitest';
import { FaceController } from '../src/lipsync/face-controller';
import { FaceDriver, PoseFrame } from '../src/types/avatar';
import { AudioEngine } from '../src/audio/audio-engine';

class MockFaceDriver implements FaceDriver {
  public appliedWeights: Record<string, number> = {};
  public applyTargets(weights: Record<string, number>): void {
    Object.assign(this.appliedWeights, weights);
  }
  public applyWeight(shape: string, weight: number): void {
    this.appliedWeights[shape] = weight;
  }
  public listAvailableShapes(): string[] {
    return ['jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'eyeBlinkLeft', 'eyeBlinkRight'];
  }
  public getSpeechMeshes(): never[] {
    return [];
  }
  public getMorphTargetDictionary(): Record<string, number> {
    return {};
  }
}

class MockAudioEngine {
  // Render position far ahead of what is audible: the controller must NOT use it.
  public ctx: { currentTime: number; outputLatency?: number } = { currentTime: 5.0 };
  public getEpoch(): number {
    return 0;
  }
  public hasPendingAudio(): boolean {
    return true;
  }
}

describe('FaceController audible clock (SHOW-05)', () => {
  function setup() {
    const driver = new MockFaceDriver();
    const engine = new MockAudioEngine();
    let audible = 0;
    const controller = new FaceController(driver, engine as unknown as AudioEngine, {
      audibleClock: () => audible,
    });
    controller.setLipSyncEngine('char');
    controller.setCalibrationProfile({ syncOffsetMs: 0 });
    return {
      driver,
      engine,
      controller,
      setAudible: (t: number) => {
        audible = t;
      },
    };
  }

  it('keeps the mouth closed until the viseme is audible, even if the render position is past it', () => {
    const { driver, controller, setAudible } = setup();
    controller.onAudioChunk({ chars: ['a'], char_start_times_ms: [0], char_durations_ms: [400] }, 1.0, 0);

    // ctx.currentTime (5.0) is long past the viseme; the audible time (0.9) is not.
    setAudible(0.9);
    for (let i = 0; i < 5; i++) controller.render(0.016);
    expect(driver.appliedWeights['jawOpen'] ?? 0).toBeLessThan(0.01);

    setAudible(1.05);
    for (let i = 0; i < 10; i++) controller.render(0.016);
    expect(driver.appliedWeights['jawOpen']).toBeGreaterThan(0.05);
  });

  it('defaults to a latency-compensated clock built from the engine context', () => {
    const driver = new MockFaceDriver();
    const engine = new MockAudioEngine();
    engine.ctx.outputLatency = 0.5;
    const controller = new FaceController(driver, engine as unknown as AudioEngine);
    controller.setLipSyncEngine('char');
    controller.setCalibrationProfile({ syncOffsetMs: 0 });
    // Viseme at 5.2 s: render position 5.25 is already past it, but the audible time (4.75) is not.
    controller.onAudioChunk({ chars: ['a'], char_start_times_ms: [0], char_durations_ms: [400] }, 5.2, 0);
    engine.ctx.currentTime = 5.25;
    for (let i = 0; i < 5; i++) controller.render(0.016);
    expect(driver.appliedWeights['jawOpen'] ?? 0).toBeLessThan(0.01);
  });
});

describe('the end of an answer is the end of what is heard (SIG-06)', () => {
  const LATENCY_SEC = 0.2;
  const TAIL_SEC = 1;

  /** One second of sound that leaves the loudspeaker 200 ms after the position of the context. */
  function setup() {
    const ctx = { currentTime: 0 };
    const engine = { ctx, getEpoch: () => 0, hasPendingAudio: (atSec = ctx.currentTime): boolean => TAIL_SEC > atSec };
    const controller = new FaceController(new MockFaceDriver(), engine as unknown as AudioEngine, {
      audibleClock: () => ctx.currentTime - LATENCY_SEC,
    });
    controller.setLipSyncEngine('char');
    controller.setCalibrationProfile({ syncOffsetMs: 0 });
    /** Heard time at which the face leaves SPEAKING. */
    const heardUntil = (): number => {
      for (let frame = 0; frame < 120; frame++) {
        ctx.currentTime = frame / 60;
        controller.render(1 / 60);
        if (controller.getState() !== 'SPEAKING') return ctx.currentTime - LATENCY_SEC;
      }
      throw new Error('the answer never ended');
    };
    return { controller, heardUntil };
  }

  it('viseme mode', () => {
    const { controller, heardUntil } = setup();
    controller.onAudioChunk({ chars: ['a'], char_start_times_ms: [0], char_durations_ms: [400] }, 0, 0);
    const end = heardUntil();
    expect(end).toBeGreaterThanOrEqual(TAIL_SEC);
    expect(end).toBeLessThan(TAIL_SEC + 0.05);
  });

  it('frames mode', () => {
    const { controller, heardUntil } = setup();
    controller.setAnimationMode('frames');
    const frames: PoseFrame[] = Array.from({ length: 30 }, (_, i) => ({ timeSec: i / 30, weights: { jawOpen: 0.4 } }));
    controller.feedFrames({ frames, fps: 30, shapes: ['jawOpen'], carriesEyes: false }, 0, 0);
    const end = heardUntil();
    expect(end).toBeGreaterThanOrEqual(TAIL_SEC);
    expect(end).toBeLessThan(TAIL_SEC + 0.05);
  });
});

describe('blinking belongs to the wall clock (SIG-07)', () => {
  it('the avatar blinks before the first click, while the audio clock stands still', () => {
    const driver = new MockFaceDriver();
    const engine = new MockAudioEngine();
    engine.ctx.currentTime = 0;
    let wallMs = 0;
    const controller = new FaceController(driver, engine as unknown as AudioEngine, { audibleClock: () => 0, nowMs: () => wallMs });
    let closed = 0;
    for (let frame = 0; frame < 20 * 60; frame++) {
      wallMs += 1000 / 60;
      controller.render(1 / 60);
      closed = Math.max(closed, driver.appliedWeights['eyeBlinkLeft'] ?? 0);
    }
    expect(closed).toBeGreaterThan(0.9);
  });
});
