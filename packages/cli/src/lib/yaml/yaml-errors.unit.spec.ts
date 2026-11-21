// `yamlWords`: each error code of the `yaml` package that has a sentence of ours, said from a real
// YAML text that raises it, and the package's own message kept for a code that has none

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { readYaml } from './read.ts';
import { repeatedKeyWords, yamlWords } from './yaml-errors.ts';

// What readYaml says of a text, each problem's message as plain text, in the order of the text
function said(text: string): string[] {
  const result = readYaml(text);
  return 'problems' in result ? result.problems.map(({ message }) => plain(message)) : [];
}

describe('yamlWords', () => {
  test.each([
    {
      code: 'BAD_INDENT, a { never closed',
      text: 'a: { b: 1\nc: 2\n',
      says: 'A { map must end with a } and stay indented under its key: close it, or indent this line.'
    },
    {
      code: 'BAD_INDENT, a { closed but under-indented',
      text: 'a: {b: 1,\nc: 2}\n',
      says: 'A { map must end with a } and stay indented under its key: close it, or indent this line.'
    },
    {
      code: 'BAD_INDENT, a [ never closed',
      text: 'a: [1, 2\nb: 3\n',
      says: 'A [ list must end with a ] and stay indented under its key: close it, or indent this line.'
    },
    {
      code: 'BAD_INDENT, a [ closed but under-indented',
      text: 'a: [1,\n2]\n',
      says: 'A [ list must end with a ] and stay indented under its key: close it, or indent this line.'
    },
    {
      code: 'BAD_INDENT, keys at another column',
      text: 'a:\n  b: 1\n c: 2\n',
      says: 'This line starts at another column than the keys above it: the keys of one map start at the same column.'
    },
    {
      code: 'MISSING_CHAR, a double quote never closed',
      text: 'a: "abc\n',
      says: 'A " is never closed: end the text with a ".'
    },
    {
      code: 'MISSING_CHAR, a single quote never closed',
      text: "a: 'abc\n",
      says: "A ' is never closed: end the text with a '."
    },
    {
      code: 'MISSING_CHAR, a line with no colon',
      text: 'a: 1\nb\n',
      says: 'A line in a map is a key, a colon and its value: this one has no colon.'
    },
    {
      code: 'MISSING_CHAR, a comment with no space before it',
      text: 'a: "x"#c\n',
      says: 'A # starts a comment only after a space: put a space before it.'
    },
    {
      code: 'MISSING_CHAR, content on the line of ---',
      text: '--- a: 1\n',
      says: 'Start the lines under --- on the line after it.'
    },
    {
      code: 'UNEXPECTED_TOKEN, a comma in a list',
      text: 'a: [1,,2]\n',
      says: 'A comma here has no item before it: remove it, or write the item in the list.'
    },
    {
      code: 'UNEXPECTED_TOKEN, a comma in a map',
      text: 'a: {,}\n',
      says: 'A comma here has no item before it: remove it, or write the item in the map.'
    },
    {
      code: 'UNEXPECTED_TOKEN, a } closing nothing',
      text: 'a: }\n',
      says: 'A } closes no map: remove it, or open the map with { first.'
    },
    {
      code: 'UNEXPECTED_TOKEN, a ] closing nothing',
      text: 'a: ]\n',
      says: 'A ] closes no list: remove it, or open the list with [ first.'
    },
    {
      code: 'UNEXPECTED_TOKEN, a colon with no key',
      text: '- a\n- b\n:\n',
      says: 'A colon here has no key before it: write the key first.'
    },
    {
      code: 'UNEXPECTED_TOKEN, text where none can go',
      text: '- a\n: 1\n',
      says: 'This text is not part of any key, value or list item: it sits where none can go.'
    },
    {
      code: 'BLOCK_AS_IMPLICIT_KEY, a list item among the keys of a map',
      text: 'a:\n  b: 1\n  - x\n',
      says: "A list can't be a key: write the key as text."
    },
    {
      code: 'MULTILINE_IMPLICIT_KEY',
      text: 'a\n b: 1\n',
      says: 'A key is written on one line, with its colon: put the whole key on one line.'
    },
    {
      code: 'BLOCK_IN_FLOW',
      text: 'a: { b: 1 c: 2 }\n',
      says: 'A comma may be missing here: the items inside { } or [ ] are separated by commas.'
    },
    {
      code: 'TAB_AS_INDENT',
      text: 'a:\n\tb: 1\n',
      says: 'A tab indents this line: YAML indents with spaces.'
    },
    {
      code: 'BAD_DQ_ESCAPE',
      text: 'a: "x\\qy"\n',
      says: '\\q is not an escape in double quotes: write \\\\ for a backslash, or use single quotes.'
    },
    {
      code: 'BAD_SCALAR_START',
      text: 'a: @x\n',
      says: "A value can't start with @: write it in quotes."
    },
    {
      code: 'KEY_OVER_1024_CHARS',
      text: `${'k'.repeat(1100)}: 1\n`,
      says: 'A key is at most 1024 characters long, as far as its colon.'
    },
    {
      code: 'DUPLICATE_KEY',
      text: 'env_files: []\nenv_files: []\n',
      says: 'The key env_files appears twice in this map: keep one.'
    }
  ])('says $code in our words', ({ text, says }) => {
    expect(said(text)).toContain(says);
  });

  test('keeps the package message, ended as a sentence, for a code with no sentence of ours', () => {
    expect(yamlWords('IMPOSSIBLE', 'Block scalar header not found')).toEqual([
      'Block scalar header not found.'
    ]);
  });

  test('keeps the package message for a code of ours whose message no rule knows', () => {
    expect(yamlWords('BAD_INDENT', 'A message from a newer version.')).toEqual([
      'A message from a newer version.'
    ]);
  });

  test('says a map nested in a compact one once, in the package words, never twice', () => {
    expect(said('a: 1\n  b: 2\n')).toEqual([
      'Nested mappings are not allowed in compact mappings.'
    ]);
  });

  test('says a key written twice without its name when the key could not be found', () => {
    expect(yamlWords('DUPLICATE_KEY', 'Map keys must be unique')).toEqual(repeatedKeyWords());
  });
});
