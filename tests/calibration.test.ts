import { describe, it, expect } from 'vitest';
import { CALIBRATION_PRESETS, DEFAULT_CALIBRATION_PROFILE } from '../src/lipsync/calibration';
import { VisemeScheduler } from '../src/lipsync/viseme-scheduler';

describe('Lip-Sync Calibration Module', () => {
  it('starts with the balanced profile', () => {
    expect(DEFAULT_CALIBRATION_PROFILE.jawScale).toBe(1.0);
    expect(DEFAULT_CALIBRATION_PROFILE.closeScale).toBe(0.6);
    expect(DEFAULT_CALIBRATION_PROFILE.syncOffsetMs).toBe(30); // residual after audible-clock compensation (11.2 D-6)
  });

  it('has distinct preset values for subtle, balanced and expressive', () => {
    expect(CALIBRATION_PRESETS.subtle.jawScale).toBeLessThan(CALIBRATION_PRESETS.balanced.jawScale);
    expect(CALIBRATION_PRESETS.balanced.jawScale).toBeLessThan(CALIBRATION_PRESETS.expressive.jawScale);
    expect(CALIBRATION_PRESETS.subtle.puckerScale).toBeLessThan(CALIBRATION_PRESETS.expressive.puckerScale);
  });

  it('dynamically adapts VisemeScheduler scaling and coarticulation speed when profile is updated', () => {
    const scheduler = new VisemeScheduler();
    scheduler.setCalibrationProfile({
      jawScale: 0.3,
      coarticulationSpeed: 25,
    });

    const activeProfile = scheduler.getCalibrationProfile();
    expect(activeProfile.jawScale).toBe(0.3);
    expect(activeProfile.coarticulationSpeed).toBe(25);

    // Check the contribution of phoneme 'a' with a smaller jawScale
    scheduler.enqueue({
      epoch: 0,
      char: 'a',
      shapes: new Map([['jawOpen', 0.55]]),
      startTimeSec: 1.0,
      durationSec: 0.1,
    });

    const updated = scheduler.update(1.05, 0.016, 0, ['jawOpen']);
    const jawWeight = updated.get('jawOpen') ?? 0;
    // With maxVal 0.55 and jawScale 0.30 the target is 0.55 * 0.30 = 0.165
    expect(jawWeight).toBeLessThan(0.25);
    expect(jawWeight).toBeGreaterThan(0.05);
  });
});
