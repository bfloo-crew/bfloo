// The terminal: whether a stream is in colour, and text rendered with nothing in it able to
// recolour or rewrite the terminal

import { describe, expect, test } from 'bun:test';

import { render, wantsColour } from './terminal.ts';
import type { Text } from './types.ts';

// Lines with a bold span and a blank line between
const USAGE: Text = [[{ text: 'Usage:', style: 'bold' }, ' bfloo [options]'], [], ['Done.']];

describe('render', () => {
  test('writes each line with its line break, a styled span as plain text', () => {
    const rendered = render(USAGE, false);

    expect(rendered).toBe('Usage: bfloo [options]\n\nDone.\n');
  });

  test('wraps a bold span in the escape codes of bold when in colour', () => {
    const rendered = render(USAGE, true);

    expect(rendered).toBe('\x1b[1mUsage:\x1b[22m bfloo [options]\n\nDone.\n');
  });

  test('writes nothing for no lines', () => {
    expect(render([], true)).toBe('');
  });

  test.each([
    { control: 'an escape code', text: 'a\x1b[31mred', shown: 'a\\u001b[31mred' },
    { control: 'a carriage return', text: 'safe\rfake', shown: 'safe\\u000dfake' },
    { control: 'a line break inside a line', text: 'one\ntwo', shown: 'one\\u000atwo' },
    { control: 'a C1 control', text: 'a\u009bb', shown: 'a\\u009bb' },
    {
      control: 'a right-to-left override',
      text: `txt.${String.fromCodePoint(0x202e)}exe`,
      shown: 'txt.\\u202eexe'
    },
    {
      control: 'a right-to-left isolate',
      text: `a${String.fromCodePoint(0x2067)}b`,
      shown: 'a\\u2067b'
    },
    {
      control: 'the Arabic letter mark',
      text: `a${String.fromCodePoint(0x061c)}b`,
      shown: 'a\\u061cb'
    }
  ])('shows $control as its code, so the terminal never acts on it', ({ text, shown }) => {
    expect(render([[text]], false)).toBe(`${shown}\n`);
  });

  test('shows a control inside a styled span as its code, in colour too', () => {
    expect(render([[{ text: 'a\x1bb', style: 'bold' }]], true)).toBe('\x1b[1ma\\u001bb\x1b[22m\n');
  });

  test('keeps a tab, and text in any script, as it is', () => {
    expect(render([['ключ\t😀 é']], false)).toBe('ключ\t😀 é\n');
  });
});

describe('wantsColour', () => {
  test('colours a terminal', () => {
    expect(wantsColour({ isTTY: true, env: { TERM: 'xterm-256color' } })).toBe(true);
  });

  test('colours a terminal whose NO_COLOR is empty', () => {
    expect(wantsColour({ isTTY: true, env: { NO_COLOR: '' } })).toBe(true);
  });

  test.each([
    { stream: 'a pipe', isTTY: false, env: {} },
    { stream: 'a pipe with NO_COLOR empty', isTTY: false, env: { NO_COLOR: '' } },
    { stream: 'a terminal with NO_COLOR set', isTTY: true, env: { NO_COLOR: '1' } },
    { stream: 'a terminal with NO_COLOR set to 0', isTTY: true, env: { NO_COLOR: '0' } },
    { stream: 'a pipe with NO_COLOR set', isTTY: false, env: { NO_COLOR: '1' } },
    { stream: 'a terminal with TERM=dumb', isTTY: true, env: { TERM: 'dumb' } }
  ])('leaves $stream plain', ({ isTTY, env }) => {
    expect(wantsColour({ isTTY, env })).toBe(false);
  });
});
