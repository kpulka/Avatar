import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TypedEventBus } from '../src/app/events';
import type { AppEvents } from '../src/app/app-types';
import { t } from '../src/app/copy';
import type { DemoScript, DemoSound } from '../src/audio/demo-clip';
import { DemoPlayer } from '../src/features/demo-player';
import type { PlaybackHooks, SpeechOutput } from '../src/features/speech-output';
import { defined } from './helpers/defined';
import { letters, RATE, sound } from './helpers/speech-fixture';

const SCRIPT: DemoScript = { text: 'ab', alignment: letters() };
const SOUND: DemoSound = { sampleRate: RATE, pcm: sound(100) };

/** The rules of `SpeechOutput` that matter here: a new claim ends the old one. */
function fakeOutput(log: string[]) {
  interface FakeClaim {
    hooks: PlaybackHooks;
    active: boolean;
    block: (error: Error) => void;
  }
  const claims: FakeClaim[] = [];
  /** What the audio does when a chunk is queued; by default nothing. */
  const onPlay: { run: () => void } = { run: () => undefined };
  const end = (claim: FakeClaim | undefined): void => {
    if (!claim?.active) return;
    claim.active = false;
    claim.hooks.cancelled?.('stopped');
  };
  const claim = (owner: string, hooks: PlaybackHooks = {}) => {
    end(claims.at(-1));
    log.push(`claim ${owner}`);
    let block = (_error: Error): void => undefined;
    const unlocked = new Promise<void>((_resolve, reject) => (block = reject));
    unlocked.catch(() => undefined);
    const own: FakeClaim = { hooks, active: true, block };
    claims.push(own);
    return {
      get active() {
        return own.active;
      },
      unlocked,
      play: () => {
        if (own.active) {
          onPlay.run();
          log.push('play');
        }
        return 0;
      },
      cancel: () => end(own),
    };
  };
  return { output: { claim } as unknown as SpeechOutput, claims, claim, onPlay };
}

function demo(options: { script?: DemoScript | null; free?: boolean } = {}) {
  const log: string[] = [];
  const events = new TypedEventBus<AppEvents>();
  events.on('demo:state', (state) => log.push(state));
  events.on('transcript:agent', (text) => log.push(`text ${text}`));
  events.on('toast', ({ message }) => log.push(`toast ${message}`));
  const requests: Array<{ done: (sound: DemoSound) => void; fail: (error: Error) => void }> = [];
  const { output, claims, claim, onPlay } = fakeOutput(log);
  const loadScript = vi.fn(async () => (options.script === undefined ? SCRIPT : options.script));
  const player = new DemoPlayer({
    output,
    events,
    isFree: () => options.free !== false,
    loadScript,
    loadSound: () => new Promise((done, fail) => requests.push({ done, fail })),
  });
  return {
    player,
    log,
    requests,
    claims,
    claim,
    loadScript,
    output,
    events,
    onPlay: (run: () => void) => void (onPlay.run = run),
    failPlay: (error: Error) =>
      void (onPlay.run = () => {
        throw error;
      }),
    request: (n: number) => defined(requests[n]),
    last: () => defined(claims.at(-1)),
  };
}

