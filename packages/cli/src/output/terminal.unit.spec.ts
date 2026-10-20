// `render` and `looks`: text for a stream, each styled span in the look of what it is, with
// nothing in it able to recolour or rewrite the terminal. Which characters are acted on is
// `printable`'s, and how a look is painted `paint`'s, in `@bfloo/terminal`, and their specs'; here,
// the table of looks, and that every span goes through them

import { describe, expect, test } from 'bun:test';

import { looks, render } from './terminal.ts';
import type { Text } from './types.ts';

// Lines with a heading and a blank line between
const USAGE: Text = [[{ text: 'Usage:', style: 'heading' }, ' bfloo [options]'], [], ['Done.']];

describe('render', () => {
  test('writes each line with its line break, a styled span as plain text', () => {
    const rendered = render(USAGE, 0);

    expect(rendered).toBe('Usage: bfloo [options]\n\nDone.\n');
  });

  test('wraps a heading in the escape codes of bold when in colour', () => {
    const rendered = render(USAGE, 16);

    expect(rendered).toBe('\x1b[1mUsage:\x1b[22m bfloo [options]\n\nDone.\n');
  });

  test('writes nothing for no lines', () => {
    expect(render([], 256)).toBe('');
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
