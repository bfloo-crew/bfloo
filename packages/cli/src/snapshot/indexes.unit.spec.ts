// `indexOf` on hand-built catalog rows: the numbers pg may type as strings turned into numbers, the
// empty lists, and every other field carried over

import { describe, expect, test } from 'bun:test';

import type { IndexRow } from './catalog.ts';
import { indexOf } from './indexes.ts';

// A row of a plain btree index with the fields a test doesn't care about at their plain values,
// unless the test sets them
function row(rest: Partial<IndexRow> = {}): IndexRow {
  return {
    table_oid: 1,
    oid: 7,
    name: 'i',
    definition: 'CREATE INDEX i ON public.t USING btree (a)',
    method: 'btree',
    is_unique: false,
    columns: [1],
    includes: [],
    expressions_stored: null,
    predicate_stored: null,
    nulls_not_distinct: false,
    valid: true,
    options: null,
    ...rest
  };
}

describe('indexOf', () => {
  test('carries every field of the row over, under the snapshot’s names', () => {
    const found = indexOf(
      row({
        is_unique: true,
        method: 'hash',
        expressions_stored: '{E}',
        predicate_stored: '{P}',
        nulls_not_distinct: true,
        valid: false
      })
    );

    expect(found).toEqual({
      oid: 7,
      name: 'i',
      definition: 'CREATE INDEX i ON public.t USING btree (a)',
      method: 'hash',
      unique: true,
      columns: [1],
      includes: [],
      expressionsStored: '{E}',
      predicateStored: '{P}',
      nullsNotDistinct: true,
      valid: false,
      options: null
    });
  });

  // The interface types the numbers as numbers, which pg may not give; the assignment is how a
  // test hands over strings without a cast
  test('turns an oid pg typed as a string into a number', () => {
    const found = indexOf(Object.assign(row(), { oid: '7' }));

    expect(found.oid).toBe(7);
  });

  test('turns the key and INCLUDE attnums pg typed as strings into numbers', () => {
    const found = indexOf(Object.assign(row(), { columns: ['2', '0'], includes: ['3'] }));

    expect([found.columns, found.includes]).toEqual([[2, 0], [3]]);
  });

  test('carries the storage options over, and null for none', () => {
    expect([
      indexOf(row({ options: ['fillfactor=50'] })).options,
      indexOf(row({ options: null })).options
    ]).toEqual([['fillfactor=50'], null]);
  });

  test('keeps a 0 in the key for an expression', () => {
    const found = indexOf(row({ columns: [1, 0, 0] }));

    expect(found.columns).toEqual([1, 0, 0]);
  });
});
