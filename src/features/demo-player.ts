/**
 * DemoPlayer: speaks the recorded clip. It needs no microphone, no agent and no voice service.
 *
 * One claim of `SpeechOutput` covers one demo. Whoever takes the output ends it, also while the sound is still loading.
 */
import { loadDemoScript, loadDemoSound, type DemoScript, type DemoSound } from '../audio/demo-clip';
import type { TypedEventBus } from '../app/events';
import type { AppEvents } from '../app/app-types';
import { t } from '../app/copy';
import type { Playback, SpeechOutput } from './speech-output';

type DemoState = AppEvents['demo:state'];

export interface DemoPlayerDeps {
  output: SpeechOutput;
  events: TypedEventBus<AppEvents>;
  /** The avatar stands there, and no conversation runs or starts. */
  isFree(): boolean;
  loadScript?: typeof loadDemoScript;
  loadSound?: typeof loadDemoSound;
}

export class DemoPlayer {
  private state: DemoState = 'off';
  private preparing: Promise<void> | null = null;
  private script: DemoScript | null = null;
  private playback: Playback | null = null;

  constructor(private readonly deps: DemoPlayerDeps) {}

  /** Loads the text once. The first `off` tells the page that a demo exists; without a clip no event ever comes. */
  public prepare(): Promise<void> {
    this.preparing ??= (this.deps.loadScript ?? loadDemoScript)().then((script) => {
      this.script = script;
      if (script) this.deps.events.emit('demo:state', 'off');
    });
    return this.preparing;
  }

  /** Call it directly in the click: browsers allow sound only then. It never rejects. */
  public async play(): Promise<void> {
    const { output, events, loadSound = loadDemoSound } = this.deps;
    const { script } = this;
    if (!script || this.state !== 'off' || !this.deps.isFree()) return;

    const over = (): void => this.setState('off');
    const download = new AbortController();
    const playback = output.claim('demo', {
      drained: () => {
        over();
        events.emit('demo:finished', undefined);
      },
      cancelled: () => {
        download.abort();
        over();
      },
    });
    this.playback = playback;
    this.setState('loading');
    playback.unlocked.catch((error: unknown) => {
      // Without sound nothing would ever end the demo.
      if (playback.active) this.fail(playback, t('toast.soundBlocked'), error);
    });

    let sound: DemoSound;
    try {
      sound = await loadSound(download.signal);
    } catch (error) {
      if (playback.active) this.fail(playback, t('toast.demoFailed'), error);
      return;
    }
    if (!playback.active) return; // stopped, or another demo or a conversation has the sound now
    try {
      // A listener of an event can stop the demo or start a call at once, so look again after each step.
      events.emit('transcript:agent', script.text);
      if (!playback.active) return;
      playback.play(sound.pcm, sound.sampleRate, { alignment: script.alignment }, { text: script.text, isOver: true });
      if (playback.active) this.setState('playing');
    } catch (error) {
      if (playback.active) this.fail(playback, t('toast.demoFailed'), error);
    }
  }

  public stop(): void {
    // After the end the claim still belongs to the demo. Cancelling it then would close the mouth a second time.
    if (this.state !== 'off') this.playback?.cancel();
  }

  private fail(playback: Playback, message: string, error: unknown): void {
    console.warn('[DemoPlayer] The demo could not be played:', error);
    playback.cancel();
    this.deps.events.emit('toast', { message, type: 'error' });
  }

  private setState(state: DemoState): void {
    if (state === this.state) return;
    this.state = state;
    this.deps.events.emit('demo:state', state);
  }
}
