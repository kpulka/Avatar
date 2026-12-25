/** Things the agent can do in the page. The same names must be registered as client tools of the agent. */
import type { EmotionType } from '../realism/emotion-layer';
import type { ClientTool } from '../types/voice';

const EMOTIONS: readonly EmotionType[] = ['neutral', 'happy', 'surprised', 'focused'];

/** `set_emotion { emotion }`: the base expression of the face, below the lip movement. */
export function setEmotionTool(setEmotion: (emotion: EmotionType) => void): ClientTool {
  return {
    name: 'set_emotion',
    run(args) {
      const wanted = (args as { emotion?: unknown } | null | undefined)?.emotion;
      const emotion = EMOTIONS.find((entry) => entry === wanted);
      if (!emotion) throw new Error(`emotion must be one of: ${EMOTIONS.join(', ')}`);
      setEmotion(emotion);
      return 'ok';
    },
  };
}
