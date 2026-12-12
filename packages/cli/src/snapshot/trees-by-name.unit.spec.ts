// `treesByName`: a table's trees found by the name of each column, constraint and index, a name a
// column, a constraint and an index share kept apart, and a name the table lacks found nowhere (as
// of 2026-12-10)

import { describe, expect, test } from 'bun:test';

import { tableOf } from '../review/sql.fixtures.ts';
import { NO_TREES } from './stored.fixtures.ts';
import { treesByName } from './trees-by-name.ts';
import type { StoredTrees } from './types.ts';

// The trees of a table with a column, a constraint and an index all named `a`, and a second column
// named `b`
const TREES: StoredTrees = {
  ...NO_TREES,
  columns: [
    { name: 'a', default: { problem: 'the default of a' }, generated: null },
    { name: 'b', default: null, generated: { problem: 'the generated of b' } }
  ],
  constraints: [
    {
      name: 'a',
      period: false,
      check: { problem: 'the check of a' },
      referencedColumns: [],
      backing: null,
      primaryForeignEquality: [],
      primaryEquality: [],
      foreignEquality: [],
      exclusion: [],
      printed: { check: null, equality: [], references: [] }
    }
  ],
  indexes: [
    {
      name: 'a',
      expressions: null,
      predicate: { problem: 'the predicate of a' },
      operatorClasses: [10_010],
      collations: [0],
      keyOptions: [0],
      classOptions: [[]],
      printed: { keys: [null], predicate: null, references: [] }
    }
  ]
};

describe('treesByName', () => {
  const found = treesByName(tableOf(1, 't', [], { trees: TREES }));

  test('finds the trees of each column by its name', () => {
    expect([
      found.columns.get('a')?.default,
      found.columns.get('b')?.generated,
      [...found.columns.keys()]
    ]).toEqual([{ problem: 'the default of a' }, { problem: 'the generated of b' }, ['a', 'b']]);
  });

  test('finds the trees of a constraint and of an index by their names, whatever a column is named', () => {
    expect([found.constraints.get('a')?.check, found.indexes.get('a')?.predicate]).toEqual([
      { problem: 'the check of a' },
      { problem: 'the predicate of a' }
    ]);
  });

  test('finds nothing under a name the table lacks, and nothing at all for a table with no tree', () => {
    const none = treesByName(tableOf(1, 't', [], { trees: NO_TREES }));

    expect([found.columns.get('c'), found.constraints.get('b'), none.columns.size]).toEqual([
      undefined,
      undefined,
      0
    ]);
  });
});
