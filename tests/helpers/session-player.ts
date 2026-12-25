import type { LeftOutSound, SessionHeader, SessionLine } from '../../src/audio/session-recorder';
import { defined } from './defined';

/** Reads a recording. The format is described in docs/2. */
export function readSession(text: string): { header: SessionHeader; lines: SessionLine[] } {
  const [first, ...rest] = text.trimEnd().split('\n');
  const header = JSON.parse(defined(first)) as SessionHeader;
  if (header.format !== 'avatar-session' || header.version !== 1) throw new Error('This is not a recording of version 1.');
  return { header, lines: rest.map((line) => JSON.parse(line) as SessionLine) };
}

/** Silence of the length that the file names, for sound that was left out. In mu-law silence is 0xff. */
function withSound(msg: unknown): unknown {
  const event = (msg as { audio_event?: { audio_base_64?: string | LeftOutSound } }).audio_event;
  const sound = event?.audio_base_64;
  if (typeof sound !== 'object' || sound?.left_out !== 'sound') return msg;
  const silence = Buffer.alloc(sound.bytes, sound.format.startsWith('ulaw') ? 0xff : 0).toString('base64');
  return { ...(msg as object), audio_event: { ...event, audio_base_64: silence } };
}

/**
 * Plays the server of a recorded call: every message comes at its time, on the connection that got it. Use it with the
 * false timers of Vitest: `vi.stubGlobal('WebSocket', playSession(text, () => session.stop()).Socket)`.
 */
export function playSession(text: string, onPageEnds: () => void) {
  const { header, lines } = readSession(text);
  /** Types of what the client has sent, with the number of the connection. */
  const sent: Array<[number, string]> = [];
  let connections = 0;
  let beganAt = 0;
  const wait = (t: number): number => Math.max(0, beganAt + t - performance.now());

  class Socket {
    static readonly OPEN = 1;
    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    private readonly number = ++connections;
    private readonly queue = lines.filter((line) => line.n === this.number);
    constructor() {
      if (this.number === 1) {
        beganAt = performance.now();
        const end = lines.find((line) => line.dir === 'socket' && line.event === 'end' && line.by === 'page');
        if (end) setTimeout(onPageEnds, end.t);
      }
      setTimeout(() => this.play(), wait(this.queue[0]?.t ?? 0)); // never at once: the client has yet to listen
    }
    send(data: string): void {
      sent.push([this.number, (JSON.parse(data) as { type?: string }).type ?? 'user_audio_chunk']);
    }
    close(): void {
      this.readyState = 3;
    }
    private play(): void {
      for (let line = this.queue[0]; line && this.readyState < 3; line = this.queue[0]) {
        if (wait(line.t) > 0) {
          setTimeout(() => this.play(), wait(line.t));
          return;
        }
        this.queue.shift();
        this.deliver(line);
      }
    }
    private deliver(line: SessionLine): void {
      if (line.dir === 'in') this.onmessage?.({ data: JSON.stringify(withSound(line.msg)) });
      if (line.dir !== 'socket') return;
      if (line.event === 'open') {
        this.readyState = Socket.OPEN;
        this.onopen?.();
      } else if (line.event === 'error') this.onerror?.({});
      else if (line.event === 'close') {
        this.readyState = 3;
        this.onclose?.({ code: line.code, reason: '' });
      }
    }
  }
  return { Socket, sent, header, lines };
}
