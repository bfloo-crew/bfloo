// `createRank` and `dropRank`: where a table is made or dropped among the tables it depends on or
// that depend on it, partitions and foreign keys alike, and a cycle that adds no wait

import { describe, expect, test } from 'bun:test';

import type { SnapshotConstraint, SnapshotTable } from '../snapshot/types.ts';
import { constraint } from './review.fixtures.ts';
import { snapshotOf, tableOf } from './sql.fixtures.ts';
import { createRank, dropRank } from './table-order.ts';

// A table that is a partition of the table with the oid given
function partitionOf(oid: number, name: string, parent: number): SnapshotTable {
  return tableOf(oid, name, [], {
    partitionOf: { oid: parent, namespace: 'public', name: 'parent', bound: 'DEFAULT' }
  });
}

// A foreign key that points at the table with the oid given
function pointingAt(oid: number): SnapshotConstraint {
  return constraint('fk', 'FOREIGN KEY (a) REFERENCES public.t(id)', {
    kind: 'foreign-key',
    references: {
      tableOid: oid,
      namespace: 'public',
      name: 't',
      columns: [1],
      columnNames: ['id'],
      onUpdate: 'no action',
      onDelete: 'no action',
      onDeleteColumns: [],
      onDeleteColumnNames: [],
      match: 'simple'
    }
  });
}

describe('createRank', () => {
  test('is 0 for a table that is no partition', () => {
    const table = tableOf(1, 'plain');

    expect(createRank(snapshotOf([table]), table)).toBe(0);
  });

  test('counts the partitioned tables above a partition', () => {
    const root = tableOf(1, 'root');
    const middle = partitionOf(2, 'middle', 1);
    const leaf = partitionOf(3, 'leaf', 2);
    const snapshot = snapshotOf([root, middle, leaf]);

    expect([root, middle, leaf].map((table) => createRank(snapshot, table))).toEqual([0, 1, 2]);
  });

  test('counts only the parents the snapshot holds', () => {
    const orphan = partitionOf(2, 'orphan', 99);

    expect(createRank(snapshotOf([orphan]), orphan)).toBe(0);
  });

  test('stops in a cycle of parents', () => {
    const one = partitionOf(1, 'one', 2);
    const two = partitionOf(2, 'two', 1);

    expect(createRank(snapshotOf([one, two]), one)).toBe(2);
  });
});

describe('dropRank', () => {
  test('is 0 for a table nothing depends on', () => {
    const table = tableOf(1, 'alone');

    expect(dropRank(snapshotOf([table]), table)).toBe(0);
  });

  test('waits for the partitions and the tables with a foreign key to it', () => {
    const root = tableOf(1, 'root');
    const part = partitionOf(2, 'part', 1);
    const child = tableOf(3, 'child', [], { constraints: [pointingAt(2)] });
    const snapshot = snapshotOf([root, part, child]);

    expect([root, part, child].map((table) => dropRank(snapshot, table))).toEqual([2, 1, 0]);
  });

  test('ignores a foreign key of a table to itself', () => {
    const table = tableOf(1, 'tree', [], { constraints: [pointingAt(1)] });

    expect(dropRank(snapshotOf([table]), table)).toBe(0);
  });

  test('stops in a cycle of foreign keys', () => {
    const one = tableOf(1, 'one', [], { constraints: [pointingAt(2)] });
    const two = tableOf(2, 'two', [], { constraints: [pointingAt(1)] });

    expect(dropRank(snapshotOf([one, two]), one)).toBe(1);
  });
});
