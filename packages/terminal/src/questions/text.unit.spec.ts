// `textQuestion`: a line read as text, trimmed, Enter alone taking the default, a character that
// isn't shown refused, and the caller's check refusing what won't do

import { describe, expect, test } from 'bun:test';

import { textQuestion } from './text.ts';

// A zero-width space, by its code point, so it doesn't sit unseen in this file's text
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

// A name's rule, as a caller checks it: lowercase letters only
const lowercase = (answer: string) => (/^[a-z]+$/.test(answer) ? undefined : 'Lowercase only.');

describe('textQuestion', () => {
  test('shows its default as the hint, and none without one', () => {
    expect([
      textQuestion({ text: 'Database name', default: 'main' }),
      textQuestion({ text: 'Database name' })
    ]).toEqual([
      { text: 'Database name', hint: 'main', read: expect.any(Function) },
      { text: 'Database name', read: expect.any(Function) }
    ]);
  });

  test('shows its default in the look given, for the hint to keep', () => {
    expect(
      textQuestion({ text: 'Which variable?', default: 'HOME', defaultLook: 'purple' }).hint
    ).toEqual({
      text: 'HOME',
      look: 'purple'
    });
  });

  test('gives the question the lines above it, for the prompter to show first', () => {
    const above = [['Set ', { text: 'DATABASE_URL', look: 'purple' as const }, ' first.']];

    expect(textQuestion({ text: 'Which variable?', above }).above).toEqual(above);
  });

  test.each([
    { line: 'shop', answer: 'shop' },
    { line: '  shop \t', answer: 'shop' },
    { line: '', answer: 'main' },
    { line: '   ', answer: 'main' }
  ])("reads '$line' as '$answer'", ({ line, answer }) => {
    expect(textQuestion({ text: 'Database name', default: 'main' }).read(line)).toEqual({
      answer
    });
  });

  test.each([
    { holding: "an arrow key's code", line: '\u001b[A' },
    { holding: "an arrow key's code among letters", line: 'sh\u001b[Dop' },
    { holding: 'a tab between words', line: 'my\tshop' },
    { holding: 'a zero-width space', line: ZERO_WIDTH_SPACE }
  ])('asks again for a line holding $holding', ({ line }) => {
    expect(textQuestion({ text: 'Database name', default: 'main' }).read(line)).toEqual({
      problem:
        "The answer holds a character that isn't shown, such as an arrow key's: type it again."
    });
  });

  test('asks again when a line is left empty and there is no default', () => {
    expect(textQuestion({ text: 'Database name' }).read('')).toEqual({
      problem: 'An answer is needed.'
    });
  });

  test.each([
    { line: 'Shop', read: { problem: 'Lowercase only.' } },
    { line: 'shop', read: { answer: 'shop' } },
    { line: '', read: { problem: 'Lowercase only.' } }
  ])("checks '$line' with the caller's check, the default included", ({ line, read }) => {
    expect(textQuestion({ text: 'Name', default: 'Main', check: lowercase }).read(line)).toEqual(
      read
    );
  });
});
