// `hung`, `columnLine`, `edged`, `indented` and `verbatim`: a line's continuation lines under its
// text, a row's label padded into its column, text behind an edge, a line moved right, and a line
// never wrapped; each as `render` lays it out on a terminal

import { describe, expect, test } from 'bun:test';

import { continuation, HANG, VERBATIM } from '@bfloo/terminal';
import { asVariable } from '@bfloo/words';

import { columnLine, edged, hung, indented, verbatim } from './layout.ts';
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

describe('columnLine with a link or a control character', () => {
  test('pads by the text of a link, as the terminal draws it', () => {
    const link = { link: 'https://x.io', href: 'https://x.io' };

    expect(columnLine([link], 14, ['x'])).toEqual([link, '  ', HANG, 'x']);
  });

  test('pads by the columns a made-safe label is drawn in, a tab one space', () => {
    expect(columnLine(['a\tb'], 8, ['x'])).toEqual(['a\tb', '     ', HANG, 'x']);
  });
});

describe('indented', () => {
  test('puts the spaces before the line', () => {
    expect(indented(['a', ' b'], 2)).toEqual(['  ', 'a', ' b']);
  });

  test('leaves a blank line blank', () => {
    expect(indented([], 2)).toEqual([]);
  });

  test('puts the spaces before what continuation lines start with too, so a branch keeps its column', () => {
    const line = [continuation('│  '), 'ab ', HANG, 'one two three'];

    expect(indented(line, 2)).toEqual(['  ', continuation('  │  '), 'ab ', HANG, 'one two three']);
    expect(render([indented(line, 2)], 0, 12)).toBe('  ab one two\n  │  three\n');
  });
});

describe('edged', () => {
  test('puts a dim edge before text that stays whole on a narrow terminal', () => {
    expect(edged('a: 1')).toEqual([{ text: '│ ', style: 'dim' }, 'a: 1', VERBATIM]);
    expect(render([edged('password: { env: DB_PASSWORD }')], 0, 10)).toBe(
      '│ password: { env: DB_PASSWORD }\n'
    );
  });

  test('leaves no trailing space after the edge of an empty line', () => {
    expect(render([edged('')], 0)).toBe('│\n');
  });
});

describe('verbatim', () => {
  test('marks the line, which then stays whole on a narrow terminal', () => {
    const line = verbatim(['    password: { env: DB_PASSWORD }']);

    expect(line).toEqual(['    password: { env: DB_PASSWORD }', VERBATIM]);
    expect(render([line], 0, 10)).toBe('    password: { env: DB_PASSWORD }\n');
  });
});
