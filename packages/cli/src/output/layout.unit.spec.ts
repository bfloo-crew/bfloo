// `hung`, `columnLine` and `verbatim`: a line's continuation lines under its text, a row's label
// padded into its column, and a line never wrapped; each as `render` lays it out on a terminal

import { describe, expect, test } from 'bun:test';

import { HANG, VERBATIM } from '@bfloo/terminal';

import { asVariable } from '../lib/utils/words.ts';
import { columnLine, hung, verbatim } from './layout.ts';
import { render } from './terminal.ts';

// A mark, styled as one
const WARN = { text: '⚠', style: 'warn' } as const;

describe('hung', () => {
  test('puts the hang between what starts the line and its text', () => {
    expect(hung([WARN, ' '], ['one two'])).toEqual([WARN, ' ', HANG, 'one two']);
  });

  test('carries the text on under its start', () => {
    expect(render([hung([WARN, ' '], ['one two three'])], 0, 9)).toBe('⚠ one two\n  three\n');
  });
});

describe('columnLine', () => {
  test('pads the label to the width, then hangs the value', () => {
    expect(columnLine(['  ', asVariable('HOME')], 10, ['.env'])).toEqual([
      '  ',
      asVariable('HOME'),
      '    ',
      HANG,
      '.env'
    ]);
  });

  test('pads by the columns a terminal draws, a wide character two', () => {
    expect(columnLine(['表'], 4, ['x'])).toEqual(['表', '  ', HANG, 'x']);
  });

  test('pads a label as wide as the width, or wider, with nothing', () => {
    expect(columnLine(['abcdef'], 4, ['x'])).toEqual(['abcdef', '', HANG, 'x']);
  });
});

describe('verbatim', () => {
  test('marks the line, which then stays whole on a narrow terminal', () => {
    const line = verbatim(['    password: { env: DB_PASSWORD }']);

    expect(line).toEqual(['    password: { env: DB_PASSWORD }', VERBATIM]);
    expect(render([line], 0, 10)).toBe('    password: { env: DB_PASSWORD }\n');
  });
});
