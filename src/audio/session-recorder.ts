/**
 * SessionRecorder: writes down one call, so that it can be played again in a test. The format is in docs/2.
 *
 * What gets into the file is decided by a list of known fields. Everything else is replaced by its type and length
 * before it is stored, so a field that the service adds tomorrow cannot leak. The file stays in the memory of the page
 * until the owner saves it.
 */
import type { WireTap } from './raw-wss-client';

/** Stands in the file in place of an id, an address with parameters or a key. */
export const REDACTED = 'REDACTED';
export const MAX_MS = 30 * 60_000;
export const MAX_BYTES = 50_000_000;
/** Room for the last line, which says why the recording has stopped. */
const LAST_LINE_BYTES = 200;

export interface RecorderState {
  /** `armed`: the next call will be recorded. */
  phase: 'off' | 'armed' | 'recording';
  leaveOutSound: boolean;
  hasFile: boolean;
  /** This limit has ended the last recording. */
  limit?: 'time' | 'size';
}

/** Stands in the file in place of a value that is not kept. */
export interface LeftOut {
  left_out: string;
  length?: number;
}
export interface LeftOutSound {
  left_out: 'sound';
  bytes: number;
  /** As the greeting has named it, for example `pcm_16000`. */
  format: string;
}

export interface SessionHeader {
  format: 'avatar-session';
  version: 1;
  /** Year and month. The exact time would lead to the visitor in the history of the service. */
  startedAt: string;
  client: 'avatar-webgl';
  agentSound: 'kept' | 'left-out';
}

type StopReason = 'switch' | 'time' | 'size';
type SessionEvent =
  | { dir: 'in'; msg: unknown }
  | { dir: 'out'; type: string; bytes: number }
  | { dir: 'socket'; event: 'connecting' | 'open' | 'error' }
  | { dir: 'socket'; event: 'close'; code: number; reason: string }
  | { dir: 'socket'; event: 'end'; by: Parameters<WireTap['ended']>[0] }
  | { dir: 'recorder'; event: 'stopped'; reason: StopReason };
/** `t`: milliseconds since the call began, one clock for all connections. `n`: number of the connection, from 1. */
export type SessionLine = { t: number; n: number } & SessionEvent;

