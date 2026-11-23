// `wrappedMarkdown`: where a line of Markdown source may be broken, and where it may not

import { describe, expect, test } from 'bun:test';

import { wrappedMarkdown } from './markdown-wrap.ts';

// Wrapped lines joined again as the one line they were: the two spaces each continuation starts
// with taken off, a space between
function joined(lines: string[]): string {
  const [first = '', ...rest] = lines;
  return [first, ...rest.map((line) => line.slice(2))].join(' ');
}

describe('wrappedMarkdown', () => {
  test('leaves a line that fits as it is', () => {
    expect(wrappedMarkdown('- a short bullet', 40, '  ')).toEqual(['- a short bullet']);
  });

  test('breaks at the last space that keeps a line within the width, with the continuation', () => {
    expect(wrappedMarkdown('- one two three four five six', 14, '  ')).toEqual([
      '- one two',
      '  three four',
      '  five six'
    ]);
  });

  test('counts the continuation in the width of the next lines', () => {
    const lines = wrappedMarkdown('- aaaa bbbb cccc dddd eeee ffff gggg', 16, '    ');

    expect(lines.every((line) => line.length <= 16)).toBe(true);
    expect(lines.slice(1).every((line) => line.startsWith('    '))).toBe(true);
  });

  test('keeps every word: the lines joined are the line', () => {
    const text = '- the migration fails if a row does not fit, and the table is locked';
    const lines = wrappedMarkdown(text, 20, '  ');

    expect(joined(lines)).toBe(text);
  });

  test('never breaks inside a code span, whatever its width', () => {
    const lines = wrappedMarkdown(
      '- is `a very long name with spaces` here and then more',
      12,
      '  '
    );

    expect(lines).toEqual([
      '- is',
      '  `a very long name with spaces`',
      '  here and',
      '  then more'
    ]);
  });

  test('never breaks inside a span with a longer fence, and ends it at the same fence', () => {
    const lines = wrappedMarkdown('- x ``a ` b c`` y z', 8, '  ');

    expect(lines).toEqual(['- x', '  ``a ` b c``', '  y z']);
  });

  test('breaks again after a span ends', () => {
    expect(wrappedMarkdown('- `a b` c d e f g', 9, '  ')).toEqual(['- `a b` c', '  d e f g']);
  });

  test('leaves the rest of the line whole after a backtick that is never closed', () => {
    expect(wrappedMarkdown('- a ` b c d e f', 6, '  ')).toEqual(['- a', '  ` b c d e f']);
  });

  test('wraps text with an escaped backtick as other text, the backtick opening no span', () => {
    // As `markdownText` writes a reason with a backtick in it
    expect(wrappedMarkdown('- a \\` b c d e f', 6, '  ')).toEqual([
      '- a \\`',
      '  b c',
      '  d e',
      '  f'
    ]);
  });

  test('still keeps a code span whole after an escaped backtick', () => {
    expect(wrappedMarkdown('- x \\` y `a b c d` z', 8, '  ')).toEqual([
      '- x \\` y',
      '  `a b c d`',
      '  z'
    ]);
  });

  test('takes a backtick after an escaped backslash as a span edge', () => {
    // `\\` is a backslash, so the backtick after it opens a span that is never closed
    expect(wrappedMarkdown('- a \\\\` b c d e f', 6, '  ')).toEqual(['- a', '  \\\\` b c d e f']);
  });

  test('takes a backslash inside a code span as plain text, ending the span at its backtick', () => {
    expect(wrappedMarkdown('- `a\\` b c d e f', 8, '  ')).toEqual(['- `a\\` b', '  c d e', '  f']);
  });

  test('never breaks right after the marker of a list item', () => {
    expect(wrappedMarkdown('- bbbbbbbbbbbb c', 5, '  ')).toEqual(['- bbbbbbbbbbbb', '  c']);
    expect(wrappedMarkdown('12. bbbbbbbbbbbb c', 5, '  ')).toEqual(['12. bbbbbbbbbbbb', '  c']);
  });

  test('never breaks beside another space', () => {
    expect(wrappedMarkdown('- a  b  c', 5, '  ')).toEqual(['- a  b  c']);
  });

  test.each([
    ['a dash', '-'],
    ['a plus', '+'],
    ['a number and a stop', '1.'],
    ['a number and a bracket', '2)'],
    ['a heading mark', '#'],
    ['a quote', '>'],
    ['a table pipe', '|'],
    ['a tag', '<b>'],
    ['a code fence', '```x```']
  ])('does not start a continuation line with %s', (_name, word) => {
    // The width is where the natural break would be, just before the risky word
    const text = `- aaaa bbbb ${word} cccc`;
    const lines = wrappedMarkdown(text, 12, '  ');

    expect(lines.length).toBeGreaterThan(1);
    expect(lines.slice(1).some((line) => line.slice(2).startsWith(word))).toBe(false);
    expect(joined(lines)).toBe(text);
  });

  test('leaves a word longer than the width whole', () => {
    expect(wrappedMarkdown('- a bbbbbbbbbbbbbbbbbbbbbbbb c', 8, '  ')).toEqual([
      '- a',
      '  bbbbbbbbbbbbbbbbbbbbbbbb',
      '  c'
    ]);
  });

  test('breaks nothing for a line with no space to break at', () => {
    expect(wrappedMarkdown('([code](https://example.com/a/very/long/link))', 10, '  ')).toEqual([
      '([code](https://example.com/a/very/long/link))'
    ]);
  });

  test('continues with an empty continuation for a paragraph', () => {
    expect(wrappedMarkdown('one two three', 8, '')).toEqual(['one two', 'three']);
  });
});
