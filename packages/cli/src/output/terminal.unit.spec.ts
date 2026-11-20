// `render` and `looks`: text for a stream, each styled span in the look of what it is, each line
// wrapped to the width given, with nothing in it able to recolour or rewrite the terminal. Which
// characters are acted on is `printable`'s, how a look is painted `paint`'s, and how a line wraps
// `wrapLine`'s, in `@bfloo/terminal`, and their specs'; here, the table of looks, and that every
// line goes through them

import { describe, expect, test } from 'bun:test';

import { HANG, VERBATIM } from '@bfloo/terminal';

import { looks, render } from './terminal.ts';
import type { Text } from './types.ts';

// Lines with a heading and a blank line between
const USAGE: Text = [[{ text: 'Usage:', style: 'heading' }, ' bfloo [options]'], [], ['Done.']];

// A note that hangs under its words, and a fix to copy, never wrapped
const WRAPPED: Text = [
  [{ text: '⚠', style: 'warn' }, ' ', HANG, 'one two three'],
  ['    fix: { a: b }', VERBATIM]
];

describe('render', () => {
  test('writes each line with its line break, a styled span as plain text', () => {
    const rendered = render(USAGE, 0);

    expect(rendered).toBe('Usage: bfloo [options]\n\nDone.\n');
  });

  test('writes the same text where the stream shows links, as no span of it is a link yet', () => {
    expect(render(USAGE, 256, 80, true)).toBe(render(USAGE, 256, 80));
  });

  test('wraps a heading in the escape codes of bold when in colour', () => {
    const rendered = render(USAGE, 16);

    expect(rendered).toBe('\x1b[1mUsage:\x1b[22m bfloo [options]\n\nDone.\n');
  });

  test('writes nothing for no lines', () => {
    expect(render([], 256)).toBe('');
  });

  test('wraps each line to the width given, at its hang, a verbatim line left whole', () => {
    expect(render(WRAPPED, 0, 10)).toBe('⚠ one two\n  three\n    fix: { a: b }\n');
  });

  test('leaves every line whole with no width given, as for a pipe or a file', () => {
    expect(render(WRAPPED, 0)).toBe('⚠ one two three\n    fix: { a: b }\n');
  });

  test('shows a control in a plain span as its code, so the terminal never acts on it', () => {
    expect(render([['safe\rfake']], 0)).toBe('safe\\u000dfake\n');
  });

  test.each([
    { style: 'path', painted: '\x1b[36mx\x1b[39m' },
    { style: 'variable', painted: '\x1b[35mx\x1b[39m' },
    { style: 'command', painted: '\x1b[1mx\x1b[22m' },
    { style: 'heading', painted: '\x1b[1mx\x1b[22m' },
    { style: 'succeed', painted: '\x1b[32mx\x1b[39m' },
    { style: 'warn', painted: '\x1b[33mx\x1b[39m' },
    { style: 'fail', painted: '\x1b[31mx\x1b[39m' },
    { style: 'skip', painted: '\x1b[90mx\x1b[39m' },
    { style: 'skipped', painted: '\x1b[90mx\x1b[39m' }
  ] as const)('paints a $style span in its look, in 16 colours', ({ style, painted }) => {
    expect(render([[{ text: 'x', style }]], 16)).toBe(`${painted}\n`);
  });

  test('paints a variable purple, shade 135 of the 256 colours, where there are 256', () => {
    expect(render([[{ text: 'DATABASE_URL', style: 'variable' }]], 256)).toBe(
      '\x1b[38;5;135mDATABASE_URL\x1b[39m\n'
    );
  });

  test('shows a control inside a styled span as its code, in colour too', () => {
    expect(render([[{ text: 'a\x1bb', style: 'heading' }]], 16)).toBe('\x1b[1ma\\u001bb\x1b[22m\n');
  });
});

describe('looks', () => {
  test('passes layout marks on as they are, for the wrapping', () => {
    expect(looks(['a', HANG, 'b', VERBATIM])).toEqual(['a', HANG, 'b', VERBATIM]);
  });

  test('gives each styled span the look of what it is, plain text as it is', () => {
    expect(
      looks([
        'Set ',
        { text: 'DATABASE_URL', style: 'variable' },
        ' in ',
        { text: '.env', style: 'path' }
      ])
    ).toEqual([
      'Set ',
      { text: 'DATABASE_URL', look: 'purple' },
      ' in ',
      { text: '.env', look: 'cyan' }
    ]);
  });
});
