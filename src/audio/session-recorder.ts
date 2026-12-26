/**
 * SessionRecorder: writes down one call, so that it can be played again in a test. The format is in docs/2.
 *
 * What gets into the file is decided by a list of known fields. Everything else is replaced by its type and length
 * before it is stored, so a field that the service adds tomorrow cannot leak. The letters of the voice wait in memory as
 * they came: only when the recording has stopped can a key be seen that lies over the border of two chunks. There is no
 * file before that. The file stays in the memory of the page until the owner saves it.
 */
import { formatName, kindOfReason, type WireTap } from './raw-wss-client';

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
  readonly header: string;
  readonly lines: SessionLine[];
  readonly cleaner: Cleaner;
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
    const header: SessionHeader = {
      format: 'avatar-session',
      version: 1,
      startedAt: new Date().toISOString().slice(0, 7),
      client: 'avatar-webgl',
      agentSound: leaveOutSound ? 'left-out' : 'kept',
    };
    const first = `${JSON.stringify(header)}\n`;
    const recording: Recording = {
      header: first,
      lines: [],
      cleaner,
      bytes: first.length,
      add: (event) => {
        if (this.recording !== recording) return; // it has stopped, and the call goes on
        const line: SessionLine = { t: Math.round(performance.now() - beganAt), n: connection, ...event };
        const bytes = encoder.encode(JSON.stringify(line)).length + 1; // the last cleaning makes no line longer
        if (event.dir !== 'recorder' && recording.bytes + bytes > MAX_BYTES - LAST_LINE_BYTES) {
          this.stop('size');
          return;
        }
        recording.lines.push(line);
        recording.bytes += bytes;
      },
      timer: setTimeout(() => this.stop('time'), MAX_MS),
    };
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
      received: (data) => {
        if (this.recording === recording) add({ dir: 'in', msg: cleaner.message(data) });
      },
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
    const { header, lines, cleaner, timer } = this.recording;
    clearTimeout(timer);
    cleaner.finish();
    this.lines = [header, ...lines.map((line) => `${JSON.stringify(line)}\n`)];
    lines.length = 0; // the call can go on and still holds the recording
    this.recording = null;
    this.set({ phase: 'off', hasFile: true, limit });
  }

  private set(patch: Partial<RecorderState>): void {
    const { limit, ...rest } = { ...this.state, ...patch };
    this.state = limit ? { ...rest, limit } : rest;
    for (const listener of [...this.listeners]) listener(this.state);
  }
}

/** What may be kept of a value. An object lists its known fields. */
type Rule = 'name' | 'text' | 'number' | 'flag' | 'id' | 'format' | 'sound' | 'letters' | 'times' | { readonly [field: string]: Rule };

const LETTERS = {
  chars: 'letters',
  characters: 'letters',
  char_start_times_ms: 'times',
  char_durations_ms: 'times',
  chars_durations_ms: 'times',
  character_start_times_seconds: 'times',
  character_end_times_seconds: 'times',
} as const satisfies Rule;

