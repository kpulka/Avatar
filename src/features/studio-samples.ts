/**
 * StudioSamples: speech without a call, for tests in the Studio and for `avatar:say` of an embedding page.
 */
import { blankAudioTags } from '../audio/alignment-normalize';
import { predictFrames } from '../lipsync/a2f-backend';
import { buildDemoFrames, synthesizeDemoAudio } from '../lipsync/demo-frames';
import type { CharAlignment, FramesClip } from '../types/avatar';
import type { TypedEventBus } from '../app/events';
import type { A2fStatsEvent, AppEvents, StudioSamplesService } from '../app/app-types';
import { t, type CopySlot } from '../app/copy';
import { safeError } from '../app/safe-url';
import type { Playback, PlaybackHooks, SpeechOutput } from './speech-output';

const PHRASES = {
  pl: 'Dzie\u0144 dobry! Ciesz\u0119 si\u0119, \u017ce mog\u0119 z Tob\u0105 dzisiaj porozmawia\u0107.',
  en: 'Hello! I am delighted to speak with you and assist you today.',
};
const A2F_PHRASE = 'This is an A2F frames demo';
const A2F_VOICE_URL = `${import.meta.env.BASE_URL}demo/demo-speech.wav`;
const SAMPLE_RATE = 44100;
const SAMPLE_SEC = 2.4;

export interface StudioSamplesDeps {
  output: SpeechOutput;
  events: TypedEventBus<AppEvents>;
  hasFace: () => boolean;
  getA2fUrl: () => string;
  decode: (file: ArrayBuffer) => Promise<AudioBuffer>;
  predict?: typeof predictFrames;
}

/** A tone with the loudness of a sentence, and the letters spread evenly over it. Stage directions stay silent, as in a call. */
export function sampleSpeech(text: string): { pcm: Uint8Array; sampleRate: number; alignment: CharAlignment } {
  const samples = new Int16Array(Math.floor(SAMPLE_RATE * SAMPLE_SEC));
  for (let i = 0; i < samples.length; i++) {
    const sec = i / SAMPLE_RATE;
    const tone = (hz: number): number => Math.sin(2 * Math.PI * hz * sec);
    const voice = 0.5 * tone(140) + 0.3 * tone(280) + 0.2 * tone(420);
    samples[i] = Math.floor(voice * Math.sin((sec / SAMPLE_SEC) * Math.PI) * 12000);
  }
  const chars = blankAudioTags(text.split(''));
  const letterMs = (SAMPLE_SEC * 1000) / chars.length;
  return {
    pcm: new Uint8Array(samples.buffer),
    sampleRate: SAMPLE_RATE,
    alignment: { chars, char_start_times_ms: chars.map((_, i) => i * letterMs), char_durations_ms: chars.map(() => letterMs) },
  };
}

/** Float samples between -1 and 1 to 16-bit PCM bytes. */
function toPcm16(samples: Float32Array): Uint8Array {
  return new Uint8Array(Int16Array.from(samples, (value) => Math.floor(Math.max(-1, Math.min(1, value)) * 0x7fff)).buffer);
}

function mixToMono(audio: AudioBuffer): Float32Array {
  const mono = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    audio.getChannelData(channel).forEach((value, i) => (mono[i] = (mono[i] ?? 0) + value / audio.numberOfChannels));
  }
  return mono;
}

export class StudioSamples implements StudioSamplesService {
  constructor(private readonly deps: StudioSamplesDeps) {}

  public say(text: string): Playback {
    const playback = this.claim();
    this.playSample(playback, text);
    return playback;
  }

  public phrase(lang: 'pl' | 'en'): void {
    this.deps.events.emit('transcript:user', t('animation.calibrationLabelPrefix', { lang: lang.toUpperCase() }));
    this.deps.events.emit('transcript:agent', PHRASES[lang]);
    this.say(PHRASES[lang]);
  }

  public async a2f(): Promise<void> {
    const { events } = this.deps;
    if (!this.deps.hasFace()) {
      events.emit('toast', { message: t('toast.loadAvatarFirst'), type: 'error' });
      return;
    }
    const upload = new AbortController();
    const playback = this.claim({ cancelled: () => upload.abort() }); // in the click, before the first await
    const recording = await this.loadRecording();
    if (!playback.active) return;
    const real = recording ? await this.predictReal(recording.file, upload.signal) : null;
    if (!playback.active) return;

    if (recording && real) {
      playback.play(recording.pcm, recording.sampleRate, { clip: real.clip });
      const rtf = recording.durationSec > 0 ? real.predictMs / (recording.durationSec * 1000) : 0;
      const { fps } = real.clip;
      const frames = real.clip.frames.length;
      this.report(
        { source: 'local', predictMs: real.predictMs, frames, fps, rtf },
        t('toast.a2fLocalResult', { frames, fps, ms: real.predictMs, rtf: rtf.toFixed(2) })
      );
      return;
    }
    // No server: the recording, or a synthetic voice, with frames made from the text.
    const durationSec = recording?.durationSec ?? Math.min(6, Math.max(2, A2F_PHRASE.length * 0.11));
    const clip = buildDemoFrames(SAMPLE_RATE, durationSec, A2F_PHRASE);
    const start = recording
      ? playback.play(recording.pcm, recording.sampleRate, { clip })
      : playback.play(toPcm16(synthesizeDemoAudio(SAMPLE_RATE, durationSec, A2F_PHRASE)), SAMPLE_RATE, { clip });
    const stats = { frames: clip.frames.length, fps: clip.fps };
    this.report(
      { source: recording ? 'voice' : 'synthetic', ...stats },
      t('toast.a2fDemoResult', { ...stats, base: start.toFixed(3) }) + t(recording ? 'toast.a2fDemoVoice' : 'toast.a2fDemoSynthetic')
    );
  }

