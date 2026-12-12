// `namesOf` on hand-built lists: the names a catalog row gives beside its column numbers, kept in
// order, none for a row with no list, and a list that does not fit its numbers refused as a bug

import { describe, expect, test } from 'bun:test';

import { namesOf } from './column-names.ts';

describe('namesOf', () => {
  test('gives the names in the order the row gives them', () => {
    expect(namesOf(['b', 'a'], [2, 1], 'columns')).toEqual(['b', 'a']);
  });

  test('gives none for a row with no list and no numbers', () => {
    expect(namesOf(null, [], 'columns')).toEqual([]);
  });

  test('throws, naming what it reads, when the list is shorter than its numbers', () => {
    expect(() => namesOf(['a'], [1, 2], 'key columns')).toThrow('key columns');
  });

  test('throws when the list is longer than its numbers', () => {
    expect(() => namesOf(['a', 'b'], [1], 'columns')).toThrow('columns');
  });

  test('throws when a row has numbers and no list', () => {
    expect(() => namesOf(null, [1], 'columns')).toThrow('columns');
  });

  test('throws for a column PostgreSQL has no row for, a null in the list', () => {
    expect(() => namesOf(['a', null], [1, 2], 'columns')).toThrow('columns');
  });
});
