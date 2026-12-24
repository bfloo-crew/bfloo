// The diff of two snapshots: which enum types, tables, columns, constraints and indexes were
// added, removed, renamed, moved or changed, told by PostgreSQL's ids where both snapshots came
// from one database, and by what each database names what they hold where they came from two

import { byBytes } from '../snapshot/order.ts';
import type { Snapshot, SnapshotParent, SnapshotTable } from '../snapshot/types.ts';
import { diffColumns } from './columns.ts';
import { diffConstraints } from './constraints.ts';
import { pairDomainsMadeAgain, retypedIds } from './domains-made-again.ts';
import { diffEnums, pairMadeAgain } from './enums.ts';
import { diffIndexes } from './indexes.ts';
import { samePartitionKeyAcross } from './partition-key-across.ts';
import { type AcrossTables, sameStoredAcross, type Told } from './same-across.ts';
import { shapeAcross } from './shape-across.ts';
import type { Across, AcrossProblem, Change, TableName } from './types.ts';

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

// A table's schema and name as one key, for the maps that tell a table across two databases by its
// name; a schema name holds no NUL, so the joined key is unambiguous
function nameKey(table: TableName): string {
  return `${table.namespace}\u0000${table.name}`;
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

// Whether a partition's bound is the same in the two databases: the two stored trees walked with
// each database's own names (`sameStoredAcross`), so a value of an enum, whose id differs between
// two databases, is told by its type and its label. A partition always has a bound, so a side
// whose snapshot holds none for it (`null`) is a problem, never the printed bounds standing in.
// What differs is the bound's leaves, or its whole definition on each side (`shapeAcross`)
function sameBoundAcross(across: AcrossTables): Told {
  const bound = (table: SnapshotTable) => table.trees.partition.bound ?? undefined;
  const trees = { before: bound(across.before.table), after: bound(across.after.table) };
  return sameStoredAcross('bound', null, trees, across, () =>
    shapeAcross(across, { part: 'bound' })
  );
}

// Whether a partition's bound is the same across two databases, given what each kept table's
// partition key said (`keys`, by the table's name). A parent whose key cannot be read is that
// problem, whichever of the two tables the comparison reaches first. A parent whose key differs is
// a change of its own that blocks and tells what its partitions' bounds follow from, so no bound
// under it is told: its partitions are the same here, and a bound no side can read does not stop a
// run the key's drift already blocks. Any other parent (or none the snapshots hold): the trees, as
// `sameBoundAcross` reads them
function boundsAcross(
  now: SnapshotParent,
  across: AcrossTables,
  keys: ReadonlyMap<string, Told>
): Told {
  const key = keys.get(nameKey(parentName(now)));
  if (key !== undefined) {
    if ('problem' in key) return key;
    if (!key.same) return { same: true };
  }
  return sameBoundAcross(across);
}

// A table's change of parent: detached from the one it had, then attached to the one it has;
// both, in that order, for a move between two parents. For the same parent, its bounds when they
// differ (as printed within one database, as their trees are named across two, and none across two
// under a parent whose key differs, which that change tells): one change, never also a detach and
// an attach; none when they are the same
function partitionChanges(
  before: SnapshotTable,
  after: SnapshotTable,
  across: AcrossTables | null,
  keys: ReadonlyMap<string, Told>
): Across {
  const old = before.partitionOf;
  const now = after.partitionOf;
  const table = nameOf(after);
  // A partition of the same parent on both sides: its bounds, if they changed (a table that is no
  // partition on either side falls through to no changes below)
  if (old !== null && now !== null && sameParent(old, now, across === null)) {
    // Within one database the printed bounds tell; across two, what differs in them is named
    const told: Told | null = across === null ? null : boundsAcross(now, across, keys);
    if (told !== null && 'problem' in told) return told;
    if (told === null ? old.bound === now.bound : told.same) return { changes: [] };
    return {
      changes: [
        {
          type: 'partition-bound-changed',
          table,
          parent: parentName(now),
          bound: { before: old.bound, after: now.bound },
          ...(told === null || told.same ? {} : { differences: told.differences })
        }
      ]
    };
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
  return { changes };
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
  clones: T[],
  same: boolean
): T[] {
  const keyOf = (entry: T) => (same ? entry.oid : entry.name);
  const keys = new Set(clones.map(keyOf));
  return entries.filter((entry) => !keys.has(keyOf(entry)));
}

// The entries of a table's constraints or indexes in the two snapshots that a comparison goes
// through, as the parent's change tells the rest. Within one database, a partition that left its
// parent keeps its copies as its own (the same oids), so each copy it had is an earlier entry
// whatever the later snapshot holds of it: kept, altered or dropped, as any other; a copy that is
// still a clone in the later snapshot is told by the parent, as for any partition. Otherwise, a
// table's clones are left out of both sides (`withoutClones`)
function entriesToCompare<T extends { oid: number; name: string }>(
  tables: { before: { own: T[]; clones: T[] }; after: { own: T[]; clones: T[] } },
  same: boolean,
  detached: boolean
): { before: T[]; after: T[] } {
  const { before, after } = tables;
  if (!same || !detached) {
    const clones = [...before.clones, ...after.clones];
    return {
      before: withoutClones(before.own, clones, same),
      after: withoutClones(after.own, clones, same)
    };
  }
  // An own entry that is a clone in the later snapshot is told by the parent's change, and so is
  // a copy that still is one
  const stillClones = new Set(after.clones.map((clone) => clone.oid));
  return {
    before: [...before.own, ...before.clones].filter((entry) => !stillClones.has(entry.oid)),
    after: after.own
  };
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

// The keys of no table, for a comparison within one database, which never compares them
const NO_KEYS: ReadonlyMap<string, Told> = new Map();

// A partitioned table's key as `pg_get_partkeydef` printed it. A partitioned table always has one,
// so a snapshot that holds none is a bug
function printedKey(table: SnapshotTable): string {
  if (table.partitionKey === null) {
    throw new Error(`The partitioned table ${table.namespace}.${table.name} holds no printed key.`);
  }
  return table.partitionKey;
}

// Whether each table partitioned in both snapshots is split by the same key, told once by the
// table's name (`nameKey`) and read only where both sides are partitioned: a table plain on one
// side is a change of its kind alone and its key is not read. The answers are read where a table
// is compared and where its partitions' bounds are: a key that cannot be read is that problem
// whichever of them comes first, and a key that differs is told once, by the table, while its
// partitions' bounds are left untold (`boundsAcross`)
function keysAcross(before: Snapshot, after: Snapshot): Map<string, Told> {
  // 1. The earlier tables by name
  const earlier = new Map(before.tables.map((table) => [nameKey(table), table]));

  // 2. Each later table partitioned on both sides: its key told once
  const keys = new Map<string, Told>();
  for (const table of after.tables) {
    const old = earlier.get(nameKey(table));
    if (old === undefined || old.kind !== 'partitioned' || table.kind !== 'partitioned') continue;
    keys.set(
      nameKey(table),
      samePartitionKeyAcross({
        before: { snapshot: before, table: old },
        after: { snapshot: after, table }
      })
    );
  }
  return keys;
}

// The changes of a table kept in both snapshots: its name, its kind, its partition key, its parent,
// then its columns, constraints and indexes; across two databases (`snapshots`: the two snapshots
// with the partition keys told by `keysAcross`) the problem of a key, a bound, a column, a
// constraint or an index a side could not read
function keptChanges(
  before: SnapshotTable,
  after: SnapshotTable,
  snapshots: { before: Snapshot; after: Snapshot; keys: ReadonlyMap<string, Told> } | null,
  madeAgain: Map<number, number>,
  retyped: Map<number, Set<number>>
): Across {
  const same = snapshots === null;
  const across: AcrossTables | null =
    snapshots === null
      ? null
      : {
          before: { snapshot: snapshots.before, table: before },
          after: { snapshot: snapshots.after, table: after }
        };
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

  // 3. Its partition key, across two databases only (a table plain on either side has none told,
  // so its kind is the change). Within one database the key is never compared: PostgreSQL cannot
  // change a partitioned table's key in place, so a migration that changes it drops the table and
  // makes it again, which is a table removed and one added by oid
  const key = snapshots?.keys.get(nameKey(to));
  if (key !== undefined) {
    if ('problem' in key) return key;
    if (!key.same) {
      changes.push({
        type: 'partition-key-changed',
        table: to,
        partitionKey: { before: printedKey(before), after: printedKey(after) },
        differences: key.differences
      });
    }
  }

  // 4. Its parent: detached from one, attached to another
  const parent = partitionChanges(before, after, across, snapshots?.keys ?? NO_KEYS);
  if ('problem' in parent) return parent;
  changes.push(...parent.changes);

  // 5. The constraints and indexes to compare: without the clones of either snapshot, which the
  // change of parent tells, but with the copies a partition had of its parent's when it left that
  // parent, which are its own from then on
  const detached =
    before.partitionOf !== null &&
    (after.partitionOf === null || !sameParent(before.partitionOf, after.partitionOf, same));
  const constraintsOf = entriesToCompare(
    {
      before: { own: before.constraints, clones: before.clonedConstraints },
      after: { own: after.constraints, clones: after.clonedConstraints }
    },
    same,
    detached
  );
  const indexesOf = entriesToCompare(
    {
      before: { own: before.indexes, clones: before.clonedIndexes },
      after: { own: after.indexes, clones: after.clonedIndexes }
    },
    same,
    detached
  );
  const constraintsBefore = constraintsOf.before;
  const constraintsAfter = constraintsOf.after;
  const indexesBefore = indexesOf.before;
  const indexesAfter = indexesOf.after;

  // 6. Its columns, then its constraints, then its indexes, the problem of a part a side could not
  // read being the first in that order. The constraints come before the indexes as the indexes
  // they adopt are needed to compare the indexes: the oid of the index backing each constraint of
  // the later snapshot (null for a kind no index backs), told as added, renamed or made again, as
  // a pair under two names has no addition. Safe: such an index is in no later `indexes`, and a
  // kept constraint's was in no earlier one, so the only earlier index it matches is one a
  // constraint adopted
  const columns = diffColumns(to, before.columns, after.columns, madeAgain, across);
  if ('problem' in columns) return columns;
  const constraints = diffConstraints(
    to,
    after.oid,
    constraintsBefore,
    constraintsAfter,
    across,
    retyped
  );
  if ('problem' in constraints) return constraints;
  const adopted = new Set<number>();
  for (const constraint of constraintsAfter) {
    if (constraint.backingIndexOid !== null) adopted.add(constraint.backingIndexOid);
  }
  const indexes = diffIndexes(to, indexesBefore, indexesAfter, across, adopted);
  if ('problem' in indexes) return indexes;
  return {
    changes: [...changes, ...columns.changes, ...constraints.changes, ...indexes.changes]
  };
}

// Why two snapshots read from two databases cannot be compared at all (as of 2026-12-10): their
// servers are of two majors, which read a stored tree by two tables; or they write numbers in
// memory differently, or one of them is not known, so the bytes of a constant mean something else
// in each. Undefined for two servers of one major that write numbers alike. A byte order that is
// unknown on either side is refused on purpose: a constant read in an order nobody told is a guess
function serversApart(before: Snapshot, after: Snapshot): AcrossProblem | undefined {
  if (before.server.major !== after.server.major) {
    return { kind: 'major', before: before.server.major, after: after.server.major };
  }
  const known = before.byteOrder !== 'unknown' && after.byteOrder !== 'unknown';
  if (known && before.byteOrder === after.byteOrder) return undefined;
  return { kind: 'byte-order', before: before.byteOrder, after: after.byteOrder };
}

// The changes between two snapshots, in the order `diffSnapshots` says: within one database
// (`across` false) by PostgreSQL's ids, across two (`across` true) by names, with a column's and a
// bound's stored trees walked with each database's own names. Across two, the problem of a
// part either side could not read, or of two servers that cannot be compared
function compareSnapshots(before: Snapshot, after: Snapshot, across: boolean): Across {
  const same = !across;

  // 1. Two servers that cannot be compared (two majors, two byte orders) end it before any part is
  // read
  const apart = across ? serversApart(before, after) : undefined;
  if (apart !== undefined) return { problem: apart };
  const snapshots = across ? { before, after, keys: keysAcross(before, after) } : null;

  // 2. The enum types made again under their name, which the enum types and the columns share, and
  // the domains made again under theirs, which only the columns read
  const madeAgain = pairMadeAgain(before.enums, after.enums, same);
  const typesMadeAgain = same
    ? new Map([
        ...madeAgain,
        ...pairDomainsMadeAgain(
          retypedIds(before, after),
          before.identities,
          after.identities,
          madeAgain
        )
      ])
    : madeAgain;

  // 3. The retyped columns of kept tables, which the constraints made again by them need
  const retyped = retypedColumns(before, after, same);

  // 4. The earlier tables by the key that identifies a table across the two snapshots
  const keyOf = (table: SnapshotTable) => (same ? String(table.oid) : nameKey(table));
  const earlier = new Map(before.tables.map((table) => [keyOf(table), table]));

  // 5. Each later table: added, or matched with its earlier self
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
    const own = keptChanges(old, table, snapshots, typesMadeAgain, retyped);
    if ('problem' in own) return own;
    groups.push({ ...at, changes: own.changes });
  }

  // 6. Each earlier table no later one matched is removed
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

  // 7. In schema, then name order, removed before kept on a tie
  groups.sort(
    (a, b) => byBytes(a.namespace, b.namespace) || byBytes(a.name, b.name) || a.phase - b.phase
  );
  const tableChanges = groups.flatMap((group) => group.changes);

  // 8. The enum types' changes first, as a type is made before a column uses it
  return { changes: [...diffEnums(before.enums, after.enums, same, madeAgain), ...tableChanges] };
}

/**
 * The changes between two snapshots: the enum types' first (`diffEnums`, by schema and name), then
 * the tables', ordered by the table's schema and name (its later name for a kept table, its
 * earlier for a removed one), a table's own change first (its move or rename, its kind, its
 * partition key across two databases, then its place among partitions: the partition it is
 * detached from and the one it is attached to, in that order, or, for a partition of the same
 * parent, its bounds changed), then its columns by attnum, then its constraints by name, then its
 * indexes by name. A table added or removed lists no column, constraint or index changes: they come
 * with it. The copies PostgreSQL keeps on a partition of its parent's constraints and indexes
 * (`clonedConstraints`, `clonedIndexes`) are never added or removed: a copy that becomes the
 * table's own, or the other way, is told by the detach or attach alone.
 *
 * **Within one database** (`sameDatabase: true`) tables are matched by oid and columns by attnum,
 * so a table or column renamed is told from one dropped and added again, which is a removal and an
 * addition. An enum type dropped and made again under its name (`pairMadeAgain`), as Prisma does
 * to remove a label, is then one kept type, and a column moved to it has not changed its type; nor
 * has a column moved to a domain made again under its name over the same types
 * (`pairDomainsMadeAgain`), as a migration does to remove a label from the enum type under it. The
 * result is the changes.
 *
 * **Across two databases** (`sameDatabase: false`) tables are matched by schema and name, columns
 * by name, and nothing is renamed or moved. A column's type and collation are compared by the
 * identity of each, its default and generation expression, and a partition's bound, by their
 * stored trees walked with each database's own names (`sameAcross`), so another id for one object
 * is no difference and one name for two objects is. The result is the changes, or, when a part
 * that is compared cannot be read, the problem, which the caller must stop on: it is never told
 * as the same or as different. The same holds when the two servers write numbers differently or
 * one is not known (`Snapshot.byteOrder`). The constraints and the indexes are compared by what
 * they refer to, each object named by what its own database says it is: a constraint's kind,
 * columns by name, flags, a foreign key's table, columns, actions and operators, a check's stored
 * expression, an exclusion's operators, and the method, operator classes, collations, options,
 * expressions, condition and `INCLUDE` columns of the index behind a primary key, unique or
 * exclusion constraint; an index's method, keys, operator classes, collations, key options,
 * operator class options, expressions, condition, uniqueness, `NULLS NOT DISTINCT`, `INCLUDE`
 * columns and storage options. A change carries the printed definitions, as it does within one
 * database (`ConstraintChanged`, `IndexChanged`).
 *
 * Across two databases a change also carries `differences` (as of 2026-12-11): what differs in the
 * part, one item for each, each under the part of the table it is in. A partition's bounds and a
 * partitioned table's key that print alike are told apart by what they refer to, and the change
 * holds its items though its two printed texts are one (the gate's text then says the print once,
 * `on both`).
 *
 * A partitioned table's key is compared across two databases only (`samePartitionKeyAcross`), as it
 * is the same table in both and partitioned in both: its strategy, columns by name, operator
 * classes and collations by identity and expressions by their stored trees, and a key that differs
 * is one `partition-key-changed` with both keys as printed. Within one database it is never
 * compared, as PostgreSQL cannot change it in place. When it differs, no change of its
 * partitions' bounds is told, as the key says it; a partition attached or detached still is.
 *
 * @param before - The earlier snapshot.
 * @param after - The later snapshot.
 * @param options - How the two relate.
 * @param options.sameDatabase - Whether both were read from one database, as in a replay.
 * @returns Within one database, the changes (none for identical snapshots); across two, the
 * changes or the problem.
 */
export function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
  options: { sameDatabase: true }
): Change[];
/**
 * The same comparison across two databases (the second form of {@link diffSnapshots}), which can
 * end in a problem.
 *
 * @param before - The earlier database's snapshot.
 * @param after - The later database's snapshot.
 * @param options - How the two relate: two databases.
 * @param options.sameDatabase - `false`.
 * @returns The changes, or the problem that stopped the comparison.
 */
export function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
  options: { sameDatabase: false }
): Across;
export function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
  options: { sameDatabase: boolean }
): Change[] | Across {
  const compared = compareSnapshots(before, after, !options.sameDatabase);
  if (!options.sameDatabase) return compared;
  // Within one database nothing can be unreadable: the trees are not walked, so a problem here is a
  // bug
  if ('problem' in compared) {
    throw new Error('A comparison within one database met a problem only one across two can.');
  }
  return compared.changes;
}
