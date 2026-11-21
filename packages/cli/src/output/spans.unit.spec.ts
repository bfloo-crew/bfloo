// `asCode`, `asDim` and `mark`, and the look of a name (`@bfloo/words`' `asName`): each span is
// marked by what it is, and the five marks have one glyph, one meaning and one look each, as
// `render` shows them in colour and without

import { describe, expect, test } from 'bun:test';

import { asName } from '@bfloo/words';

import { asCode, asDim, mark } from './spans.ts';
import { render } from './terminal.ts';

describe('asName, asCode and asDim', () => {
  test('mark the text by what it is', () => {
    expect([asName('users'), asCode('column-dropped'), asDim('6d062a8')]).toEqual([
      { text: 'users', style: 'name' },
      { text: 'column-dropped', style: 'code' },
      { text: '6d062a8', style: 'dim' }
    ]);
  });

  test('show a name bold, and a code and a dim text dim, in 16 colours', () => {
    expect(render([[asName('a'), asCode('b'), asDim('c')]], 16)).toBe(
      '\x1b[1ma\x1b[22m\x1b[2mb\x1b[22m\x1b[2mc\x1b[22m\n'
    );
  });
});

describe('mark', () => {
  test.each([
    { name: 'fail', glyph: '✗', painted: '\x1b[31m✗\x1b[39m' },
    { name: 'warn', glyph: '⚠', painted: '\x1b[33m⚠\x1b[39m' },
    { name: 'note', glyph: '•', painted: '\x1b[90m•\x1b[39m' },
    { name: 'ok', glyph: '✓', painted: '\x1b[32m✓\x1b[39m' },
    { name: 'skip', glyph: '–', painted: '\x1b[90m–\x1b[39m' }
  ] as const)(
    'gives $name its glyph, which is plain without colour',
    ({ name, glyph, painted }) => {
      expect(render([[mark(name)]], 0)).toBe(`${glyph}\n`);
      expect(render([[mark(name)]], 16)).toBe(`${painted}\n`);
    }
  );
});
