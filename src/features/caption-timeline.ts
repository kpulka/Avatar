/**
 * CaptionTimeline: what the avatar is saying, word by word, on the clock of the sound.
 *
 * Every chunk names its answer, and whoever speaks decides where an answer begins and ends (`Answer` in app-types.ts).
 * Text and time come from the letters of the chunks, because the text of the service can arrive 1.2 s after the sound.
 * Only an answer without letters takes that text. Only `speech:interruption` cuts an answer: when a turn ends or a
 * connection breaks, the queued sound is still heard to its end, and the next answer waits behind it.
 */
import { blankAudioTags } from '../audio/alignment-normalize';
import type { TypedEventBus, Unsub } from '../app/events';
import type { Answer, AppEvents, AudioChunkEvent } from '../app/app-types';

/** The last words stay this long after they were heard. */
const KEEP_SEC = 3;
/** Speed of an answer without letters. */
const CHARS_PER_SEC = 15;

/** The caption of one answer. */
interface Segment {
  answer: Answer;
  /** The first chunk decides whether the letters or the text of the service are shown. */
  follows: 'letters' | 'text';
  startsAt: number;
  /** End of the sound of the last chunk, or the moment of the cut. */
  soundEndsAt: number;
  text: string;
  /** For each UTF-16 unit of `text`: when it is heard, in seconds of the audio clock. */
  begins: number[];
  /** Units that have begun. */
  begun: number;
  lettersEndAt: number;
  isCut: boolean;
}

export class CaptionTimeline {
  /** The answer that is shown, and those whose sound is queued behind it. */
  private segments: Segment[] = [];
  /** What the last event said. */
  private shown: AppEvents['caption:line'] = null;
  private readonly unsubs: Unsub[];

  /** `now` gives the time that is heard at this moment, in seconds of the audio clock. */
  constructor(
    private readonly events: TypedEventBus<AppEvents>,
    private readonly now: () => number
  ) {
    // Every reaction begins with update(): a hidden tab has no frames, so the caption may be far behind.
    this.unsubs = [
      events.on('audio:chunk', (chunk) => {
        this.update();
        this.addChunk(chunk);
        this.update();
      }),
      events.on('speech:interruption', () => {
        this.update();
        this.cut();
      }),
      events.on('transcript:user', () => {
        this.update();
        this.forget();
      }),
      events.on('voice:session', ({ phase }) => {
        this.update();
        if (phase === 'mic-prompt') this.forget();
      }),
    ];
  }

  /** Call once per frame. */
  public update(): void {
    let segment = this.segments[0];
    if (!segment) return;
    const now = this.now();
    for (let next = this.segments[1]; next && now >= segment.soundEndsAt; next = this.segments[1]) {
      this.finish(segment, now);
      this.segments.shift();
      this.hide();
      segment = next;
    }
    if (segment.answer.isOver && now >= segment.soundEndsAt) {
      this.finish(segment, now);
    } else {
      this.takeText(segment);
      while (segment.begun < segment.text.length && (segment.begins[segment.begun] ?? 0) <= now) segment.begun++;
      this.show(segment, now);
    }
    if (now > Math.max(segment.lettersEndAt, segment.soundEndsAt) + KEEP_SEC) this.forget();
  }

  public dispose(): void {
    for (const unsub of this.unsubs.splice(0)) unsub();
  }

  /** Nothing more is heard of it, so all of it was heard, also when a guessed speed is behind. */
  private finish(segment: Segment, now: number): void {
    this.takeText(segment);
    segment.begun = segment.text.length;
    segment.lettersEndAt = Math.min(segment.lettersEndAt, segment.soundEndsAt);
    this.show(segment, now);
  }

  private addChunk({ alignment, startTime, bytes, sampleRate, answer }: AudioChunkEvent): void {
    const hasLetters = alignment.source !== 'energy-fallback';
    let segment = this.segments.at(-1);
    if (!segment || !answer || segment.answer !== answer) {
      segment = {
        answer: answer ?? { text: '', isOver: true },
        follows: hasLetters ? 'letters' : 'text',
        startsAt: startTime,
        soundEndsAt: startTime,
        text: '',
        begins: [],
        begun: 0,
        lettersEndAt: startTime,
        isCut: false,
      };
      this.segments.push(segment);
    }
    if (segment.follows === 'letters' && hasLetters) {
      for (const [i, char] of alignment.chars.entries()) {
        const at = startTime + (alignment.char_start_times_ms[i] ?? 0) / 1000;
        push(segment, char, at, at + (alignment.char_durations_ms[i] ?? 0) / 1000);
      }
    }
    segment.soundEndsAt = startTime + bytes.length / 2 / sampleRate;
  }

  /**
   * An answer without letters takes its text as soon as it is there: an even speed from the start of the first chunk.
   * Stage directions such as "[laughs]" are not spoken.
   */
  private takeText(segment: Segment): void {
    const { answer, follows, startsAt } = segment;
    if (follows !== 'text' || segment.text !== '' || segment.isCut || answer.text === '') return;
    const spoken = blankAudioTags([...answer.text])
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    [...spoken].forEach((char, i) => push(segment, char, startsAt + i / CHARS_PER_SEC, startsAt + (i + 1) / CHARS_PER_SEC));
  }

  /** Only the words that were heard stay. */
  private cut(): void {
    const segment = this.segments[0];
    if (!segment) return;
    const end = wordEnd(segment);
    if (end === 0) {
      this.forget();
      return;
    }
    const now = this.now();
    this.segments.length = 1; // nobody has heard anything of the answers behind it
    segment.isCut = true;
    segment.text = segment.text.slice(0, end);
    segment.begins.length = end;
    segment.begun = end;
    segment.lettersEndAt = Math.min(segment.lettersEndAt, now);
    segment.soundEndsAt = Math.min(segment.soundEndsAt, now);
    this.show(segment, now);
  }

  private show(segment: Segment, now: number): void {
    const { text, startsAt, answer, isCut } = segment;
    if (text === '' && now < startsAt) return; // nothing to read and nothing to hear yet
    const spokenChars = wordEnd(segment);
    const isOpen = !answer.isOver && !isCut;
    const { shown } = this;
    if (shown?.spokenChars === spokenChars && shown.text === text && (shown.isOpen ?? false) === isOpen) return;
    this.shown = isOpen ? { text, spokenChars, isOpen } : { text, spokenChars };
    this.events.emit('caption:line', this.shown);
  }

  private hide(): void {
    if (this.shown === null) return;
    this.shown = null;
    this.events.emit('caption:line', null);
  }

  private forget(): void {
    this.segments = [];
    this.hide();
  }
}

/** Several blanks become one, and there is none at the start. */
function push(segment: Segment, char: string, at: number, end: number): void {
  const isBlank = char.trim() === '';
  if (isBlank && (segment.text === '' || segment.text.endsWith(' '))) return;
  if (!isBlank) segment.lettersEndAt = end;
  segment.text += isBlank ? ' ' : char;
  while (segment.begins.length < segment.text.length) segment.begins.push(at);
}

/** End of the last word that has begun. */
function wordEnd({ text, begun }: Segment): number {
  let end = begun;
  if (text[end - 1] === ' ') return end - 1;
  while (end > 0 && end < text.length && text[end] !== ' ') end++;
  return end;
}
