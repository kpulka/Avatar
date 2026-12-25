/**
 * AnswerEmotions: the expression of the face belongs to the answer that is heard, not to the one that has just arrived.
 *
 * An answer can wait behind another one, so its expression waits with it. The agent chooses with `set_emotion`, and
 * its choice stays until the next question; without a choice the words of the answer decide.
 */
import type { Answer, AppEvents } from '../app/app-types';
import type { TypedEventBus, Unsub } from '../app/events';
import type { EmotionType } from '../realism/emotion-layer';

/** The part of `FaceController` that is used here. */
export interface EmotionFace {
  setEmotion(emotion: EmotionType): void;
  analyzeAndApplyEmotion(text: string): void;
}

interface Entry {
  answer: Answer;
  isLive: boolean;
  startsAt: number;
  /** What the agent has chosen for it. */
  chosen: EmotionType | null;
}

export class AnswerEmotions {
  /** Answers whose sound is not heard yet, the oldest first. */
  private waiting: Entry[] = [];
  private heard: Entry | null = null;
  /** The answer that is heard still needs its words: they can come later than its sound. */
  private needsWords = false;
  /** The answer of the agent whose sound came last. */
  private received: Answer | null = null;
  /** Chosen before the first sound of its answer has come. */
  private chosenForNext: EmotionType | null = null;
  /** The last choice of the agent that was heard. It also counts for the answers after it. */
  private held: EmotionType | null = null;
  private readonly unsubs: Unsub[];

  /** `now` gives the time that is heard at this moment, in seconds of the audio clock. */
  constructor(
    events: TypedEventBus<AppEvents>,
    private readonly now: () => number,
    private readonly face: () => EmotionFace | null
  ) {
    this.unsubs = [
      events.on('audio:chunk', ({ answer, owner, startTime }) => {
        if (!answer || (this.waiting.at(-1) ?? this.heard)?.answer === answer) return;
        const isLive = owner === 'live';
        this.waiting.push({ answer, isLive, startsAt: startTime, chosen: isLive ? this.chosenForNext : null });
        if (!isLive) return;
        this.chosenForNext = null;
        this.received = answer;
      }),
      events.on('speech:interruption', (reason) => {
        this.update(); // a hidden tab has no frames, so an answer may have begun unnoticed
        this.forgetAnswers();
        // Skip and a sample cut only what is queued here. The visitor also stops the answer that the agent prepares.
        if (reason === 'user_interrupted') this.chosenForNext = null;
      }),
      events.on('transcript:user', () => {
        this.forgetAnswers();
        this.forgetChoices();
      }),
      events.on('voice:session', ({ phase }) => {
        if (phase === 'reconnecting') this.chosenForNext = null;
        // The last sentence can be heard after "off", so its choice may come later; a new call begins without it.
        if (phase === 'off' || phase === 'mic-prompt') this.forgetChoices();
      }),
    ];
  }

  /** The tool call belongs to the answer that is being received; between two answers it belongs to the next one. */
  public choose(emotion: EmotionType): void {
    const { received, heard } = this;
    if (!received || received.isOver) {
      this.chosenForNext = emotion;
    } else if (heard?.answer === received) {
      heard.chosen = emotion;
      this.begin(heard);
    } else {
      const entry = this.waiting.find(({ answer }) => answer === received);
      if (entry) entry.chosen = emotion; // otherwise its sound was cut, and nobody hears the rest
    }
  }

  /** Call once per frame. */
  public update(): void {
    for (let next = this.waiting[0]; next && this.now() >= next.startsAt; next = this.waiting[0]) {
      this.waiting.shift();
      this.begin(next);
    }
    const text = this.heard?.answer.text ?? '';
    if (!this.needsWords || text === '') return;
    this.needsWords = false;
    this.face()?.analyzeAndApplyEmotion(text);
  }

  public dispose(): void {
    for (const unsub of this.unsubs.splice(0)) unsub();
  }

  private begin(entry: Entry): void {
    this.heard = entry;
    this.held = entry.chosen ?? this.held;
    const choice = entry.isLive ? this.held : null;
    this.needsWords = choice === null;
    if (choice !== null) this.face()?.setEmotion(choice);
  }

  private forgetAnswers(): void {
    this.waiting = [];
    this.heard = null;
    this.needsWords = false;
  }

  private forgetChoices(): void {
    this.held = null;
    this.chosenForNext = null;
  }
}
