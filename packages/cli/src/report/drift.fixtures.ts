// Test only: the snapshot of one table that `drift-parts.unit.spec.ts` diffs across two databases
// to get a drift change, and `change-parts.unit.spec.ts` diffs in one database to get a change

import { column } from '../review/review.fixtures.ts';
import {
  nothingRead,
  treesOfColumns,
  treesOfConstraints,
  treesOfIndexes
} from '../snapshot/stored.fixtures.ts';
import type {
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex,
  SnapshotTable
} from '../snapshot/types.ts';

/** What the table of {@link withTable} holds; a part left out is empty, or the column `a`. */
export interface TableParts {
  /** The table's columns; left out: the one column `a`. */
  columns?: SnapshotColumn[];
  /** The table's constraints. */
  constraints?: SnapshotConstraint[];
  /** The table's indexes. */
  indexes?: SnapshotIndex[];
}

/**
 * A snapshot of the table `t` with the columns, constraints and indexes given.
 *
 * @param parts - What the table holds.
 * @returns The snapshot, with no enum types and nothing left out.
 */
export function withTable(parts: TableParts): Snapshot {
  // 1. The one table, the trees of its columns, constraints and indexes following their stored
  // text
  const columns = parts.columns ?? [column('a')];
  const table: SnapshotTable = {
    oid: 1,
    namespace: 'public',
    name: 't',
    kind: 'table',
    partitionOf: null,
    partitionKey: null,
    columns,
    constraints: parts.constraints ?? [],
    indexes: parts.indexes ?? [],
    clonedConstraints: [],
    clonedIndexes: [],
    trees: {
      ...treesOfColumns(columns),
      constraints: treesOfConstraints(parts.constraints ?? []),
      indexes: treesOfIndexes(parts.indexes ?? [])
    }
  };

  // 2. The snapshot of it, its columns' types and collations named
  return {
    tables: [table],
    enums: [],
    leftOut: [],
    schemas: [],
    references: [],
    ...nothingRead([table])
  };
}

/**
 * A snapshot of the table `t` with one column and the constraints given.
 *
 * @param constraints - The constraints the table holds.
 * @returns The snapshot, with no enum types and nothing left out.
 */
export function withConstraints(...constraints: SnapshotConstraint[]): Snapshot {
  return withTable({ constraints });
}
