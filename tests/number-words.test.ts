import { describe, expect, it } from 'vitest';
import { NUMBER_START, readNumber } from '../src/lipsync/g2p/number-words';

/** What is read, and how. */
function read(text: string, language: 'en' | 'pl' = 'en'): string | null {
  const number = readNumber(text, language);
  return number && `${text.slice(0, number.length)} = ${number.words.join(' ')}`;
}

describe('readNumber', () => {
  it.each([
    // whole numbers
    '7 = seven',
    '20 = twenty',
    '100 = one hundred',
    '123 = one hundred twenty three',
    '3000 = three thousand',
    '1,000,000 = one million',
    '2,500,000,000 = two billion five hundred million',
    // years
    '2026 = twenty twenty six',
    '1987 = nineteen eighty seven',
    '1905 = nineteen oh five',
    '1900 = nineteen hundred',
    '2000 = two thousand',
    '2005 = two thousand five',
    '2010 = twenty ten',
    '1250 = twelve fifty',
    // decimals, times, percent
    '3.5 = three point five',
    '3.14% = three point one four percent',
    '5:30 = five thirty',
    '5:05 = five oh five',
    '17:00 = seventeen',
    '15% = fifteen percent',
    // ordinals
    '1st = first',
    '2nd = second',
    '3rd = third',
    '21st = twenty first',
    '12th = twelveth',
    '2026th = two thousand twenty sixth',
    // money
    '$1 = one dollar',
    '$1,250 = one thousand two hundred fifty dollars',
    '$2026 = two thousand twenty six dollars',
    '$4.99 = four dollars ninety nine',
    '$5.00 = five dollars',
    '\u00A31.5 = one point five pounds',
    '\u20AC20 = twenty euros',
    // digit by digit: codes, telephone numbers
    '007 = zero zero seven',
    '5551234567 = five five five one two three four five six seven',
    '1,000,000,000,000 = one zero zero zero zero zero zero zero zero zero zero zero zero',
  ])('%s', (line) => {
    const [text = ''] = line.split(' = ');
    expect(read(text)).toBe(line);
  });

  it.each([
    ['12, 13', '12 = twelve'],
    ['1. Then', '1 = one'],
    ['3D', '3 = three'],
    ['10-15', '10 = ten'],
    ['1,25', '1 = one'],
    ['5:3', '5 = five'],
    ['4things', '4 = four'],
    ['2026 was', '2026 = twenty twenty six'],
  ])('takes only the number from the start of "%s"', (text, expected) => {
    expect(read(text)).toBe(expected);
  });

  it('a sign alone is no number', () => {
    for (const text of ['%', '$', '$ 5', '\u20AC.', 'seven', '']) expect(read(text), text).toBeNull();
  });

  it('Polish: every digit alone', () => {
    expect(read('2026', 'pl')).toBe('2026 = dwa zero dwa sze\u015B\u0107');
    expect(read('$1,250.50', 'pl')).toBe('$1,250.50 = jeden dwa pi\u0119\u0107 zero pi\u0119\u0107 zero');
    expect(read('5:30', 'pl')).toBe('5:30 = pi\u0119\u0107 trzy zero');
  });

  it('every number it reads begins with a character of NUMBER_START', () => {
    for (const text of ['7', '$1', '\u00A31', '\u20AC1']) expect(NUMBER_START.test(text.charAt(0)), text).toBe(true);
    for (const text of ['a', ' ', '%', '.', '-', '']) expect(NUMBER_START.test(text.charAt(0)), text).toBe(false);
  });
});
