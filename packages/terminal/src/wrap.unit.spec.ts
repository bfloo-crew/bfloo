// `wrapLine`: a line broken at spaces to a width, its continuation lines at its hang, a word
// never cut, the spaces after its last word kept, and a verbatim line or one with no limit whole

import { describe, expect, test } from 'bun:test';

import { HANG, VERBATIM } from './constants.ts';
import { wrapLine } from './wrap.ts';

// A mark in its look, as a report's line starts with one
const FAIL = { text: '✗', look: 'red' } as const;

describe('wrapLine', () => {
  test('leaves a line that fits as it is, its marks taken out', () => {
    expect(wrapLine([FAIL, ' ', HANG, 'It failed.'], 20)).toEqual([[FAIL, ' It failed.']]);
  });

  test('breaks at spaces, which it drops, each line as full as fits', () => {
    expect(wrapLine(['one two three four five'], 9)).toEqual([
      ['one two'],
      ['three'],
      ['four five']
    ]);
  });

  test('starts continuation lines under the text after the leading spaces', () => {
    expect(wrapLine(['    A list is never closed.'], 16)).toEqual([
      ['    A list is'],
      ['    never'],
      ['    closed.']
    ]);
  });

  test('starts continuation lines at the hang, what comes before it kept on the first line', () => {
    expect(wrapLine(['  main  ', FAIL, ' ', HANG, 'The server refused the password.'], 26)).toEqual(
      [['  main  ', FAIL, ' The server'], ['          refused the'], ['          password.']]
    );
  });

  test('never cuts a word, whatever looks its pieces are in', () => {
    expect(
      wrapLine(["Unknown key '", { text: 'colour', look: 'bold' }, "': did you mean"], 16)
    ).toEqual([['Unknown key'], ["'", { text: 'colour', look: 'bold' }, "': did"], ['you mean']]);
  });

  test('puts a word wider than the room on a line of its own, past the edge', () => {
    expect(wrapLine(['see /a/very/long/path/to/a/file here'], 10)).toEqual([
      ['see'],
      ['/a/very/long/path/to/a/file'],
      ['here']
    ]);
  });

  test('keeps a span one span where no break falls inside it', () => {
    expect(wrapLine(['run ', { text: 'bfloo check', look: 'bold' }, ' then'], 16)).toEqual([
      ['run ', { text: 'bfloo check', look: 'bold' }],
      ['then']
    ]);
  });

  test('keeps the look of a span a break falls inside, on each line', () => {
    expect(wrapLine(['go ', { text: 'bfloo check', look: 'bold' }], 9)).toEqual([
      ['go ', { text: 'bfloo', look: 'bold' }],
      [{ text: 'check', look: 'bold' }]
    ]);
  });

  test('measures text in columns, a wide character two', () => {
    expect(wrapLine(['表 表 表'], 4)).toEqual([['表'], ['表'], ['表']]);
  });

  test('keeps the spaces after the last word, as a question is answered after one', () => {
    expect(wrapLine(['? ', HANG, 'Database name? '], 40)).toEqual([['? Database name? ']]);
  });

  test('moves the last word on where the spaces after it would pass the edge', () => {
    expect(wrapLine(['? ', HANG, 'ab cd '], 7)).toEqual([['? ab'], ['  cd ']]);
  });

  test('keeps what comes before the hang in its looks, on the first line alone', () => {
    expect(wrapLine([FAIL, ' ', HANG, 'aa bb'], 4)).toEqual([[FAIL, ' aa'], ['  bb']]);
  });

  test('gives way to no hang where the hang leaves no room, so no line starts past the edge', () => {
    expect(wrapLine(['xxxxxxxxxx ', HANG, 'aa bb cc'], 5)).toEqual([['xxxxxxxxxx aa'], ['bb cc']]);
  });

  test('leaves a verbatim line whole, wherever its mark is', () => {
    expect(wrapLine(['    password: { env: DB_PASSWORD }', VERBATIM], 10)).toEqual([
      ['    password: { env: DB_PASSWORD }']
    ]);
  });

  test('leaves every line whole where the width has no limit', () => {
    expect(wrapLine(['one two three four five'], Infinity)).toEqual([['one two three four five']]);
  });

  test('gives a blank line as one blank line', () => {
    expect(wrapLine([], 10)).toEqual([[]]);
  });
});
