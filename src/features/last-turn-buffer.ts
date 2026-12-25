/**
 * LastTurnBuffer (Phase 11, 11-05): buffer of the agent's last turn — a SINGLE PCM source for both
 * comparison tracks (fairness by construction: the LIVE track plays the same bytes that the A2F track
 * sends to `/predict`).
 *
 * Input contract: `audio:chunk` with `{ bytes, alignment, startTime, epoch, sampleRate, answer }` (11-02).
 */
import { CharAlignment } from '../types/avatar';
import { TypedEventBus, Unsub } from '../app/events';
import type { Answer, AppEvents } from '../app/app-types';

export interface TurnChunk {
  bytes: Uint8Array;
  alignment: CharAlignment;
  startTime: number;
}

export interface LastTurn {
  chunks: TurnChunk[];
  sampleRate: number;
  text: string;
}

export interface LastTurnBufferDeps {
  events: TypedEventBus<AppEvents>;
  /** Buffer length limit in seconds (default 60). */
  maxSeconds?: number;
}

export class LastTurnBuffer {
  private readonly events: TypedEventBus<AppEvents>;
  private readonly maxSeconds: number;
  private chunks: TurnChunk[] = [];
  private sampleRate = 0;
  private text = '';
  private durationSec = 0;
  private epoch = 0;
  /** The answer of the buffered chunks, when they name one. */
  private answer: Answer | undefined;
  /** The turn is over. It stays until the next chunk begins a new one, so Compare also works during a call. */
  private complete = false;
  private readonly subscriptions: Unsub[] = [];

  constructor(deps: LastTurnBufferDeps) {
    this.events = deps.events;
    this.maxSeconds = deps.maxSeconds ?? 60;

    this.subscriptions.push(
      this.events.on('audio:chunk', (chunk) => {
        if (!chunk.bytes.length || chunk.sampleRate <= 0) return;
        // The next answer can arrive while this one is still heard: nothing else changes then.
        if (chunk.answer && chunk.answer !== this.answer) this.clear();
        // After a cut the sound has another epoch: this chunk belongs to somebody else.
        if (this.complete || chunk.epoch !== this.epoch) this.clear();
        // A turn has one rate. Another one means other audio (a sample phrase after an answer): the replay would get the wrong pitch.
        if (this.chunks.length > 0 && chunk.sampleRate !== this.sampleRate) this.clear();
        const chunkSec = chunk.bytes.byteLength / 2 / chunk.sampleRate;
        if (this.durationSec + chunkSec > this.maxSeconds) {
          console.warn('[LastTurnBuffer] Turn length limit reached — clearing the buffer.');
          this.clear();
        }
        this.chunks.push({
          bytes: new Uint8Array(chunk.bytes),
          alignment: chunk.alignment,
          startTime: chunk.startTime,
        });
        this.sampleRate = chunk.sampleRate;
        this.epoch = chunk.epoch;
        this.answer = chunk.answer;
        this.durationSec += chunkSec;
      }),
      this.events.on('transcript:agent', (text) => {
        this.text = text;
      }),
      this.events.on('transcript:user', () => this.clear()),
      // A demo gives an answer of its own; two in a row must not become one.
      this.events.on('demo:state', (state) => {
        if (state === 'loading') this.clear();
      }),
      this.events.on('voice:state', (state) => {
        if (state !== 'speaking') this.complete = true;
      }),
      // What comes after a lost connection is a new answer, also while the old one is still heard.
      this.events.on('voice:session', ({ phase }) => {
        if (phase === 'reconnecting') this.complete = true;
      })
    );
  }

  public hasTurn(): boolean {
    return this.getLastTurn() !== null;
  }

  public getLastTurn(): LastTurn | null {
    if (this.chunks.length === 0 || this.sampleRate <= 0) return null;
    return {
      chunks: this.chunks.map((chunk) => ({ ...chunk })),
      sampleRate: this.sampleRate,
      text: this.answer ? this.answer.text : this.text,
    };
  }

  public getSampleRate(): number {
    return this.sampleRate;
  }

  public getDurationSec(): number {
    return this.durationSec;
  }

  public concatPcm(): Uint8Array | null {
    if (this.chunks.length === 0) return null;
    const total = this.chunks.reduce((sum, chunk) => sum + chunk.bytes.byteLength, 0);
    if (total === 0) return null;
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      merged.set(chunk.bytes, offset);
      offset += chunk.bytes.byteLength;
    }
    return merged;
  }

  public clear(): void {
    this.chunks = [];
    this.durationSec = 0;
    this.answer = undefined;
    this.complete = false;
  }

  public dispose(): void {
    for (const unsub of this.subscriptions.splice(0)) {
      unsub();
    }
    this.clear();
  }
}
