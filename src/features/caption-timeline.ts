/**
 * CaptionTimeline: what the avatar is saying, word by word, on the clock of the sound.
 *
 * Text and time come from the audio chunks, because the text of the service can arrive 1.2 s after the sound. Only an
 * answer without letters takes that text. Only `speech:interruption` cuts an answer: when a turn ends or a connection
 * breaks, the queued sound is still heard to its end.
 */
import { blankAudioTags } from '../audio/alignment-normalize';
import type { TypedEventBus, Unsub } from '../app/events';
import type { AppEvents, AudioChunkEvent } from '../app/app-types';

/** The last words stay this long after they were heard. */
const KEEP_SEC = 3;
/** Speed of an answer without letters. */
const CHARS_PER_SEC = 15;

interface Answer {
  /** The first chunk decides whether the letters or the text of the service are shown. */
  follows: 'letters' | 'text';
  startsAt: number;
  /** End of the sound of the last chunk. */
  soundEndsAt: number;
  /** Only for `text`: it was taken. */
  hasText: boolean;
  /** The agent has lost the turn since the last chunk. */
  lostTurn: boolean;
  isCut: boolean;
}

export class CaptionTimeline {
  private answer: Answer | null = null;
  private text = '';
  /** For each UTF-16 unit of `text`: when it is heard, in seconds of the audio clock. */
  private begins: number[] = [];
  /** Units that have begun. */
  private begun = 0;
  private lettersEndAt = 0;
  /** Text of the service that came before the first chunk of its answer. */
  private waitingText = '';
  private agentHasTurn = false;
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
      events.on('transcript:agent', (text) => {
        this.update();
        this.takeText(text);
        this.update();
      }),
      events.on('speech:interruption', () => {
        this.update();
        this.cut();
      }),
      events.on('transcript:user', () => {
        this.update();
        this.waitingText = '';
        this.forget();
      }),
      events.on('voice:session', ({ phase, turn }) => {
        this.update();
        this.agentHasTurn = phase === 'live' && turn === 'agent';
        if (this.answer && !this.agentHasTurn) this.answer.lostTurn = true;
        if (phase !== 'mic-prompt') return;
        this.waitingText = '';
        this.forget();
      }),
    ];
  }

  /** Call once per frame. */
  public update(): void {
    if (this.text === '') return;
    const now = this.now();
    while (this.begun < this.text.length && (this.begins[this.begun] ?? 0) <= now) this.begun++;
    this.show();
    if (now > this.lettersEndAt + KEEP_SEC) this.forget();
  }

  public dispose(): void {
    for (const unsub of this.unsubs.splice(0)) unsub();
  }

  private addChunk({ alignment, startTime, bytes, sampleRate }: AudioChunkEvent): void {
    const hasLetters = alignment.source !== 'energy-fallback';
    let { answer } = this;
    if (!answer || this.isOver(answer)) {
      this.forget();
      answer = {
        follows: hasLetters ? 'letters' : 'text',
        startsAt: startTime,
        soundEndsAt: startTime,
        hasText: false,
        lostTurn: false,
        isCut: false,
      };
      this.answer = answer;
      if (answer.follows === 'text' && this.waitingText !== '') this.spread(answer, this.waitingText);
      this.waitingText = '';
    }
    if (answer.follows === 'letters' && hasLetters) {
      // Sound of a new answer behind the old one, as after a reconnect: the service sends no blank between them.
      if (answer.lostTurn) this.push(' ', startTime, startTime);
      alignment.chars.forEach((char, i) => {
        const at = startTime + (alignment.char_start_times_ms[i] ?? 0) / 1000;
        this.push(char, at, at + (alignment.char_durations_ms[i] ?? 0) / 1000);
      });
    }
    answer.lostTurn = false;
    answer.soundEndsAt = startTime + bytes.length / 2 / sampleRate;
  }

  /** The next chunk belongs to another answer. */
  private isOver({ isCut, soundEndsAt, lostTurn }: Answer): boolean {
    return isCut || (this.now() >= soundEndsAt && (!this.agentHasTurn || lostTurn));
  }

  private takeText(text: string): void {
    const { answer } = this;
    if (answer?.follows === 'text' && !answer.hasText && !answer.isCut) this.spread(answer, text);
    else if (!answer || this.isOver(answer)) this.waitingText = text;
  }

  /** An even speed from the start of the first chunk. Stage directions such as "[laughs]" are not spoken. */
  private spread(answer: Answer, text: string): void {
    answer.hasText = true;
    const spoken = blankAudioTags([...text])
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    [...spoken].forEach((char, i) => {
      this.push(char, answer.startsAt + i / CHARS_PER_SEC, answer.startsAt + (i + 1) / CHARS_PER_SEC);
    });
  }

  private push(char: string, at: number, end: number): void {
    const isBlank = char.trim() === '';
    if (isBlank && (this.text === '' || this.text.endsWith(' '))) return;
    if (!isBlank) this.lettersEndAt = end;
    this.text += isBlank ? ' ' : char;
    while (this.begins.length < this.text.length) this.begins.push(at);
  }

  /** Only the words that were heard stay. */
  private cut(): void {
    this.waitingText = '';
    if (this.answer) this.answer.isCut = true;
    const end = this.wordEnd();
    if (end === 0) {
      this.clearText();
      return;
    }
    this.text = this.text.slice(0, end);
    this.begins.length = end;
    this.begun = end;
    this.lettersEndAt = Math.min(this.lettersEndAt, this.now());
    this.show();
  }

  /** End of the last word that has begun. */
  private wordEnd(): number {
    let end = this.begun;
    if (this.text[end - 1] === ' ') return end - 1;
    while (end > 0 && end < this.text.length && this.text[end] !== ' ') end++;
    return end;
  }

  private show(): void {
    const spokenChars = this.wordEnd();
    if (this.shown?.spokenChars === spokenChars && this.shown.text === this.text) return;
    this.shown = { text: this.text, spokenChars };
    this.events.emit('caption:line', this.shown);
  }

  private forget(): void {
    this.answer = null;
    this.clearText();
  }

  private clearText(): void {
    this.text = '';
    this.begins = [];
    this.begun = 0;
    if (this.shown === null) return;
    this.shown = null;
    this.events.emit('caption:line', null);
  }
}
