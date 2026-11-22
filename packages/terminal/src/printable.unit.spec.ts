// `printable`: every character a terminal would act on written as its code, and the rest, a tab
// and text in any script, kept as they are; `printableLine`, a tab as a space besides

import { describe, expect, test } from 'bun:test';

import { printable, printableLine, withoutEscapes } from './printable.ts';

describe('printable', () => {
  test.each([
    { control: 'an escape code', text: 'a\x1b[31mred', shown: 'a\\u001b[31mred' },
    { control: 'a carriage return', text: 'safe\rfake', shown: 'safe\\u000dfake' },
    { control: 'a line break', text: 'one\ntwo', shown: 'one\\u000atwo' },
    { control: 'a C1 control', text: 'a\u009bb', shown: 'a\\u009bb' },
    { control: 'NUL, the first control', text: `a${String.fromCharCode(0)}b`, shown: 'a\\u0000b' },
    { control: 'a backspace', text: 'a\bb', shown: 'a\\u0008b' },
    { control: 'a vertical tab', text: 'a\vb', shown: 'a\\u000bb' },
    { control: 'the last C0 control', text: 'a\u001fb', shown: 'a\\u001fb' },
    { control: 'DEL', text: 'a\u007fb', shown: 'a\\u007fb' },
    {
      control: 'the left-to-right mark',
      text: `a${String.fromCodePoint(0x200e)}b`,
      shown: 'a\\u200eb'
    },
    {
      control: 'the right-to-left mark',
      text: `a${String.fromCodePoint(0x200f)}b`,
      shown: 'a\\u200fb'
    },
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
  ])('writes $control as its code, so the terminal never acts on it', ({ text, shown }) => {
    expect(printable(text)).toBe(shown);
  });

  test('keeps a tab, and text in any script, as it is', () => {
    expect(printable('ключ\t😀 é')).toBe('ключ\t😀 é');
  });
});

describe('withoutEscapes', () => {
  test('turns coloured output into plain text', () => {
    expect(
      withoutEscapes(
        '\x1b[0m\x1b[31mmigration 003_broken.sql failed: relation "x" does not exist\x1b[0m'
      )
    ).toBe('migration 003_broken.sql failed: relation "x" does not exist');
  });

  test.each([
    {
      sequence: 'a colour with several parameters',
      text: 'a\x1b[1;38;5;196mb\x1b[0m',
      plain: 'ab'
    },
    { sequence: 'a cursor move', text: 'a\x1b[2K\x1b[1Ab\x1b[10;5Hc', plain: 'abc' },
    { sequence: 'a private mode', text: 'a\x1b[?25lb', plain: 'ab' },
    { sequence: 'a window title ended by BEL', text: 'a\x1b]0;owned\x07b', plain: 'ab' },
    { sequence: 'a window title ended by ESC \\', text: 'a\x1b]2;owned\x1b\\b', plain: 'ab' },
    {
      sequence: 'a hyperlink',
      text: '\x1b]8;;https://example.com\x1b\\the page\x1b]8;;\x1b\\',
      plain: 'the page'
    },
    { sequence: 'a device control string', text: 'a\x1bPq#0\x1b\\b', plain: 'ab' },
    { sequence: 'a reset', text: 'a\x1bcb', plain: 'ab' },
    { sequence: 'a charset switch', text: 'a\x1b(Bb', plain: 'ab' },
    { sequence: 'a cursor save', text: 'a\x1b7b\x1b8c', plain: 'abc' }
  ])('takes out $sequence, so nothing that acts is left', ({ text, plain }) => {
    expect(withoutEscapes(text)).toBe(plain);
    expect(printable(withoutEscapes(text))).toBe(plain);
  });

  test('leaves a lone ESC, which printable shows as its code', () => {
    expect(withoutEscapes('a\x1b')).toBe('a\x1b');
    expect(printable(withoutEscapes('a\x1b'))).toBe('a\\u001b');
    expect(printable(withoutEscapes('a\x1b\tb'))).toBe('a\\u001b\tb');
  });

  test('leaves the text after a lone ESC, which only a defined two-byte sequence takes', () => {
    expect(withoutEscapes('\x1bhello')).toBe('\x1bhello');
    expect(withoutEscapes('a \x1bz b')).toBe('a \x1bz b');
    expect(printable(withoutEscapes('\x1bhello'))).toBe('\\u001bhello');
  });

  test('takes out the sequences that stripping would otherwise join into a new one', () => {
    expect(withoutEscapes('\x1b\x1b[0m[31mhi')).toBe('hi');
    expect(printable(withoutEscapes('\x1b\x1b[0m[31mhi'))).toBe('hi');
    expect(withoutEscapes('\x1b\x1b]0;t\x07]0;u\x07x')).toBe('x');
  });

  test('leaves an unfinished sequence, so nothing is guessed at', () => {
    expect(printable(withoutEscapes('a\x1b[31'))).toBe('a\\u001b[31');
    expect(printable(withoutEscapes('a\x1b]0;title'))).toBe('a\\u001b]0;title');
  });

  test('leaves a bare control character for printable to show', () => {
    expect(printable(withoutEscapes('a\x07b\rc\x00'))).toBe('a\\u0007b\\u000dc\\u0000');
  });

  test('leaves text with no escape as it is, tabs and other scripts too', () => {
    expect(withoutEscapes('ключ\t😀 [31m é')).toBe('ключ\t😀 [31m é');
  });
});

describe('printableLine', () => {
  test('writes a control as its code, and a tab as a space', () => {
    expect(printableLine('a\tb\x1b[2Jc')).toBe('a b\\u001b[2Jc');
  });
});
