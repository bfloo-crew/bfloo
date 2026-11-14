// `sameStrings` on hand-built lists: absent against absent, absent against present, and the
// strings and their order compared

import { describe, expect, test } from 'bun:test';

import { sameStrings } from './strings.ts';

describe('sameStrings', () => {
  test('counts two absent lists, and two equal lists, as the same', () => {
    expect([
      sameStrings(null, null),
      sameStrings(['a', 'b'], ['a', 'b']),
      sameStrings([], [])
    ]).toEqual([true, true, true]);
  });

  test('counts an absent list and a present one, even an empty one, as different', () => {
    expect([sameStrings(null, []), sameStrings([], null), sameStrings(null, ['a'])]).toEqual([
      false,
      false,
      false
    ]);
  });

  test('counts other strings, another order and another length as different', () => {
    expect([
      sameStrings(['a'], ['b']),
      sameStrings(['a', 'b'], ['b', 'a']),
      sameStrings(['a'], ['a', 'b'])
    ]).toEqual([false, false, false]);
  });
});
