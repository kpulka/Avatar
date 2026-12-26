/**
 * watchSound: notices that the browser has stopped the audio context, and tries to bring the sound back.
 *
 * A telephone call, another app or a policy of the browser can stop it at any time. Then the clock of the sound stands:
 * nothing is heard, no answer ends and the microphone records nothing.
 */
import type { AudioEngine } from '../audio/audio-engine';
import { Alarm } from './alarm';

/** A stop that is over sooner is not worth a word. The first start of the sound in a click is one of them. */
export const PAUSE_NOTICE_MS = 500;
/** So long the visitor has time to bring the sound back, counted while he sees the page. */
export const SOUND_LOST_MS = 20_000;

/** The browser allows sound only in one of these. Which one counts depends on the browser and on mouse or finger. */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const;

export interface SoundWatchHooks {
  /** `true` when the sound has stood for a moment, `false` when it runs again. */
  paused?(isPaused: boolean): void;
  /** The sound did not come back. Whoever watches ends what needs it, and the watch. */
  lost(): void;
}

/** Watches until the returned function is called. A context that stands already counts too. */
export function watchSound(engine: Pick<AudioEngine, 'isRunning' | 'onStateChange' | 'unlock'>, hooks: SoundWatchHooks): () => void {
  const notice = new Alarm();
  const limit = new Alarm();
  let isStanding = false;
  let isTold = false;

  /** Outside of a click the promise may stay open for ever, so nobody waits for it. `statechange` tells the result. */
  const resume = (): void => void engine.unlock().catch(() => undefined);
  // Both timers look again: the sound can run while its `statechange` still waits behind them.
  const count = (): void => {
    if (document.hidden) limit.clear();
    else limit.set(SOUND_LOST_MS, () => (engine.isRunning ? look() : hooks.lost()));
  };
  const onVisibility = (): void => {
    count();
    resume();
  };
  const rest = (): void => {
    if (!isStanding) return;
    isStanding = false;
    notice.clear();
    limit.clear();
    for (const type of GESTURES) document.removeEventListener(type, resume, { capture: true });
    document.removeEventListener('visibilitychange', onVisibility);
  };
  const look = (): void => {
    if (engine.isRunning) {
      rest();
      if (!isTold) return;
      isTold = false;
      hooks.paused?.(false);
      return;
    }
    if (!isStanding) {
      isStanding = true;
      for (const type of GESTURES) document.addEventListener(type, resume, { capture: true }); // before anybody can stop the event
      document.addEventListener('visibilitychange', onVisibility);
      notice.set(PAUSE_NOTICE_MS, () => {
        if (engine.isRunning) {
          look();
          return;
        }
        isTold = true;
        hooks.paused?.(true);
      });
      count();
    }
    resume();
  };

  const unsubscribe = engine.onStateChange(look);
  look();
  return () => {
    unsubscribe();
    rest();
  };
}
