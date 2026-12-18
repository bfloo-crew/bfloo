// The partitioned table a partition keeps through a change: the one rule that says a partition's
// change is its parent's to make, which the review's SQL and the findings both read

import { byBytes } from '../snapshot/order.ts';
import type { Snapshot } from '../snapshot/types.ts';
import type { TableName } from './types.ts';

/**
 * Finds the partitioned table a table stays a partition of through a change: the table, found in
 * the later snapshot by its name, is a partition, and the same table (the same oid) in the earlier
 * snapshot was a partition of the same parent with the same bounds. A partition attached, detached
 * or given other bounds in the change is a plain table while it runs, so it has none; nor does a
 * table that inherits (`INHERITS`) or one that is no partition.
 *
 * @param before - The earlier snapshot.
 * @param after - The later snapshot.
 * @param table - The table, by its later name.
 * @returns The parent, by its name in the later snapshot; `undefined` when the table has none that
 * it keeps.
 */
export function steadyParentOf(
  before: Snapshot,
  after: Snapshot,
  table: TableName
): TableName | undefined {
  // 1. The table as it is now, which must be a partition
  const later = after.tables.find(
    (candidate) => candidate.namespace === table.namespace && candidate.name === table.name
  );
  if (later === undefined || later.partitionOf === null) return undefined;

  // 2. The same table as it was, a partition of the same parent with the same bounds
  const earlier = before.tables.find((candidate) => candidate.oid === later.oid);
  const parent = earlier?.partitionOf;
  if (parent === null || parent === undefined) return undefined;
  if (parent.oid !== later.partitionOf.oid || parent.bound !== later.partitionOf.bound) {
    return undefined;
  }

  // 3. The parent by the name it has now
  return { namespace: later.partitionOf.namespace, name: later.partitionOf.name };
}

/**
 * Compares two tables by their names: the schema, then the table, each in byte order.
 *
 * @param a - The first table.
 * @param b - The second table.
 * @returns -1 when `a` sorts first, 1 when `b` does, 0 when they are the same.
 */
export function byTableName(a: TableName, b: TableName): number {
  return byBytes(a.namespace, b.namespace) || byBytes(a.name, b.name);
}
