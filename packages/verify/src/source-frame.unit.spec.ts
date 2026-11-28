// The lines of source around a failure, cut from a text: numbered, the caret under the column, a
// tab one space, a long line cut, and nothing for a line the text does not have

import { describe, expect, test } from 'bun:test';

import { frameLines } from './source-frame.ts';

describe('frameLines', () => {
  test('numbers the five lines before the line and the line, to the last number’s width', () => {
    const text = Array.from({ length: 12 }, (_, index) => `l${index + 1}`).join('\n');

    expect(frameLines(text, 10, null)).toEqual([
      ' 5 | l5',
      ' 6 | l6',
      ' 7 | l7',
      ' 8 | l8',
      ' 9 | l9',
      '10 | l10'
    ]);
  });

  test('puts the caret under the column, counting a tab as one character', () => {
    expect(frameLines('a\n\tfoo(bar)\n', 2, 6)).toEqual(['1 | a', '2 |  foo(bar)', '         ^']);
  });

  test('leaves out the caret for a column that is none or past the lines shown whole', () => {
    expect(frameLines('a\nb\n', 2, 0)).toEqual(['1 | a', '2 | b']);
    expect(frameLines('a\nb\n', 2, 1000)).toEqual(['1 | a', '2 | b']);
    expect(frameLines('a\nb\n', 2, 1.5)).toEqual(['1 | a', '2 | b']);
  });

  test('cuts a very long line', () => {
    const [line] = frameLines(`${'x'.repeat(1000)}\n`, 1, null) ?? [];

    expect(line).toBe(`1 | ${'x'.repeat(240)}…`);
  });

  test('removes control characters of the source', () => {
    const text = `a${String.fromCharCode(27)}[31mb\u0000c\r\n`;

    expect(frameLines(text, 1, null)).toEqual(['1 | abc ']);
  });

  test.each([
    ['a line beyond the end', 9],
    ['line 0', 0],
    ['a fraction', 1.5]
  ])('gives nothing for %s', (_, line) => {
    expect(frameLines('a\n', line, 1)).toBeUndefined();
  });
});
