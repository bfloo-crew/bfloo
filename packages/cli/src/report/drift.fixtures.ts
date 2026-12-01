// Test only: the snapshot of one table that `drift-words.unit.spec.ts` and
// `drift-parts.unit.spec.ts` diff across two databases to get a drift change

import { column } from '../review/review.fixtures.ts';
import type { Snapshot, SnapshotConstraint, SnapshotTable } from '../snapshot/types.ts';

/**
 * A snapshot of the table `t` with one column and the constraints given.
 *
 * @param constraints - The constraints the table holds.
 * @returns The snapshot, with no enum types and nothing left out.
 */
export function withConstraints(...constraints: SnapshotConstraint[]): Snapshot {
  // The one table
  const table: SnapshotTable = {
    oid: 1,
    namespace: 'public',
    name: 't',
    kind: 'table',
    partitionOf: null,
    partitionKey: null,
    columns: [column('a')],
    constraints,
    indexes: [],
    clonedConstraints: [],
    clonedIndexes: []
  };
  return { tables: [table], enums: [], leftOut: [], schemas: [], references: [] };
}