interface Recording {
  lines: string[];
  bytes: number;
  readonly add: (event: SessionEvent) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class SessionRecorder {
  private state: Readonly<RecorderState> = { phase: 'off', leaveOutSound: true, hasFile: false };
  private recording: Recording | null = null;
  private lines: string[] | null = null;
  private readonly listeners = new Set<(state: Readonly<RecorderState>) => void>();

  public getState(): Readonly<RecorderState> {
    return this.state;
  }

  public onChange(listener: (state: Readonly<RecorderState>) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** On: the next call is recorded. Off: also a recording that runs stops at once. */
  public setArmed(on: boolean): void {
    if (!on && this.recording) this.stop('switch');
    else if (!this.recording) this.set({ phase: on ? 'armed' : 'off', limit: undefined });
  }

  /** Counts for the next recording. */
  public setLeaveOutSound(on: boolean): void {
    this.set({ leaveOutSound: on });
  }

  /** The last recording. */
  public getFile(): File | null {
    if (!this.lines) return null;
    return new File([this.lines.join('')], 'call.avatar-session.jsonl', { type: 'application/x-ndjson' });
  }

  /** A call begins. Returns the listener for its socket client when this call is recorded. */
  public begin(agentId: string): WireTap | undefined {
    if (this.state.phase !== 'armed') return undefined;
    const { leaveOutSound } = this.state;
    const cleaner = new Cleaner(leaveOutSound, agentId);
    const encoder = new TextEncoder();
    const beganAt = performance.now();
    let connection = 0;
    const recording: Recording = {
      lines: [],
      bytes: 0,
      add: (event) => {
        if (this.recording !== recording) return; // it has stopped, and the call goes on
        const line: SessionLine = { t: Math.round(performance.now() - beganAt), n: connection, ...event };
        const text = `${JSON.stringify(line)}\n`;
        const bytes = encoder.encode(text).length;
        if (event.dir !== 'recorder' && recording.bytes + bytes > MAX_BYTES - LAST_LINE_BYTES) {
          this.stop('size');
          return;
        }
        recording.lines.push(text);
        recording.bytes += bytes;
      },
      timer: setTimeout(() => this.stop('time'), MAX_MS),
    };
    const header: SessionHeader = {
      format: 'avatar-session',
      version: 1,
      startedAt: new Date().toISOString().slice(0, 7),
      client: 'avatar-webgl',
      agentSound: leaveOutSound ? 'left-out' : 'kept',
    };
    const first = `${JSON.stringify(header)}\n`;
    recording.lines.push(first);
    recording.bytes = first.length;
    this.recording = recording;
    this.lines = null;
    this.set({ phase: 'recording', hasFile: false, limit: undefined });
    const { add } = recording;
    return {
      connecting: () => {
        connection++;
        add({ dir: 'socket', event: 'connecting' });
      },
      opened: () => add({ dir: 'socket', event: 'open' }),
      failed: () => add({ dir: 'socket', event: 'error' }),
      received: (data) => add({ dir: 'in', msg: cleaner.message(data) }),
      sent: (type, bytes) => add({ dir: 'out', type, bytes }),
      closed: (code, reason) => add({ dir: 'socket', event: 'close', code, reason: kindOfReason(reason) }),
      ended: (by) => {
        add({ dir: 'socket', event: 'end', by });
        if (this.recording === recording) this.finish();
      },
    };
  }

  private stop(reason: StopReason): void {
    this.recording?.add({ dir: 'recorder', event: 'stopped', reason });
    this.finish(reason === 'switch' ? undefined : reason);
  }

  private finish(limit?: 'time' | 'size'): void {
    if (!this.recording) return;
    clearTimeout(this.recording.timer);
    this.lines = this.recording.lines;
    this.recording = null;
    this.set({ phase: 'off', hasFile: true, limit });
  }

  private set(patch: Partial<RecorderState>): void {
    const { limit, ...rest } = { ...this.state, ...patch };
    this.state = limit ? { ...rest, limit } : rest;
    for (const listener of [...this.listeners]) listener(this.state);
  }
}

/** The words of the server can hold anything, so only their kind is kept. */
function kindOfReason(reason: string): string {
  if (reason === '') return 'none';
  if (/quota|credit|limit|exceed/i.test(reason)) return 'limit';
  if (/auth|allow|forbid|permission|denied/i.test(reason)) return 'refused';
  if (/time|idle|inactiv/i.test(reason)) return 'timeout';
  return 'other';
}

/** What may be kept of a value. An object lists its known fields. */
type Rule = 'name' | 'text' | 'number' | 'flag' | 'id' | 'format' | 'sound' | 'letters' | 'times' | { readonly [field: string]: Rule };

const LETTERS: Rule = {
  chars: 'letters',
  characters: 'letters',
  char_start_times_ms: 'times',
  char_durations_ms: 'times',
  chars_durations_ms: 'times',
  character_start_times_seconds: 'times',
  character_end_times_seconds: 'times',
};

/** The known fields of all messages (docs/2). */
const MESSAGE: Rule = {
  type: 'name',
  conversation_initiation_metadata_event: { conversation_id: 'id', agent_output_audio_format: 'format', user_input_audio_format: 'text' },
  audio_event: {
    audio_base_64: 'sound',
    event_id: 'number',
    is_final: 'flag',
    alignment: LETTERS,
    normalized_alignment: LETTERS,
    alignments: LETTERS,
  },
  ping_event: { event_id: 'number', ping_ms: 'number' },
  interruption_event: { event_id: 'number' },
  user_transcription_event: { user_transcript: 'text', event_id: 'number' },
  agent_response_event: { agent_response: 'text', event_id: 'number' },
  agent_response_correction_event: { original_agent_response: 'text', corrected_agent_response: 'text', event_id: 'number' },
  vad_score_event: { vad_score: 'number' },
  client_tool_call: { tool_name: 'text', tool_call_id: 'id', event_id: 'number', expects_response: 'flag' },
};

/** Turns the messages of one call into what may be kept of them. */
class Cleaner {
  /** Ids of this call. They are removed from the texts too. */
  private readonly ids: string[] = [];
  private format = 'pcm_16000';

  constructor(
    private readonly leaveOutSound: boolean,
    agentId: string
  ) {
    this.learn(agentId);
  }

  public message(data: unknown): unknown {
    if (typeof data !== 'string') return leftOut(data);
    try {
      return this.clean(JSON.parse(data), MESSAGE);
    } catch {
      return leftOut(data);
    }
  }

  private clean(value: unknown, rule: Rule | undefined): unknown {
    if (value === null) return null;
    if (typeof rule === 'object') {
      if (typeof value !== 'object' || Array.isArray(value)) return leftOut(value);
      const fields = Object.entries(value).map(([name, field]): [string, unknown] => [
        this.name(name),
        this.clean(field, Object.hasOwn(rule, name) ? rule[name] : undefined),
      ]);
      return Object.fromEntries(fields);
    }
    switch (rule) {
      case 'number':
        return typeof value === 'number' ? value : leftOut(value);
      case 'flag':
        return typeof value === 'boolean' ? value : leftOut(value);
      case 'times':
        return Array.isArray(value) && value.every((time) => typeof time === 'number') ? value : leftOut(value);
      case 'letters':
        return Array.isArray(value) && value.every((letter) => typeof letter === 'string') ? this.letters(value) : leftOut(value);
    }
    if (typeof value !== 'string') return leftOut(value);
    switch (rule) {
      case 'name':
        return this.name(value);
      case 'text':
        return this.text(value);
      case 'format':
        return (this.format = this.text(value));
      case 'id':
        this.learn(value);
        return REDACTED;
      case 'sound':
        return this.sound(value);
      default:
        return leftOut(value);
    }
  }

  /** A short id could be a usual word, and then the texts would lose it. */
  private learn(id: string): void {
    if (id.length >= 8) this.ids.push(id);
  }

  private name(name: string): string {
    return /^[a-z_][\w-]{0,60}$/i.test(name) && findSecrets(name, this.ids).length === 0 ? name : REDACTED;
  }

  private text(text: string): string {
    let kept = '';
    let from = 0;
    for (const [start, end] of findSecrets(text, this.ids)) {
      kept += text.slice(from, start) + REDACTED;
      from = end;
    }
    return kept + text.slice(from);
  }

  /** The number of the letters stays, because each has its time. */
  private letters(letters: string[]): string[] {
    const secrets = findSecrets(letters.join(''), this.ids);
    let at = 0;
    return letters.map((letter) => {
      const from = at;
      at += letter.length;
      return secrets.some(([start, end]) => from < end && at > start) ? '*'.repeat(letter.length) : letter;
    });
  }

  private sound(base64: string): string | LeftOut | LeftOutSound {
    const [, digits] = /^([A-Za-z0-9+/]*)={0,2}$/.exec(base64) ?? [];
    if (digits === undefined) return leftOut(base64);
    if (!this.leaveOutSound) return base64;
    return { left_out: 'sound', bytes: Math.floor((digits.length * 3) / 4), format: this.format };
  }
}

function leftOut(value: unknown): LeftOut {
  if (typeof value === 'string') return { left_out: 'string', length: value.length };
  if (Array.isArray(value)) return { left_out: 'array', length: value.length };
  if (typeof value === 'object' && value !== null) return { left_out: 'object', length: Object.keys(value).length };
  return { left_out: typeof value };
}

const NAMED_SECRET = /\b(?:password|passwd|secret|signature|token|(?:api[ _-]?)?key)\s*[:=]\s*\S+/gi;
const SHORT_KEY = /\b(?:sk|pk|xi|key|token|agent|conv)[-_](?=[\w-]*\d)[\w-]{6,}/gi;
const LONG_WORD = /[\w+/=-]{16,}(?:\.[\w+/=-]{16,})*/g;

/** A long run of letters and digits that nobody would say. */
function isKey(word: string): boolean {
  return /\d/.test(word) || (word.length >= 32 && /[a-z]/.test(word) && /[A-Z]/.test(word));
}

/** An address with parameters, with a password or with an anchor. A signature can stand in each of them. */
function isPrivateAddress(word: string): boolean {
  const scheme = word.indexOf('://');
  const query = word.indexOf('?');
  return (scheme >= 0 && /[?#@]/.test(word.slice(scheme))) || (query >= 0 && word.includes('=', query));
}

/** Start and end of everything in the text that looks like an id, a private address or a key; in order, without overlap. */
function findSecrets(text: string, ids: readonly string[]): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  const collect = (pattern: RegExp, isSecret: (match: string) => boolean = () => true): void => {
    for (const match of text.matchAll(pattern)) if (isSecret(match[0])) found.push([match.index, match.index + match[0].length]);
  };
  for (const id of ids) for (let at = text.indexOf(id); at >= 0; at = text.indexOf(id, at + 1)) found.push([at, at + id.length]);
  collect(NAMED_SECRET);
  collect(SHORT_KEY);
  collect(LONG_WORD, isKey);
  collect(/\S+/g, isPrivateAddress);
  found.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of found) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
