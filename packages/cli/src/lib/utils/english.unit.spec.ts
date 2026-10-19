// `listed`: names listed the way a sentence lists them

import { describe, expect, test } from 'bun:test';

import { listed } from './english.ts';

describe('listed', () => {
  test.each([
    { names: ['main'], text: "'main'" },
    { names: ['host', 'user'], text: "'host' and 'user'" },
    { names: ['a', 'b', 'c'], text: "'a', 'b' and 'c'" },
    { names: [], text: '' }
  ])('lists $names as $text', ({ names, text }) => {
    expect(listed(names)).toBe(text);
  });
});
