import { describe, it, expect } from 'vitest';
import { EmotionLayer } from '../src/realism/emotion-layer';

describe('EmotionLayer (REAL-03)', () => {
  it('accurately identifies emotional sentiment from agent response text', () => {
    const layer = new EmotionLayer();

    expect(layer.analyzeText('It is a great pleasure to meet you!')).toBe('happy');
    expect(layer.analyzeText('Wow, that is really an interesting question.')).toBe('surprised');
    expect(layer.analyzeText('Let me think and consider how to solve this problem.')).toBe('focused');
    expect(layer.analyzeText('Standard connection established.')).toBe('neutral');
  });

  it('smoothly cross-fades emotional weights and decays back to neutral', () => {
    const layer = new EmotionLayer();

    // Activate the 'happy' emotion
    layer.setEmotion('happy');

    // Halfway through the cross-fade (200ms)
    layer.update(0.2);
    expect(layer.getWeight('mouthSmileLeft')).toBeGreaterThan(0.05);

    // After the full cross-fade (another 250ms)
    layer.update(0.25);
    expect(layer.getWeight('mouthSmileLeft')).toBeCloseTo(0.22, 2);
    expect(layer.getCurrentEmotion()).toBe('happy');

    // Back to neutral
    layer.setEmotion('neutral');
    layer.update(0.2);
    layer.update(0.25);
    expect(layer.getWeight('mouthSmileLeft')).toBe(0);
    expect(layer.getCurrentEmotion()).toBe('neutral');
  });

  it.each([
    ['I have new gloves.', 'neutral'],
    ['We met in Venice.', 'neutral'],
    ['Ask my supervisor.', 'neutral'],
    ['I am not happy about that.', 'neutral'],
    ['That isn\u2019t a problem.', 'neutral'],
    ['Not bad, that is great!', 'happy'], // the negation is in another clause
    ["I'm sorry for your loss, it was a great life.", 'neutral'],
    ['Really? Tell me more.', 'surprised'],
    ['Wow, what a nice idea!', 'happy'],
  ])('reads whole words and negations: "%s" is %s', (text, emotion) => {
    expect(new EmotionLayer().analyzeText(text)).toBe(emotion);
  });

  it('the cross-fade does not depend on the frame rate', () => {
    const [slow = 0, usual = 0, fast = 0] = [30, 60, 144].map((fps) => {
      const layer = new EmotionLayer();
      layer.setEmotion('happy');
      for (let left = 1 / 6; left > 1e-12; left -= 1 / fps) layer.update(Math.min(left, 1 / fps));
      return layer.getWeight('mouthSmileLeft');
    });
    expect(Math.abs(slow - usual)).toBeLessThan(1e-9);
    expect(Math.abs(fast - usual)).toBeLessThan(1e-9);
  });

  it('the curve at 60 frames per second is the old one', () => {
    const layer = new EmotionLayer();
    layer.setEmotion('happy');
    let elapsed = 0;
    let old = 0;
    for (let frame = 1; frame <= 24; frame++) {
      elapsed = Math.min(0.4, elapsed + 1 / 60);
      old += (0.22 - old) * Math.sin(((elapsed / 0.4) * Math.PI) / 2);
      layer.update(1 / 60);
      expect(Math.abs(layer.getWeight('mouthSmileLeft') - old), `frame ${frame}`).toBeLessThan(1e-9);
    }
  });
});
