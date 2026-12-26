/**
 * Reads a written number aloud, so that the mouth has something to say for "$1,250" or "5:30": the voice service sends
 * the written text, and a digit has no letters. This is not a general text normaliser. A wrong word costs a slightly
 * wrong mouth shape, nothing else.
 */
import type { G2pLanguage } from './language';

/** Characters a written number can start with. */
export const NUMBER_START = /[\d$\u00A3\u20AC]/;
/** So many characters are enough for the longest number that is read as one. */
export const NUMBER_LOOKAHEAD = 24;

/** Currency sign, whole part (with or without commas), decimals or minutes, percent sign or the ending of an ordinal. */
const WRITTEN = /^([$\u00A3\u20AC])?(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.(\d+)|:([0-5]\d)(?!\d))?(%|(?:st|nd|rd|th)(?![A-Za-z]))?/;

const list = (words: string): readonly string[] => words.split(' ');
const TO_19 = list(
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
);
const TENS = ['', '', ...list('twenty thirty forty fifty sixty seventy eighty ninety')];
const LARGE = [
  [1e9, 'billion'],
  [1e6, 'million'],
  [1e3, 'thousand'],
  [100, 'hundred'],
] as const;
/** Every other ordinal is the cardinal with "th". */
const ORDINALS: Readonly<Record<string, string>> = { one: 'first', two: 'second', three: 'third' };
/** The words for exactly one and for every other amount. */
const CURRENCY: Readonly<Record<string, readonly [string, string]>> = {
  $: ['dollar', 'dollars'],
  '\u00A3': ['pound', 'pounds'],
  '\u20AC': ['euro', 'euros'],
};
const POLISH_DIGITS = list('zero jeden dwa trzy cztery pi\u0119\u0107 sze\u015B\u0107 siedem osiem dziewi\u0119\u0107');

const digitByDigit = (digits: string, names: readonly string[]): string[] => Array.from(digits, (digit) => names[Number(digit)] ?? '');

function below100(n: number): string[] {
  if (n < 20) return [TO_19[n] ?? ''];
  const ten = TENS[Math.floor(n / 10)] ?? '';
  return n % 10 === 0 ? [ten] : [ten, TO_19[n % 10] ?? ''];
}

function cardinal(n: number): string[] {
  for (const [size, name] of LARGE) {
    if (n >= size) return [...cardinal(Math.floor(n / size)), name, ...(n % size === 0 ? [] : cardinal(n % size))];
  }
  return below100(n);
}

/** The second half of a year or of a time: 05 is "oh five". */
const secondHalf = (n: number): string[] => (n < 10 ? ['oh', ...below100(n)] : below100(n));

function year(n: number): string[] {
  if (n >= 2000 && n < 2010) return cardinal(n);
  const rest = n % 100;
  return [...below100(Math.floor(n / 100)), ...(rest === 0 ? ['hundred'] : secondHalf(rest))];
}

/** The number at the start of `text`: how many characters it takes and how it is spoken. Null when there is none. */
export function readNumber(text: string, language: G2pLanguage): { length: number; words: string[] } | null {
  const match = WRITTEN.exec(text);
  if (!match) return null;
  const [{ length }, sign, whole = '', decimals = '', minutes = '', ending] = match;
  const digits = whole.replaceAll(',', '');
  if (language === 'pl') return { length, words: digitByDigit(digits + decimals + minutes, POLISH_DIGITS) };

  const n = Number(digits);
  const isCode = (digits.length > 1 && digits.startsWith('0')) || digits.length > 12 || (digits.length > 6 && whole === digits);
  const isYear = whole.length === 4 && n >= 1100 && n < 2100 && !sign && !decimals && !ending;
  const words = isCode ? digitByDigit(digits, TO_19) : isYear ? year(n) : cardinal(n);
  if (minutes && minutes !== '00') words.push(...secondHalf(Number(minutes)));

  const unit = sign ? CURRENCY[sign] : undefined;
  const hasCents = unit !== undefined && decimals.length === 2;
  if (decimals && !hasCents) words.push('point', ...digitByDigit(decimals, TO_19));
  if (unit) words.push(n === 1 && (hasCents || !decimals) ? unit[0] : unit[1]);
  if (hasCents && decimals !== '00') words.push(...below100(Number(decimals)));

  if (ending === '%') words.push('percent');
  else if (ending) {
    const last = words.pop() ?? '';
    words.push(ORDINALS[last] ?? `${last}th`);
  }
  return { length, words };
}
