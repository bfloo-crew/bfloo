// `paint` and `paintLine`: text in its look as a stream of so many colours shows it, purple the
// 256 colours' shade where there are 256 and magenta where there are 16, and a line's text made
// safe before it is painted

import { describe, expect, test } from 'bun:test';

import { paint, paintLine } from './paint.ts';
import { printableLine } from './printable.ts';

describe('paint', () => {
  test.each([
    { look: 'bold', painted: '\x1b[1mx\x1b[22m' },
    { look: 'cyan', painted: '\x1b[36mx\x1b[39m' },
    { look: 'purple', painted: '\x1b[35mx\x1b[39m' },
    { look: 'green', painted: '\x1b[32mx\x1b[39m' },
    { look: 'yellow', painted: '\x1b[33mx\x1b[39m' },
    { look: 'red', painted: '\x1b[31mx\x1b[39m' },
    { look: 'gray', painted: '\x1b[90mx\x1b[39m' }
  ] as const)('paints $look in 16 colours', ({ look, painted }) => {
    expect(paint('x', look, 16)).toBe(painted);
  });

  test('paints purple as shade 135 of the 256 colours where there are 256', () => {
    expect(paint('x', 'purple', 256)).toBe('\x1b[38;5;135mx\x1b[39m');
  });

  test('paints a look without a shade as in 16 colours where there are 256', () => {
    expect(paint('x', 'cyan', 256)).toBe('\x1b[36mx\x1b[39m');
  });

  test('leaves text plain where there are no colours', () => {
    expect(paint('x', 'purple', 0)).toBe('x');
  });

  test.each([16, 256] as const)('writes no codes around no text, in %d colours', (colours) => {
    expect(paint('', 'purple', colours)).toBe('');
  });
});

describe('paintLine', () => {
  test('paints each span in its look, plain text as it is', () => {
    expect(paintLine(['Set ', { text: 'DATABASE_URL', look: 'purple' }, ' in .env'], 256)).toBe(
      'Set \x1b[38;5;135mDATABASE_URL\x1b[39m in .env'
    );
  });

  test('shows a control as its code, in a plain span and in a painted one', () => {
    expect(paintLine(['a\rb ', { text: 'c\x1bd', look: 'cyan' }], 16)).toBe(
      'a\\u000db \x1b[36mc\\u001bd\x1b[39m'
    );
  });

  test('makes each span safe as it is told, a tab as a space for a counted line', () => {
    expect(paintLine(['a\tb'], 0, printableLine)).toBe('a b');
  });

  test('writes nothing for a blank line', () => {
    expect(paintLine([], 256)).toBe('');
  });
});
