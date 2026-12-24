// `render` and `looks`: text for a stream, each styled span in the look of what it is, each line
// wrapped to the width given, with nothing in it able to recolour or rewrite the terminal. Which
// characters are acted on is `printable`'s, how a look is painted `paint`'s, and how a line wraps
// `wrapLine`'s, in `@bfloo/terminal`, and their specs'; here, the table of looks, and that every
// line goes through them

import { describe, expect, test } from 'bun:test';

import { continuation, HANG, RIGHT, VERBATIM } from '@bfloo/terminal';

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

  test('writes the same text where the stream shows links, when no span of it is a link', () => {
    expect(render(USAGE, 256, 80, true)).toBe(render(USAGE, 256, 80));
  });

  test('writes a link as a clickable hyperlink where the stream shows links, in colour', () => {
    const rendered = render(
      [[{ link: 'https://bfloo.com', href: 'https://bfloo.com' }]],
      16,
      80,
      true
    );

    expect(rendered).toBe(
      '\x1b]8;;https://bfloo.com\x1b\\\x1b[4m\x1b[34mhttps://bfloo.com\x1b[39m\x1b[24m\x1b]8;;\x1b\\\n'
    );
  });

  test('writes a link as its text, painted as a link only where there is colour, and never clickable where the stream shows no links', () => {
    const link = { link: 'https://bfloo.com', href: 'https://bfloo.com' };

    expect(render([[link]], 16)).toBe('\x1b[4m\x1b[34mhttps://bfloo.com\x1b[39m\x1b[24m\n');
    expect(render([[link]], 0, 80, true)).toBe('https://bfloo.com\n');
  });

  test('writes a label as a badge in colour, and between dots without', () => {
    const label = { label: 'failed', tone: 'red' } as const;

    expect(render([[label]], 16)).toBe('\x1b[1m\x1b[37m\x1b[41m failed \x1b[49m\x1b[39m\x1b[22m\n');
    expect(render([[label]], 0)).toBe('· failed ·\n');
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
    { style: 'skipped', painted: '\x1b[90mx\x1b[39m' },
    { style: 'note', painted: '\x1b[90mx\x1b[39m' },
    { style: 'name', painted: '\x1b[1mx\x1b[22m' },
    { style: 'code', painted: '\x1b[2mx\x1b[22m' },
    { style: 'dim', painted: '\x1b[2mx\x1b[22m' }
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

  test('in GitHub Actions, writes no line that starts with two colons, after spaces too', () => {
    const text: Text = [['::a::x'], ['    ::b::y'], [{ text: '  ::z::', style: 'name' }]];

    expect(render(text, 0, Infinity, false, true)).toBe(
      '\\u003a:a::x\n    \\u003a:b::y\n  \\u003a:z::\n'
    );
  });

  test('in GitHub Actions, writes no line that starts with two colons, in colour too', () => {
    expect(render([[{ text: '::z::', style: 'name' }]], 16, Infinity, false, true)).toBe(
      '\x1b[1m\\u003a:z::\x1b[22m\n'
    );
  });

  test('in GitHub Actions, writes the older command form anywhere in a line as its code', () => {
    const text: Text = [['a ##[b]c'], [{ text: 'x##[y]', style: 'name' }]];

    expect(render(text, 0, Infinity, false, true)).toBe('a ##\\u005bb]c\nx##\\u005by]\n');
  });

  test('in GitHub Actions, checks each line a long line wraps to', () => {
    expect(render([['aaa ::bbb']], 0, 4, false, true)).toBe('aaa\n\\u003a:bbb\n');
  });

  test('leaves such text as it is outside GitHub Actions, and colons inside a line anywhere', () => {
    expect(render([['::x::', 'a ##[b]']], 0)).toBe('::x::a ##[b]\n');
    expect(render([['a::b ::c']], 0, Infinity, false, true)).toBe('a::b ::c\n');
  });
});

describe('looks', () => {
  test('passes layout marks on as they are, for the wrapping', () => {
    expect(looks(['a', HANG, 'b', VERBATIM])).toEqual(['a', HANG, 'b', VERBATIM]);
  });

  test('passes the right mark, a continuation, a label and a link on as they are', () => {
    const label = { label: 'failed', tone: 'red' } as const;
    const link = { link: 'https://bfloo.com', href: 'https://bfloo.com' };
    const spans = [RIGHT, continuation('│  '), label, link];

    expect(looks(spans)).toEqual(spans);
  });

  test('marks a name and a command whole, so wrapping never breaks them', () => {
    expect(
      looks([
        { text: 'drop nickname', style: 'name' },
        { text: 'bun run x', style: 'command' },
        { text: 'two words', style: 'heading' }
      ])
    ).toEqual([
      { text: 'drop nickname', look: 'bold', whole: true },
      { text: 'bun run x', look: 'bold', whole: true },
      { text: 'two words', look: 'bold' }
    ]);
  });

  test('marks dim text kept together dim and whole', () => {
    expect(looks([{ text: '· my schema', style: 'dim-together' }])).toEqual([
      { text: '· my schema', look: 'dim', whole: true }
    ]);
  });

  test('marks plain text kept together whole, with no look of its own', () => {
    expect(looks([{ text: '1 a danger', style: 'together' }])).toEqual([
      { text: '1 a danger', look: [], whole: true }
    ]);
  });

  test('moves a command to the next line whole, and a heading breaks at its spaces', () => {
    const command = { text: 'bun run x', style: 'command' } as const;
    const heading = { text: 'bun run x', style: 'heading' } as const;

    expect(render([['go: ', command]], 0, 10)).toBe('go:\nbun run x\n');
    expect(render([['go: ', heading]], 0, 10)).toBe('go: bun\nrun x\n');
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
