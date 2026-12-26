import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Answer, AppEvents, SpeechOwner } from '../src/app/app-types';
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

describe('the expression belongs to the answer that is heard', () => {
  afterEach(() => void vi.restoreAllMocks());

  function app() {
    const events = new TypedEventBus<AppEvents>();
    const ctx = { currentTime: 0, outputLatency: 0, baseLatency: 0 };
    const engine = { ctx, getEpoch: () => 0, hasPendingAudio: () => false };
    const controller = new AnimationController({ audioEngine: engine as never, events, store: new SettingsStore(createMemoryStorage()) });
    const driver = {
      applyWeight: () => undefined,
      applyTargets: () => undefined,
      listAvailableShapes: () => [],
      getSpeechMeshes: () => [],
    };
    events.emit('avatar:loaded', { faceDriver: driver, root: {}, speechMeshes: 0, shapesCount: 0, name: '' } as never);
    /** What the face was told: an emotion of the agent, or the words to read. */
    const face: string[] = [];
    vi.spyOn(FaceController.prototype, 'setEmotion').mockImplementation((emotion) => void face.push(emotion));
    vi.spyOn(FaceController.prototype, 'analyzeAndApplyEmotion').mockImplementation((text) => void face.push(`"${text}"`));
    const tool = setEmotionTool((emotion) => controller.setEmotion(emotion));
    return {
      events,
      face,
      choose: (emotion: string) => void tool.run({ emotion }),
      session: (phase: SessionPhase): void => events.emit('voice:session', { phase, turn: 'user', muted: false }),
      /** Sound of one second that begins at `startTime`. */
      chunk: (answer: Answer, startTime: number, owner: SpeechOwner = 'live'): void =>
        events.emit('audio:chunk', {
          bytes: new Uint8Array(32000),
          alignment: { chars: ['a'], char_start_times_ms: [0], char_durations_ms: [50] },
          epoch: 0,
          startTime,
          sampleRate: 16000,
          owner,
          answer,
        }),
      at: (sec: number): void => {
        ctx.currentTime = sec;
        controller.update(0);
      },
    };
  }
  const said = (text: string, isOver = true): Answer => ({ text, isOver });

  it('B-11: the words of the second answer wait until it is heard', () => {
    const a = app();
    a.chunk(said('First.'), 0.1);
    a.chunk(said('Second.'), 1.1);
    a.at(0);
    expect(a.face).toEqual([]);
    a.at(0.2);
    a.at(1);
    expect(a.face).toEqual(['"First."']);
    a.at(1.2);
    expect(a.face).toEqual(['"First."', '"Second."']);
  });

  it('R17: a choice between two answers waits with the second one, and its words do not count', () => {
    const a = app();
    a.chunk(said('First.'), 0);
    a.at(0.1);
    a.choose('happy');
    a.chunk(said('Second.'), 1);
    a.at(0.5);
    expect(a.face).toEqual(['"First."']);
    a.at(1.1);
    expect(a.face).toEqual(['"First."', 'happy']);
  });

  it('R17: a choice while the second answer arrives and the first is heard', () => {
    const a = app();
    a.chunk(said('First.'), 0);
    a.chunk(said('Second.', false), 1);
    a.at(0.1);
    a.choose('focused');
    a.at(0.5);
    expect(a.face).toEqual(['"First."']);
    a.at(1.1);
    expect(a.face).toEqual(['"First."', 'focused']);
  });

  it('a choice for the answer that is heard counts at once', () => {
    const a = app();
    a.chunk(said('First.', false), 0);
    a.at(0.1);
    a.choose('surprised');
    expect(a.face).toEqual(['"First."', 'surprised']);
  });

  it('R17: a late text changes the expression when it comes, once, but not against a choice of the agent', () => {
    const a = app();
    const late = said('');
    a.chunk(late, 0);
    a.at(0.1);
    expect(a.face).toEqual([]);
    late.text = 'Late.';
    a.at(0.2);
    a.at(0.3);
    expect(a.face).toEqual(['"Late."']);
    a.choose('happy');
    const second = said('');
    a.chunk(second, 1);
    a.at(1.1);
    second.text = 'Late again.';
    a.at(1.2);
    expect(a.face).toEqual(['"Late."', 'happy']);
  });

  it.each<[string, (a: ReturnType<typeof app>) => void]>([
    ['an interruption', (a) => a.events.emit('speech:interruption', 'user_interrupted')],
    ['a new question', (a) => a.events.emit('transcript:user', 'And you?')],
    ['a lost connection', (a) => a.session('reconnecting')],
    ['the end of the call', (a) => a.session('off')],
    ['23-03 R06, R07: an answer that nobody hears', (a) => a.events.emit('answer:unheard', undefined)],
  ])('R17: %s drops a choice that waits for its answer', (_name, drop) => {
    const a = app();
    a.choose('happy');
    drop(a);
    a.chunk(said('New.'), 0);
    a.at(0.1);
    expect(a.face).toEqual(['"New."']);
  });

  it('R17: an interruption drops the queued answers with their expressions, also a late text', () => {
    const a = app();
    const first = said('');
    a.chunk(first, 0);
    a.choose('happy');
    a.chunk(said('Second.'), 1);
    a.at(0.1);
    a.events.emit('speech:interruption', 'user_interrupted');
    first.text = 'First.';
    a.at(1.1);
    expect(a.face).toEqual([]);
  });

  it('Skip keeps the choice for an answer that has not arrived, and ignores one for the rest of the skipped answer', () => {
    const a = app();
    const first = said('First.', false);
    a.chunk(first, 0);
    a.at(0.1);
    a.events.emit('speech:interruption', 'client_interrupted');
    a.choose('surprised'); // the skipped answer still arrives
    first.isOver = true;
    a.choose('happy');
    a.chunk(said('Second.'), 1);
    a.at(1.1);
    expect(a.face).toEqual(['"First."', 'happy']);
  });

  it('21-D10: a choice also counts for the next answers, through a lost connection, until the visitor has spoken', () => {
    const a = app();
    a.choose('focused');
    a.chunk(said('First.'), 0);
    a.at(0.1);
    a.session('reconnecting');
    a.session('live');
    a.chunk(said('Second.'), 1);
    a.at(1.1);
    expect(a.face).toEqual(['focused', 'focused']);
    a.events.emit('transcript:user', 'And you?');
    a.chunk(said('Third.'), 2);
    a.at(2.1);
    expect(a.face.at(-1)).toBe('"Third."');
  });

  it('23-03 R08: a choice that was heard also counts for an answer that is still queued when the agent hangs up', () => {
    const a = app();
    a.choose('happy');
    a.chunk(said('First.'), 0);
    a.chunk(said('Goodbye.'), 1);
    a.at(0.1);
    a.session('off');
    a.at(1.1);
    expect(a.face).toEqual(['happy', 'happy']);
    a.session('mic-prompt');
    a.chunk(said('Hello.'), 2);
    a.at(2.1);
    expect(a.face.at(-1)).toBe('"Hello."');
  });

  it('the last sentence after a hang-up keeps its choice; a demo and the next call do not get it', () => {
    const a = app();
    a.choose('happy');
    a.chunk(said('Goodbye.'), 0);
    a.session('off');
    a.at(0.1);
    a.chunk(said('Demo.'), 1, 'demo');
    a.at(1.1);
    a.session('mic-prompt');
    a.chunk(said('Hello.'), 2);
    a.at(2.1);
    expect(a.face).toEqual(['happy', '"Demo."', '"Hello."']);
  });
});
