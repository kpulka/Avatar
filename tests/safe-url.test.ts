import { describe, expect, it } from 'vitest';
import { errorKind, safeUrl } from '../src/app/safe-url';

describe('safeUrl', () => {
  it('leaves user, password, query and fragment away, also with an apostrophe or a space in them', () => {
    expect(safeUrl("https://a:p'ass word@host.example/base/?token=t0ken#frag")).toBe('https://host.example/base');
  });

  it('gives nothing for what is not an http(s) address', () => {
    expect(safeUrl('not an address')).toBe('');
  });
});

describe('errorKind', () => {
  it.each([
    [new TypeError("Failed to parse URL from https://a:p'ass@host/predict"), 'TypeError'],
    [new Error('A2F: HTTP 503 Service Unavailable'), 'HTTP 503'],
    [new Error('HTTP 404'), 'HTTP 404'],
    [new Error('see https://host/?t=HTTP 123'), 'Error'],
    [new DOMException('secret', 'AbortError'), 'AbortError'],
    ['https://a:secret@host', 'unknown error'],
    [undefined, 'unknown error'],
  ])('%s: only the kind, never the text', (error, kind) => expect(errorKind(error)).toBe(kind));
});
