// The diff of two snapshots: which enum types, tables, columns, constraints and indexes were
// added, removed, renamed, moved or changed, told by PostgreSQL's ids where both snapshots came
// from one database

import { byBytes } from '../snapshot/order.ts';
import type { Snapshot, SnapshotClone, SnapshotParent, SnapshotTable } from '../snapshot/types.ts';
import { diffColumns } from './columns.ts';
import { diffConstraints } from './constraints.ts';
import { diffEnums, pairMadeAgain } from './enums.ts';
import { diffIndexes } from './indexes.ts';
import type { Change, TableName } from './types.ts';

// One table's changes with the place they sort at: its schema, its name, and whether it was
// removed (0) or kept or added (1), as a removed table's name can be a kept table's new one
interface Group {
  namespace: string;
  name: string;
  phase: number;
  changes: Change[];
}

// A table's schema and name
function nameOf(table: SnapshotTable): TableName {
  return { namespace: table.namespace, name: table.name };
}

// A parent's schema and name, the way a change names a table
function parentName(parent: SnapshotParent): TableName {
  return { namespace: parent.namespace, name: parent.name };
}

// The `parent` field of a table added or removed that is a partition, as the snapshot it is in
// names the parent; nothing to spread for a table that is no partition
function parentField(table: SnapshotTable): { parent?: TableName } {
  return table.partitionOf === null ? {} : { parent: parentName(table.partitionOf) };
}

// Whether two parents are one table: by oid within one database, so a parent only renamed is the
// same one; by schema and name across two
function sameParent(before: SnapshotParent, after: SnapshotParent, same: boolean): boolean {
  if (same) return before.oid === after.oid;
  return before.namespace === after.namespace && before.name === after.name;
}

// A table's change of parent: detached from the one it had, then attached to the one it has;
// both, in that order, for a move between two parents. For the same parent, its bounds when they
// differ (as printed): one change, never also a detach and an attach; none when they are the same
function partitionChanges(before: SnapshotTable, after: SnapshotTable, same: boolean): Change[] {
  const old = before.partitionOf;
  const now = after.partitionOf;
  const table = nameOf(after);
  // A partition of the same parent on both sides: its bounds, if they changed (a table that is no
  // partition on either side falls through to no changes below)
  if (old !== null && now !== null && sameParent(old, now, same)) {
    if (old.bound === now.bound) return [];
    return [
      {
        type: 'partition-bound-changed',
        table,
        parent: parentName(now),
        bound: { before: old.bound, after: now.bound }
      }
    ];
  }

  // The parent it left is told by its earlier name, the one it joined by its later, with the
  // bounds it joined with
  const changes: Change[] = [];
  if (old !== null) changes.push({ type: 'partition-detached', table, parent: parentName(old) });
  if (now !== null) {
    changes.push({
      type: 'partition-attached',
      table,
      parent: parentName(now),
      bound: now.bound
    });
  }
  return changes;
}

// The entries of a table's constraints or indexes in one snapshot that are no clone in either: a
// clone becomes the table's own when a partition is detached and an own entry becomes a clone
// when one is attached, and the partition's change tells both. A clone is matched by the key the
// comparison matches by, its oid within one database and its name across two. Known limit (as of
// 2026-11-13): across two databases a clone is matched by name, so a constraint or index of the
// table's own that has the name of the other side's clone is left out too; the parent's own
// change still tells the difference
function withoutClones<T extends { oid: number; name: string }>(
  entries: T[],
  clones: SnapshotClone[],
  same: boolean
): T[] {
  const keyOf = (entry: SnapshotClone) => (same ? entry.oid : entry.name);
  const keys = new Set(clones.map(keyOf));
  return entries.filter((entry) => !keys.has(keyOf(entry)));
}

// The columns of tables kept in both snapshots of one database whose stored type, type modifier or
// collation changed, as their attnums by their table's oid: PostgreSQL makes every constraint on
// such a column again, and a foreign key that points at it, which no constraint change tells. A
// column of a table dropped and created again is another table's (another oid), so it is not here.
// Empty across two databases, whose oids mean nothing to each other
function retypedColumns(
  before: Snapshot,
  after: Snapshot,
  same: boolean
): Map<number, Set<number>> {
  const retyped = new Map<number, Set<number>>();
  if (!same) return retyped;

  // Each kept table's columns by attnum, compared with the earlier table's
  const earlier = new Map(before.tables.map((table) => [table.oid, table]));
  for (const table of after.tables) {
    const old = earlier.get(table.oid);
    if (old === undefined) continue;
    const was = new Map(old.columns.map((column) => [column.attnum, column]));
    const attnums = new Set<number>();
    for (const column of table.columns) {
      const prior = was.get(column.attnum);
      if (
        prior !== undefined &&
        (prior.typeOid !== column.typeOid ||
          prior.typeModifier !== column.typeModifier ||
          prior.collationOid !== column.collationOid)
      ) {
        attnums.add(column.attnum);
      }
    }
    if (attnums.size > 0) retyped.set(table.oid, attnums);
  }
  return retyped;
}