  /** Three sentences, the first two are cut in the middle. Ends when somebody else speaks or the output is cancelled. */
  public async stress(): Promise<void> {
    const { output, events } = this.deps;
    const toast = (slot: CopySlot): void => events.emit('toast', { message: t(slot), type: 'success' });
    const cutAfter = async (ms: number, slot: CopySlot, text: string, done: CopySlot): Promise<boolean> => {
      events.emit('transcript:agent', t(slot));
      const sentence = this.hold();
      this.playSample(sentence.playback, text);
      if (!(await sentence.lasted(ms))) return false;
      sentence.playback.cancel('client_interrupted');
      if (output.owner() !== null) return false;
      // The pause holds the output too: whoever speaks in it, even briefly, ends the sequence.
      const pause = this.hold();
      toast(done);
      return pause.lasted(300);
    };
    toast('poc.start');
    events.emit('transcript:user', t('poc.transcriptUser'));
    if (!(await cutAfter(600, 'poc.phase1', 'First phrase will be abruptly interrupted midway.', 'poc.interrupt1'))) return;
    if (!(await cutAfter(400, 'poc.phase2', 'Second phrase tested for bilabial stop.', 'poc.interrupt2'))) return;
    events.emit('transcript:agent', t('poc.phase3'));
    this.say('Final smooth sentence demonstrating natural relaxation.');
    toast('poc.done');
  }

  /** A claim for a sample. Without sound nothing would ever end it, so a refusal of the browser does. */
  private claim(hooks?: PlaybackHooks): Playback {
    const playback = this.deps.output.claim('studio', hooks);
    playback.unlocked.catch((error: unknown) => {
      if (!playback.active) return;
      console.warn('[StudioSamples] The browser does not allow sound:', error);
      playback.cancel();
      this.deps.events.emit('toast', { message: t('toast.soundBlocked'), type: 'error' });
    });
    return playback;
  }

  /** A claim with a wait that ends early, with false, as soon as the claim is over. */
  private hold(): { playback: Playback; lasted: (ms: number) => Promise<boolean> } {
    let over = (): void => undefined;
    const playback = this.claim({ cancelled: () => over() });
    const lasted = (ms: number): Promise<boolean> =>
      new Promise((resolve) => {
        if (!playback.active) return resolve(false);
        const timer = setTimeout(() => resolve(true), ms);
        over = () => {
          clearTimeout(timer);
          resolve(false);
        };
      });
    return { playback, lasted };
  }

  private playSample(playback: Playback, text: string): void {
    const { pcm, sampleRate, alignment } = sampleSpeech(text);
    playback.play(pcm, sampleRate, { alignment });
  }

  private report(stats: A2fStatsEvent, message: string): void {
    this.deps.events.emit('a2f:stats', stats);
    this.deps.events.emit('toast', { message, type: 'success' });
  }

  private async loadRecording(): Promise<{ file: ArrayBuffer; pcm: Uint8Array; sampleRate: number; durationSec: number } | null> {
    try {
      const response = await fetch(A2F_VOICE_URL);
      if (!response.ok) return null;
      const file = await response.arrayBuffer();
      const audio = await this.deps.decode(file.slice(0)); // decoding empties its input
      return audio.length > 0 ? { file, pcm: toPcm16(mixToMono(audio)), sampleRate: audio.sampleRate, durationSec: audio.duration } : null;
    } catch (error) {
      console.warn('[StudioSamples] demo-speech.wav is not usable:', error);
      return null;
    }
  }

  private async predictReal(file: ArrayBuffer, signal: AbortSignal): Promise<{ clip: FramesClip; predictMs: number } | null> {
    const url = this.deps.getA2fUrl().trim();
    if (!url) return null;
    try {
      const { parsed, predictMs } = await (this.deps.predict ?? predictFrames)(url, new Blob([file], { type: 'audio/wav' }), {
        timeoutMs: 20_000,
        signal,
      });
      return parsed.clip.frames.length ? { clip: parsed.clip, predictMs } : null;
    } catch (error) {
      if (!signal.aborted) console.warn('[StudioSamples] The local A2F server did not answer:', safeError(error));
      return null;
    }
  }
}