/** A valid file of two samples. */
function wavFile(): ArrayBuffer {
  const file = Buffer.alloc(48);
  file.write('RIFF', 0);
  file.writeUInt32LE(40, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(24000, 24);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(4, 40);
  return new Uint8Array(file).buffer;
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** A prepared player; the first `off` is not in the log any more. */
async function ready(options: Parameters<typeof demo>[0] = {}) {
  const d = demo(options);
  await d.player.prepare();
  d.log.length = 0;
  return d;
}

describe('DemoPlayer', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => void vi.restoreAllMocks());

  it('prepare() reads the script once and says that a clip exists', async () => {
    const d = demo();
    await d.player.prepare();
    await d.player.prepare();
    expect(d.log).toEqual(['off']);
    expect(d.loadScript).toHaveBeenCalledTimes(1);
  });

  it('without a clip there is no event, and play() does nothing', async () => {
    const d = demo({ script: null });
    await d.player.prepare();
    await d.player.play();
    expect(d.log).toEqual([]);
  });

  it('claims the sound in the click, before anything is awaited', async () => {
    const d = await ready();
    void d.player.play();
    expect(d.log).toEqual(['claim demo', 'loading']);
  });

  it('plays the clip to its end, and can play it again', async () => {
    const d = await ready();
    for (let round = 0; round < 2; round++) {
      d.log.length = 0;
      const playing = d.player.play();
      void d.player.play(); // a second click changes nothing
      d.request(round).done(SOUND);
      await playing;
      expect(d.log).toEqual(['claim demo', 'loading', 'text ab', 'play', 'playing']);
      d.last().hooks.drained?.();
      expect(d.log.at(-1)).toBe('off');
    }
  });

  // R06
  it('only a demo that was heard to its end is finished', async () => {
    const d = await ready();
    const finished = vi.fn<(last?: string) => void>();
    d.events.on('demo:finished', () => finished(d.log.at(-1)));
    const playing = d.player.play();
    d.request(0).done(SOUND);
    await playing;
    d.player.stop();
    expect(finished).not.toHaveBeenCalled();

    const again = d.player.play();
    d.request(1).done(SOUND);
    await again;
    d.last().hooks.drained?.();
    expect(finished.mock.calls).toEqual([['off']]); // once, and the page already knows that it is over
  });

  it('stop() ends it; while it loads, nothing plays afterwards', async () => {
    const d = await ready();
    const playing = d.player.play();
    d.player.stop();
    d.request(0).done(SOUND);
    await playing;
    expect(d.log).toEqual(['claim demo', 'loading', 'off']);

    const again = d.player.play();
    d.request(1).done(SOUND);
    await again;
    d.player.stop();
    d.player.stop();
    expect(d.log.slice(-2)).toEqual(['playing', 'off']);
  });

  it('a sound that cannot be loaded gives one message, and the next click tries again', async () => {
    const d = await ready();
    const playing = d.player.play();
    d.request(0).fail(new Error('network'));
    await playing;
    expect(d.log).toEqual(['claim demo', 'loading', 'off', `toast ${t('toast.demoFailed')}`]);
    expect(d.last().active).toBe(false);
    d.log.length = 0;
    void d.player.play();
    expect(d.log).toEqual(['claim demo', 'loading']);
  });

  it.each(['loading', 'playing'])('the browser refuses sound while the demo is "%s": it ends with one message', async (when) => {
    const d = await ready();
    const playing = d.player.play();
    if (when === 'playing') {
      d.request(0).done(SOUND);
      await playing;
    }
    d.last().block(new Error('NotAllowedError'));
    await flush();
    d.request(0).fail(new Error('too late'));
    await playing;
    expect(d.log.slice(-2)).toEqual(['off', `toast ${t('toast.soundBlocked')}`]);
    expect(d.log.filter((line) => line.startsWith('toast'))).toHaveLength(1);
    expect(d.last().active).toBe(false);
  });

  it('a refusal that comes after the demo was stopped says nothing', async () => {
    const d = await ready();
    void d.player.play();
    d.player.stop();
    d.last().block(new Error('NotAllowedError'));
    await flush();
    expect(d.log).toEqual(['claim demo', 'loading', 'off']);
  });

  it('stop, play again, then the first request fails: the second demo goes on', async () => {
    const d = await ready();
    const first = d.player.play();
    d.player.stop();
    const second = d.player.play();
    d.request(0).fail(new Error('network'));
    await first;
    d.request(1).done(SOUND);
    await second;
    expect(d.log.filter((line) => line.startsWith('toast'))).toEqual([]);
    expect(d.log.at(-1)).toBe('playing');
  });

  it('somebody else takes the sound, then the request fails: no message', async () => {
    const d = await ready();
    const playing = d.player.play();
    d.claim('live');
    d.request(0).fail(new Error('network'));
    await playing;
    expect(d.log).toEqual(['claim demo', 'loading', 'off', 'claim live']);
  });

  // R01
  it('stop, play again with the real loader: the second demo has a download of its own', async () => {
    vi.resetModules();
    const { loadDemoSound } = await import('../src/audio/demo-clip');
    const requests: Array<{ fail: (error: Error) => void; done: () => void; signal?: AbortSignal | null }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_address: string, init?: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            requests.push({ fail: reject, done: () => resolve(new Response(wavFile())), signal: init?.signal });
          })
      )
    );
    const d = demo();
    const player = new DemoPlayer({
      output: d.output,
      events: d.events,
      isFree: () => true,
      loadScript: d.loadScript,
      loadSound: loadDemoSound,
    });
    await player.prepare();
    const first = player.play();
    player.stop();
    const second = player.play();
    expect(requests).toHaveLength(2);
    expect(requests[0]?.signal?.aborted).toBe(true);
    defined(requests[0]).fail(new Error('aborted'));
    await first;
    defined(requests[1]).done();
    await second;
    expect(d.log.filter((line) => line.startsWith('toast'))).toEqual([]);
    expect(d.log.at(-1)).toBe('playing');
    vi.unstubAllGlobals();
  });

  // R02
  it('a sound that cannot be played gives one message, and the demo is over', async () => {
    const d = await ready();
    const playing = d.player.play();
    d.failPlay(new Error('NotSupportedError'));
    d.request(0).done(SOUND);
    await expect(playing).resolves.toBeUndefined();
    expect(d.log.slice(-2)).toEqual(['off', `toast ${t('toast.demoFailed')}`]);
    expect(d.last().active).toBe(false);
  });

  // R06
  it.each(['transcript:agent', 'play'] as const)('a call that starts during "%s" leaves the demo off', async (when) => {
    const d = await ready();
    if (when === 'play') d.onPlay(() => void d.claim('live'));
    else d.events.on('transcript:agent', () => void d.claim('live'));
    const playing = d.player.play();
    d.request(0).done(SOUND);
    await playing;
    expect(d.log).toContain('off');
    expect(d.log).not.toContain('playing');
  });

  it('nothing happens during a conversation', async () => {
    const d = await ready({ free: false });
    await d.player.play();
    expect(d.log).toEqual([]);
  });
});
