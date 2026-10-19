// `printable`: every character a terminal would act on written as its code, and the rest, a tab
// and text in any script, kept as they are; `printableLine`, a tab as a space besides

import { describe, expect, test } from 'bun:test';

import { printable, printableLine } from './printable.ts';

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

describe('printableLine', () => {
  test('writes a control as its code, and a tab as a space', () => {
    expect(printableLine('a\tb\x1b[2Jc')).toBe('a b\\u001b[2Jc');
  });
});
