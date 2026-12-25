import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TelemetryManager } from '../src/prod/telemetry';
import { TelemetryController } from '../src/features/telemetry-controller';
import { TypedEventBus } from '../src/app/events';
import type { AppEvents, SpeechOwner } from '../src/app/app-types';
import type { SessionPhase } from '../src/types/voice';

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

  describe('A-6: the time from a question to its answer', () => {
    function latency() {
      const events = new TypedEventBus<AppEvents>();
      const controller = new TelemetryController(new TelemetryManager(), events);
      const chunk = (owner: SpeechOwner): void =>
        events.emit('audio:chunk', {
          bytes: new Uint8Array(2),
          alignment: { chars: ['a'], char_start_times_ms: [0], char_durations_ms: [50] },
          epoch: 0,
          startTime: 0,
          sampleRate: 16000,
          owner,
        });
      const session = (phase: SessionPhase): void => events.emit('voice:session', { phase, turn: 'user', muted: false });
      const ask = (): void => events.emit('transcript:user', 'And?');
      return { chunk, session, ask, ms: () => controller.sample().ttfbMs };
    }

    it.each(['demo', 'studio'] as const)('sound of "%s" does not end it, the agent does', (owner) => {
      const { chunk, ask, ms } = latency();
      ask();
      vi.advanceTimersByTime(100);
      chunk(owner);
      expect(ms()).toBeNull();
      vi.advanceTimersByTime(100);
      chunk('live');
      expect(ms()).toBe(200);
    });

    it.each(['off', 'reconnecting'] as const)('"%s" forgets the question and keeps the last time', (phase) => {
      const { chunk, session, ask, ms } = latency();
      ask();
      vi.advanceTimersByTime(100);
      chunk('live');
      ask();
      session(phase);
      session('live');
      vi.advanceTimersByTime(5000);
      chunk('live'); // the greeting
      expect(ms()).toBe(100);
    });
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
