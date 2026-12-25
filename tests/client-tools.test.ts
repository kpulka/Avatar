import { describe, expect, it, vi } from 'vitest';
import type { AppEvents } from '../src/app/app-types';
import { TypedEventBus } from '../src/app/events';
import { SettingsStore } from '../src/app/store/settings-store';
import { AnimationController } from '../src/features/animation-controller';
import { setEmotionTool } from '../src/features/client-tools';
import { FaceController } from '../src/lipsync/face-controller';
import { EMOTIONS, EmotionLayer } from '../src/realism/emotion-layer';
import type { SessionPhase } from '../src/types/voice';
import { createMemoryStorage } from './helpers/memory-storage';

describe('set_emotion', () => {
  it.each(['neutral', 'happy', 'surprised', 'focused'])('%s reaches the face, the agent gets "ok"', (emotion) => {
    const setEmotion = vi.fn();
    expect(setEmotionTool(setEmotion).run({ emotion })).toBe('ok');
    expect(setEmotion.mock.calls).toEqual([[emotion]]);
  });

  it('offers exactly the emotions of the face, each with its own expression', () => {
    expect(() => setEmotionTool(vi.fn()).run({})).toThrow(`emotion must be one of: ${EMOTIONS.join(', ')}`);
    const looks = EMOTIONS.map((emotion) => {
      const layer = new EmotionLayer();
      layer.setEmotion(emotion);
      return JSON.stringify([...layer.update(10)]);
    });
    expect(new Set(looks).size).toBe(EMOTIONS.length);
  });

  it.each([[{ emotion: 'angry' }], [{ emotion: 3 }], [{}], [null], [undefined], ['happy']])(
    '%j is refused with the list of the expressions',
    (args) => {
      const setEmotion = vi.fn();
      expect(() => setEmotionTool(setEmotion).run(args)).toThrow('emotion must be one of: neutral, happy, surprised, focused');
      expect(setEmotion).not.toHaveBeenCalled();
    }
  );
});

describe('the expression that the agent has chosen', () => {
  function app() {
    const events = new TypedEventBus<AppEvents>();
    const engine = { ctx: { currentTime: 0, outputLatency: 0, baseLatency: 0 }, getEpoch: () => 0, hasPendingAudio: () => false };
    const controller = new AnimationController({ audioEngine: engine as never, events, store: new SettingsStore(createMemoryStorage()) });
    const driver = {
      applyWeight: () => undefined,
      applyTargets: () => undefined,
      listAvailableShapes: () => [],
      getSpeechMeshes: () => [],
    };
    events.emit('avatar:loaded', { faceDriver: driver, root: {}, speechMeshes: 0, shapesCount: 0, name: '' } as never);
    const fromWords = vi.spyOn(FaceController.prototype, 'analyzeAndApplyEmotion');
    const set = vi.spyOn(FaceController.prototype, 'setEmotion');
    const tool = setEmotionTool((emotion) => controller.setEmotion(emotion));
    const session = (phase: SessionPhase): void => events.emit('voice:session', { phase, turn: 'user', muted: false });
    return { events, tool, fromWords, set, session };
  }

  it('stays while the agent speaks: the words of the answer do not change it', () => {
    const { events, tool, fromWords, set } = app();
    events.emit('transcript:agent', 'Great!');
    expect(fromWords).toHaveBeenCalledTimes(1);
    void tool.run({ emotion: 'focused' });
    expect(set).toHaveBeenLastCalledWith('focused');
    events.emit('transcript:agent', 'Great!');
    expect(fromWords).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it.each([
    ['the visitor has spoken', (a: ReturnType<typeof app>) => a.events.emit('transcript:user', 'And you?')],
    ['the call is over', (a: ReturnType<typeof app>) => a.session('off')],
  ])('until %s: then the words count again', (_name, release) => {
    const a = app();
    void a.tool.run({ emotion: 'focused' });
    a.session('live');
    a.session('reconnecting');
    a.events.emit('transcript:agent', 'Great!');
    expect(a.fromWords).not.toHaveBeenCalled();
    release(a);
    a.events.emit('transcript:agent', 'Great!');
    expect(a.fromWords).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});
