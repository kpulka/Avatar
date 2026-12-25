import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TelemetryManager } from '../src/prod/telemetry';
import { TelemetryController } from '../src/features/telemetry-controller';
import { TypedEventBus } from '../src/app/events';
import type { AppEvents } from '../src/app/app-types';

describe('Telemetry & Resilience (ROB-02)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('accurately measures TTFB between utterance request and first audio chunk', () => {
    const telemetry = new TelemetryManager();

    telemetry.markUtteranceRequested();
    vi.advanceTimersByTime(140);

    const ttfb = telemetry.markFirstAudioChunk();
    expect(ttfb).toBe(140);

    const report = telemetry.getReport();
    expect(report.ttfbMs).toBe(140);
  });

  it('tracks barge-in interruption events and session duration', () => {
    const telemetry = new TelemetryManager();

    telemetry.recordBargeIn();
    telemetry.recordBargeIn();

    vi.advanceTimersByTime(65000); // 1 min 5 sec

    const report = telemetry.getReport();
    expect(report.bargeInCount).toBe(2);
    expect(telemetry.getFormattedSessionDuration()).toBe('01:05');
  });

  it('counts an interruption by the visitor, not every cut of the sound', () => {
    const events = new TypedEventBus<AppEvents>();
    const controller = new TelemetryController(new TelemetryManager(), events);
    events.emit('speech:interruption', 'stopped');
    events.emit('speech:interruption', 'replaced');
    expect(controller.sample().bargeInCount).toBe(0);
    events.emit('speech:interruption', 'user_interrupted');
    events.emit('speech:interruption', 'client_interrupted');
    expect(controller.sample().bargeInCount).toBe(2);
  });
});
