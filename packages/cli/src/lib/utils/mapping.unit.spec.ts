// `isMapping`: an object is a mapping, a list, `null` and every scalar are not

import { describe, expect, test } from 'bun:test';

import { isMapping } from './mapping.ts';

describe('isMapping', () => {
  test.each([[{}], [{ a: 1 }], [{ nested: { b: [] } }]])('says %p is a mapping', (value) => {
    expect(isMapping(value)).toBe(true);
  });

  // Each value in a row of its own, as a list given to `test.each` is read as the row's arguments
  test.each([
    [null],
    [undefined],
    [[]],
    [[{ a: 1 }]],
    ['text'],
    [''],
    [0],
    [5],
    [true],
    [false],
    [() => 1]
  ])('says %p is not', (value) => {
    expect(isMapping(value)).toBe(false);
  });
});
