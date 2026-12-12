// `indexOf` and `indexTreesOf` on hand-built catalog rows: the numbers pg may type as strings turned
// into numbers, the empty lists, every other field carried over, and the trees and the ids of each
// key column a row gives (as of 2026-12-10)

import { describe, expect, test } from 'bun:test';

import type { IndexRow } from './catalog.ts';
import { indexOf, indexTreesOf } from './indexes.ts';
import { readExpression, type StoredExpression, treeReaderOf } from './trees.ts';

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
    key_names: ['a'],
    includes: [],
    include_names: [],
    expressions_tree: null,
    predicate_tree: null,
    nulls_not_distinct: false,
    valid: true,
    options: null,
    operator_classes: [10_010],
    key_collations: [0],
    key_options: [0],
    class_options: [[]],
    printed_keys: [null],
    printed_predicate: null,
    ...rest
  };
}

// The index of a row whose expressions and condition, if it has any, were read with no tree
function indexWithoutTrees(indexRow: IndexRow) {
  return indexOf(indexRow, null, null);
}

// The expression a snapshot reads from the text PostgreSQL 16 stores for the constant of the
// integer given, or the test fails because the text is none
function constantExpression(value: number): StoredExpression {
  const read = readExpression(
    '{CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ' +
      `:constisnull false :location -1 :constvalue 4 [ ${value} 0 0 0 0 0 0 0 ]}`,
    treeReaderOf(16)
  );
  if (read === null) {
    throw new Error('the expression is none');
  }
  return read;
}

describe('indexOf', () => {
  test('carries every field of the row over, under the snapshot’s names', () => {
    const expressions = constantExpression(5);
    const predicate = constantExpression(6);

    const found = indexOf(
      row({
        is_unique: true,
        method: 'hash',
        expressions_tree: '{E}',
        predicate_tree: '{P}',
        nulls_not_distinct: true,
        valid: false
      }),
      expressions,
      predicate
    );

    expect(found).toEqual({
      oid: 7,
      name: 'i',
      definition: 'CREATE INDEX i ON public.t USING btree (a)',
      method: 'hash',
      unique: true,
      columns: [1],
      keyNames: ['a'],
      includes: [],
      includeNames: [],
      expressionsStored: expressions.review,
      predicateStored: predicate.review,
      nullsNotDistinct: true,
      valid: false,
      options: null
    });
  });

  // The interface types the numbers as numbers, which pg may not give; the assignment is how a
  // test hands over strings without a cast
  test('turns an oid pg typed as a string into a number', () => {
    const found = indexWithoutTrees(Object.assign(row(), { oid: '7' }));

    expect(found.oid).toBe(7);
  });

  test('turns the key and INCLUDE attnums pg typed as strings into numbers', () => {
    const found = indexWithoutTrees(
      Object.assign(row(), {
        columns: ['2', '0'],
        key_names: ['b', 'lower(x)'],
        includes: ['3'],
        include_names: ['c']
      })
    );

    expect([found.columns, found.includes]).toEqual([[2, 0], [3]]);
  });

  test('gives the names of the key and of the INCLUDE columns, in order, beside their numbers', () => {
    const found = indexWithoutTrees(
      row({
        columns: [3, 0, 1],
        key_names: ['c', 'lower(email)', 'a'],
        includes: [5, 4],
        include_names: ['e', 'd']
      })
    );

    expect([found.keyNames, found.includeNames]).toEqual([
      ['c', 'lower(email)', 'a'],
      ['e', 'd']
    ]);
  });

  test('throws when the key names are not as many as the key numbers', () => {
    expect(() => indexWithoutTrees(row({ columns: [1, 2], key_names: ['a'] }))).toThrow(
      'the key columns of index i'
    );
  });

  test('throws when the INCLUDE names are not as many as the INCLUDE numbers', () => {
    expect(() => indexWithoutTrees(row({ includes: [2], include_names: [] }))).toThrow(
      'the INCLUDE columns of index i'
    );
  });

  test('carries the storage options over, and null for none', () => {
    expect([
      indexWithoutTrees(row({ options: ['fillfactor=50'] })).options,
      indexWithoutTrees(row({ options: null })).options
    ]).toEqual([['fillfactor=50'], null]);
  });

  test('keeps a 0 in the key for an expression', () => {
    const found = indexWithoutTrees(
      row({ columns: [1, 0, 0], key_names: ['a', 'lower(b)', 'upper(c)'] })
    );

    expect(found.columns).toEqual([1, 0, 0]);
  });
});

describe('indexTreesOf', () => {
  test('carries the name, the trees, the ids and the operator class options of each key column', () => {
    const expressions = constantExpression(5);

    const found = indexTreesOf(
      row({
        operator_classes: [10_010, 10_020],
        key_collations: [0, 100],
        key_options: [0, 3],
        class_options: [['siglen=64'], []]
      }),
      expressions,
      null
    );

    expect(found).toEqual({
      name: 'i',
      expressions: expressions.tree,
      predicate: null,
      operatorClasses: [10_010, 10_020],
      collations: [0, 100],
      keyOptions: [0, 3],
      classOptions: [['siglen=64'], []],
      printed: { keys: [null], predicate: null, references: [] }
    });
  });

  test('carries the printed keys and condition over, with no reference until they are read', () => {
    const found = indexTreesOf(
      row({
        columns: [1, 0],
        printed_keys: [null, 'lower(email)'],
        printed_predicate: 'deleted_at IS NULL'
      }),
      null,
      null
    );

    expect(found.printed).toEqual({
      keys: [null, 'lower(email)'],
      predicate: 'deleted_at IS NULL',
      references: []
    });
  });

  test('converts the ids pg typed as strings into numbers', () => {
    const typedAsStrings = Object.assign(row(), {
      operator_classes: ['10010'],
      key_collations: ['100'],
      key_options: ['3']
    });

    const found = indexTreesOf(typedAsStrings, null, null);

    expect([found.operatorClasses, found.collations, found.keyOptions]).toEqual([
      [10_010],
      [100],
      [3]
    ]);
  });
});
