// What takes the terminal's control codes out of a tool's output: colours, cursor moves, window
// titles and the other control characters, and nothing else

import { describe, expect, test } from 'bun:test';

import { withoutControlCodes } from './plain-text.ts';

describe('withoutControlCodes', () => {
  test('takes colour codes out, leaving the words', () => {
    expect(withoutControlCodes('\x1b[32m 5 pass\x1b[0m')).toBe(' 5 pass');
  });

  test('takes cursor moves and clears out', () => {
    expect(withoutControlCodes('a\x1b[2K\x1b[1Ab\x1b[?25lc')).toBe('abc');
  });

  test('takes a window title out, whichever way it ends', () => {
    expect(withoutControlCodes('a\x1b]0;title\x07b\x1b]2;other\x1b\\c')).toBe('abc');
  });

  test('takes a test name’s colour and title out together', () => {
    expect(withoutControlCodes('(fail) \x1b]0;x\x07\x1b[31mname\x1b[0m')).toBe('(fail) name');
  });

  test('takes a charset switch out whole, keeping the text after it', () => {
    expect(withoutControlCodes('a\x1b(Bx')).toBe('ax');
  });

  test('takes the other control characters out but keeps newlines and tabs', () => {
    expect(withoutControlCodes('a\x00b\x07c\x7fd\te\nf')).toBe('abcd\te\nf');
  });
});