/** The known fields of all messages (docs/2). */
const MESSAGE: Rule = {
  type: 'name',
  conversation_initiation_metadata_event: { conversation_id: 'id', agent_output_audio_format: 'format', user_input_audio_format: 'text' },
  audio_event: {
    audio_base_64: 'sound',
    event_id: 'number',
    is_final: 'flag',
    ...LETTERS,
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
  /** The kept arrays of letters, in the order in which they came, with the field that held them. */
  private readonly letters: Array<{ path: string; chunk: string[] }> = [];
  /** Where the kept texts stand. An id that comes later may be in them. */
  private readonly texts: Array<[holder: Record<string, unknown>, name: string]> = [];

  constructor(
    private readonly leaveOutSound: boolean,
    agentId: string
  ) {
    this.learn(agentId);
  }

  public message(data: unknown): unknown {
    if (typeof data !== 'string') return leftOut(data);
    try {
      return this.clean(JSON.parse(data), MESSAGE, '');
    } catch {
      return leftOut(data);
    }
  }

  /**
   * Cleans what one message alone does not show, in place: letters over the borders of chunks, and ids that came later
   * than the text. All chunks count as one text, because nobody can say for sure where an answer ends. The letters of all
   * fields are also read as one text, because an id can begin in one field and go on in another.
   */
  public finish(): void {
    const all = this.letters.map(({ chunk }) => chunk);
    const paths = new Set(this.letters.map(({ path }) => path));
    const ofEachField = [...paths].map((path) => this.letters.filter((entry) => entry.path === path).map(({ chunk }) => chunk));
    // First everything is found, then it is masked: a mask would hide the rest of a secret from the next reading.
    const found = [all, ...ofEachField].flatMap((chunks) => this.secretLetters(chunks));
    for (const [chunk, i] of found) chunk[i] = '*'.repeat(chunk[i]?.length ?? 0); // their number stays: each has its time
    for (const [holder, name] of this.texts) {
      for (const id of this.ids) holder[name] = String(holder[name]).replace(patternOf(id), REDACTED);
    }
  }

  /** The places of the letters that belong to a secret when these chunks are read as one text. */
  private secretLetters(chunks: string[][]): Array<[chunk: string[], index: number]> {
    const secrets = findSecrets(chunks.flat().join(''), this.ids);
    const places: Array<[string[], number]> = [];
    let at = 0;
    let next = 0;
    for (const chunk of chunks) {
      chunk.forEach((letter, i) => {
        const from = at;
        at += letter.length;
        while ((secrets[next]?.[1] ?? Infinity) <= from) next++;
        if (at > (secrets[next]?.[0] ?? Infinity)) places.push([chunk, i]);
      });
    }
    return places;
  }

  /** `path`: the names of the fields that lead to the value. */
  private clean(value: unknown, rule: Rule | undefined, path: string): unknown {
    if (value === null) return null;
    if (typeof rule === 'object') {
      if (typeof value !== 'object' || Array.isArray(value)) return leftOut(value);
      const fields = Object.entries(value).map(([name, field]): [string, unknown] => [
        this.name(name),
        this.clean(field, Object.hasOwn(rule, name) ? rule[name] : undefined, `${path}.${name}`),
      ]);
      const kept: Record<string, unknown> = Object.fromEntries(fields);
      for (const name of Object.keys(kept)) if (rule[name] === 'text' && typeof kept[name] === 'string') this.texts.push([kept, name]);
      return kept;
    }
    switch (rule) {
      case 'number':
        return typeof value === 'number' ? value : leftOut(value);
      case 'flag':
        return typeof value === 'boolean' ? value : leftOut(value);
      case 'times':
        return Array.isArray(value) && value.every((time) => typeof time === 'number') ? value : leftOut(value);
      case 'letters':
        return Array.isArray(value) && value.every((letter) => typeof letter === 'string') ? this.hold(value, path) : leftOut(value);
    }
    if (typeof value !== 'string') return leftOut(value);
    switch (rule) {
      case 'name':
        return this.name(value);
      case 'text':
        return this.text(value);
      case 'format':
        return (this.format = formatName(value));
      case 'id':
        this.learn(value);
        return REDACTED;
      case 'sound':
        return this.sound(value);
      default:
        return leftOut(value);
    }
  }

  private learn(id: string): void {
    if (id !== '' && !this.ids.includes(id)) this.ids.push(id);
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

  /** Letters are cleaned in `finish()`. */
  private hold(letters: string[], path: string): string[] {
    this.letters.push({ path, chunk: letters });
    return letters;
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

/** A value in quotes, also when the whole text is JSON inside of JSON. A quote that is never closed ends after 200 letters. */
const QUOTED = ['"', "'", '`'].map((q) => `${q}(?:\\\\[^]|[^${q}\\\\]){0,200}(?:${q}|\\S*)|\\\\+${q}[^]{0,200}?(?:\\\\+${q}|$)`).join('|');
/**
 * `password: x`, `{"apiKey":"x"}`, `<token>x`, `Authorization: Bearer x`. A value in quotes ends at its quote, any other at
 * the next space. The value stands in a group that takes no letters away, so a name inside of it is found too.
 */
const NAMED_SECRET = new RegExp(
  '(?<![a-z0-9])(?:(?:api|access|refresh|auth|session|client|private|secret|signing|webhook|user|admin|db)[ _-]?)*' +
    '(?:passwords?|passwd|passcode|passphrase|pwd|secret|signature|credentials?|authorization|token|key)' +
    '["\'`*_\\])\\\\]*(?:\\s*[:=]+>?|>)[\\s*_]*(?:(?:bearer|basic)\\s+)?' +
    `(?=(${QUOTED}|\\S*))`,
  'gi'
);
/** "The password is x", when x is no usual word. */
const SPOKEN_SECRET = /\b(?:password|passcode|passphrase)\s+is\s+(?:["'`][^"'`]+["'`]?|(?=\S*\d)(?=\S*[a-z])\S+)/gi;
const SHORT_KEY = /(?<![a-z0-9])(?:sk|pk|xi|key|token|agent|conv)[-_](?=[\w-]*\d)[\w-]{6,}/gi;
/** How the keys of known services begin. No usual word does, so they need no digit. */
const KNOWN_KEY =
  /(?<![a-z0-9])(?:(?:(?:sk|pk|rk|xi|glpat|xox[abprs])[-_]|(?:gh[oprsu]|github_pat|whsec|npm|hf)_)[\w-]{8,}|(?:agent|conv|key|token)_[a-z0-9]{16,}|eyJ[\w-]{8,}(?:\.[\w-]*)*)/gi;
const PRIVATE_KEY = /-----BEGIN [^]*?(?:-----END[^-]*-----|$)/g;
const LONG_WORD = /[\w+/=-]{16,}(?:\.[\w+/=-]{16,})*/g;

/** A long run of letters and digits that nobody would say. */
function isKey(word: string): boolean {
  return /\d/.test(word) || /[a-z]{32}/i.test(word) || (word.length >= 32 && /[a-z]/.test(word) && /[A-Z]/.test(word));
}

/** The id, also when somebody writes it in other letters. A short one could be a part of a usual word, so it must stand alone. */
function patternOf(id: string): RegExp {
  const pattern = id.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  return new RegExp(id.length < 8 ? `(?<![\\p{L}\\p{N}_])${pattern}(?![\\p{L}\\p{N}_])` : pattern, 'giu');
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
    for (const match of text.matchAll(pattern)) {
      const [whole, value = ''] = match;
      if (isSecret(whole)) found.push([match.index, match.index + whole.length + value.length]);
    }
  };
  for (const id of ids) collect(patternOf(id));
  for (const pattern of [NAMED_SECRET, SPOKEN_SECRET, SHORT_KEY, KNOWN_KEY, PRIVATE_KEY]) collect(pattern);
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
