import { describe, expect, it } from 'vitest';
import { blankAudioTags, normalizeAlignmentPayload } from '../src/audio/alignment-normalize';

/** The text after the change. Checks that every character still has its place and that no entry is empty. */
function spoken(text: string): string {
  const before = text.split('');
  const after = blankAudioTags(before);
  expect(after.map((char) => char.length)).toEqual(before.map(() => 1));
  return after.join('');
}

const letters = (count: number): string => 'a'.repeat(count);

describe('stage directions of the voice service', () => {
  // "_" stands for a blank that was a character of the stage direction.
  it.each([
    ['[laughs] Oh', '________ Oh'],
    ['I said [laughs] hello', 'I said ________ hello'],
    ['a [strong French accent] b', 'a ______________________ b'],
    ["[sighs] well, it's [laughs, then cries]", "_______ well, it's ____________________"],
    ['[dry-voiced]no', '____________no'],
    // The chunk ends or starts inside a stage direction.
    ['Well, [laug', 'Well, _____'],
    ['hs] Oh', '___ Oh'],
    ['Well, [', 'Well, _'],
    ['] Oh', '_ Oh'],
    [`x [${letters(38)}] y`, `x ${'_'.repeat(40)} y`],
  ])('"%s" becomes blanks', (text, expected) => {
    expect(spoken(text)).toBe(expected.replaceAll('_', ' '));
  });

  it.each([
    'Oh, that is nice.',
    'See [1] here',
    'See [12',
    '2] here',
    `x [${letters(39)}] y`, // 41 characters with the brackets: a remark that is read aloud
    `x [${letters(60)}`,
    `${letters(60)}] y`,
    '',
  ])('"%s" stays as it is', (text) => {
    expect(spoken(text)).toBe(text);
  });

  it('reaches the mouth with the times unchanged', () => {
    const chars = '[laughs] Oh'.split('');
    const char_start_times_ms = chars.map((_, i) => i * 40);
    const char_durations_ms = chars.map((_, i) => 40 + i);
    const out = normalizeAlignmentPayload({ alignment: { chars, char_start_times_ms, char_durations_ms } });
    expect(out).toEqual({ chars: '         Oh'.split(''), char_start_times_ms, char_durations_ms, source: 'elevenlabs' });
  });
});