// The changes of a table kept in both snapshots: its name, its kind, its parent, then its columns,
// constraints and indexes
function keptChanges(
  before: SnapshotTable,
  after: SnapshotTable,
  same: boolean,
  madeAgain: Map<number, number>,
  retyped: Map<number, Set<number>>
): Change[] {
  const changes: Change[] = [];
  const to = nameOf(after);

  // 1. A new schema is a move (a new name with it, if any); a new name alone is a rename
  if (before.namespace !== after.namespace) {
    changes.push({ type: 'table-moved', before: nameOf(before), after: to });
  } else if (before.name !== after.name) {
    changes.push({ type: 'table-renamed', before: nameOf(before), after: to });
  }

  // 2. A plain table made partitioned, or the other way
  if (before.kind !== after.kind) {
    changes.push({
      type: 'table-kind-changed',
      table: to,
      tableKind: { before: before.kind, after: after.kind }
    });
  }

  // 3. Its parent: detached from one, attached to another
  changes.push(...partitionChanges(before, after, same));

  // 4. The constraints and indexes without the clones of either snapshot, which the change of
  // parent tells
  const clonedConstraints = [...before.clonedConstraints, ...after.clonedConstraints];
  const clonedIndexes = [...before.clonedIndexes, ...after.clonedIndexes];
  const constraintsBefore = withoutClones(before.constraints, clonedConstraints, same);
  const constraintsAfter = withoutClones(after.constraints, clonedConstraints, same);
  const indexesBefore = withoutClones(before.indexes, clonedIndexes, same);
  const indexesAfter = withoutClones(after.indexes, clonedIndexes, same);

  // 5. Its constraints first, as the indexes they adopt are needed to compare the indexes: the
  // oid of the index backing each constraint of the later snapshot (null for a kind no index
  // backs), told as added, renamed or made again, as a pair under two names has no addition.
  // Safe: such an index is in no later `indexes`, and a kept constraint's was in no earlier one,
  // so the only earlier index it matches is one a constraint adopted
  const constraints = diffConstraints(
    to,
    after.oid,
    constraintsBefore,
    constraintsAfter,
    same,
    retyped,
    { before: before.portable.constraints, after: after.portable.constraints }
  );
  const adopted = new Set<number>();
  for (const constraint of constraintsAfter) {
    if (constraint.backingIndexOid !== null) adopted.add(constraint.backingIndexOid);
  }

  // 6. Its columns, then its constraints, then its indexes
  return [
    ...changes,
    ...diffColumns(to, before.columns, after.columns, same, madeAgain, {
      before: before.portable.columns,
      after: after.portable.columns
    }),
    ...constraints,
    ...diffIndexes(to, indexesBefore, indexesAfter, same, adopted, {
      before: before.portable.indexes,
      after: after.portable.indexes
    })
  ];
}

/**
 * The changes between two snapshots: the enum types' first (`diffEnums`, by schema and name), then
 * the tables', ordered by the table's schema and name (its later name for a kept table, its
 * earlier for a removed one), a table's own change first (its move or rename, its kind, then its
 * place among partitions: the partition it is detached from and the one it is attached to, in
 * that order, or, for a partition of the same parent, its bounds changed), then its columns by
 * attnum, then its constraints by name, then its indexes by name. A table added or removed lists
 * no column, constraint or index changes: they come with it. The copies PostgreSQL keeps on a
 * partition of its parent's constraints and indexes (`clonedConstraints`, `clonedIndexes`) are
 * never added or removed: a copy that becomes the table's own, or the other way, is told by the
 * detach or attach alone.
 *
 * @param before - The earlier snapshot.
 * @param after - The later snapshot.
 * @param options - How the two relate.
 * @param options.sameDatabase - Whether both were read from one database, as in a replay: tables
 * are then matched by oid and columns by attnum, so a table or column renamed is told from one
 * dropped and added again, which is a removal and an addition. An enum type dropped and made again
 * under its name (`pairMadeAgain`), as Prisma does to remove a label, is then one kept type, and a
 * column moved to it has not changed its type. Otherwise tables are matched by schema and name,
 * columns by name, and nothing is renamed or moved.
 * @returns The changes; none for identical snapshots.
 */
export function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
  options: { sameDatabase: boolean }
): Change[] {
  const same = options.sameDatabase;

  // 1. The enum types made again under their name, which the enum types and the columns share
  const madeAgain = pairMadeAgain(before.enums, after.enums, same);

  // 2. The retyped columns of kept tables, which the constraints made again by them need
  const retyped = retypedColumns(before, after, same);

  // 3. The earlier tables by the key that identifies a table across the two snapshots; a schema
  // name holds no NUL, so the joined key is unambiguous
  const keyOf = (table: SnapshotTable) =>
    same ? String(table.oid) : `${table.namespace}\u0000${table.name}`;
  const earlier = new Map(before.tables.map((table) => [keyOf(table), table]));

  // 4. Each later table: added, or matched with its earlier self
  const groups: Group[] = [];
  const kept = new Set<string>();
  for (const table of after.tables) {
    const old = earlier.get(keyOf(table));
    const at = { namespace: table.namespace, name: table.name, phase: 1 };
    // A table with no earlier self is added
    if (old === undefined) {
      const added: Change = {
        type: 'table-added',
        table: nameOf(table),
        tableKind: table.kind,
        ...parentField(table)
      };
      groups.push({ ...at, changes: [added] });
      continue;
    }
    // Matched by key: it is kept, and its own changes and its columns are compared
    kept.add(keyOf(table));
    groups.push({ ...at, changes: keptChanges(old, table, same, madeAgain, retyped) });
  }

  // 5. Each earlier table no later one matched is removed
  for (const table of before.tables) {
    if (kept.has(keyOf(table))) continue;
    const removed: Change = {
      type: 'table-removed',
      table: nameOf(table),
      tableKind: table.kind,
      ...parentField(table)
    };
    groups.push({ namespace: table.namespace, name: table.name, phase: 0, changes: [removed] });
  }

  // 6. In schema, then name order, removed before kept on a tie
  groups.sort(
    (a, b) => byBytes(a.namespace, b.namespace) || byBytes(a.name, b.name) || a.phase - b.phase
  );
  const tableChanges = groups.flatMap((group) => group.changes);

  // 7. The enum types' changes first, as a type is made before a column uses it
  return [...diffEnums(before.enums, after.enums, same, madeAgain), ...tableChanges];
}
