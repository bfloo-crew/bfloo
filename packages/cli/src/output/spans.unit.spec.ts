// `asCode`, `asDim`, `asTogether` and `mark`, and the look of a name (`@bfloo/words`' `asName`): each span is
// marked by what it is, and the five marks have one glyph, one meaning and one look each, as
// `render` shows them in colour and without

import { describe, expect, test } from 'bun:test';

import { asName } from '@bfloo/words';

import { asCode, asDim, asDimTogether, asTogether, mark } from './spans.ts';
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

describe('asTogether', () => {
  test('marks the text as plain and whole', () => {
    expect(asTogether('1 a danger')).toEqual({ text: '1 a danger', style: 'together' });
  });

  test('paints plain, in colour too, with its spaces ordinary ones', () => {
    expect(render([[asTogether('1 a danger')]], 16)).toBe('1 a danger\n');
    expect(render([[asTogether('1 a danger')]], 0)).toBe('1 a danger\n');
  });

  test('moves to the next line whole where it does not fit, never broken at its spaces', () => {
    expect(render([['go: ', asTogether('1 a danger')]], 0, 10)).toBe('go:\n1 a danger\n');
    expect(render([['go: ', asDim('1 a danger')]], 0, 10)).toBe('go: 1 a\ndanger\n');
  });
});

describe('asDimTogether', () => {
  test('marks the text as dim and whole', () => {
    expect(asDimTogether('· my schema')).toEqual({ text: '· my schema', style: 'dim-together' });
  });

  test('paints dim in colour, plain without', () => {
    expect(render([[asDimTogether('a b')]], 16)).toBe('\x1b[2ma b\x1b[22m\n');
    expect(render([[asDimTogether('a b')]], 0)).toBe('a b\n');
  });

  test('moves to the next line whole where it does not fit, as dim text that is not whole does not', () => {
    expect(render([['go: ', asDimTogether('1 a danger')]], 0, 10)).toBe('go:\n1 a danger\n');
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
