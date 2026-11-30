// Where a table is made or dropped among the others: a partitioned table before its partitions,
// and a table after every table that depends on it

import type { Snapshot, SnapshotTable } from '../snapshot/types.ts';

// The partitioned table a table is a partition of, in the same snapshot; none for a table that is
// no partition
function parentOf(snapshot: Snapshot, table: SnapshotTable): SnapshotTable | undefined {
  const parent = table.partitionOf;
  if (parent === null) return undefined;
  return snapshot.tables.find((candidate) => candidate.oid === parent.oid);
}

/**
 * Counts the partitioned tables a table is a partition of, directly and further up: `0` for a
 * table that is no partition. A table is made after the ones it counts, so its rank is this.
 *
 * @param snapshot - The snapshot that holds the table and its parents.
 * @param table - The table.
 * @returns The number of ancestors.
 */
export function createRank(snapshot: Snapshot, table: SnapshotTable): number {
  // The parents followed upward, never more than the snapshot has tables, so no cycle can loop
  let rank = 0;
  let parent = parentOf(snapshot, table);
  while (parent !== undefined && rank < snapshot.tables.length) {
    rank += 1;
    parent = parentOf(snapshot, parent);
  }
  return rank;
}

// The tables of a snapshot that cannot stay once a table is dropped: its partitions and the tables
// with a foreign key that points at it, other than the table itself
function dependentsOf(snapshot: Snapshot, table: SnapshotTable): SnapshotTable[] {
  return snapshot.tables.filter(
    (candidate) =>
      candidate.oid !== table.oid &&
      (candidate.partitionOf?.oid === table.oid ||
        candidate.constraints.some((one) => one.references?.tableOid === table.oid))
  );
}

// How far down a chain of dependents a table's drop must wait: one more than the most any of its
// dependents waits. A table met again on the way down is a cycle, which adds nothing
function waitOf(snapshot: Snapshot, table: SnapshotTable, path: readonly number[]): number {
  const dependents = dependentsOf(snapshot, table).filter((one) => !path.includes(one.oid));
  const waits = dependents.map((one) => waitOf(snapshot, one, [...path, table.oid]));
  return waits.length === 0 ? 0 : Math.max(...waits) + 1;
}

/**
 * Counts how many tables must be dropped one after the other before a table can be: its
 * partitions, and the tables whose foreign keys point at it, each after theirs. `0` for a table
 * nothing depends on, which is dropped first. A foreign key of a table that stays is dropped by its
 * own change, in an earlier phase; this orders only the tables dropped together.
 *
 * @param snapshot - The earlier snapshot, which holds the tables as they were.
 * @param table - The table dropped.
 * @returns How many dependents' drops it waits for, along the longest chain.
 */
export function dropRank(snapshot: Snapshot, table: SnapshotTable): number {
  return waitOf(snapshot, table, []);
}

/**
 * Tells whether a dropped table is in a cycle of foreign keys with other tables dropped with it:
 * each waits for the other's drop, so no order of `DROP TABLE` statements runs.
 *
 * @param before - The earlier snapshot, which holds the tables as they were.
 * @param after - The later snapshot, which lacks the tables dropped.
 * @param table - The table dropped.
 * @returns Whether a chain of tables dropped, each with a foreign key to the one before, leads back
 * to the table.
 */
export function inDropCycle(before: Snapshot, after: Snapshot, table: SnapshotTable): boolean {
  const dropped = (one: SnapshotTable) => !after.tables.some((kept) => kept.oid === one.oid);

  // The dependents dropped too, followed down; the table met again is the cycle. Each table is
  // followed once, so the walk ends
  const seen = new Set<number>();
  const queue = dependentsOf(before, table).filter(dropped);
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    if (next.oid === table.oid) return true;
    if (seen.has(next.oid)) continue;
    seen.add(next.oid);
    queue.push(...dependentsOf(before, next).filter(dropped));
  }
  return false;
}
