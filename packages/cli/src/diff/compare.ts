// The diff of two snapshots: which enum types, tables, columns, constraints and indexes were
// added, removed, renamed, moved or changed, told by PostgreSQL's ids where both snapshots came
// from one database

import type { Snapshot, SnapshotTable } from '../snapshot/types.ts';
import { diffColumns } from './columns.ts';
import { diffConstraints } from './constraints.ts';
import { diffEnums, pairMadeAgain } from './enums.ts';
import { diffIndexes } from './indexes.ts';
import { byBytes } from './order.ts';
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

// The changes of a table kept in both snapshots: its name, its kind, then its columns,
// constraints and indexes
function keptChanges(
  before: SnapshotTable,
  after: SnapshotTable,
  same: boolean,
  madeAgain: Map<number, number>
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

  // 3. Its constraints first, as the indexes they adopt are needed to compare the indexes: the
  // oid of the index backing each added constraint (null for a kind no index backs)
  const constraints = diffConstraints(to, before.constraints, after.constraints, same);
  const adopted = new Set<number>();
  for (const change of constraints) {
    if (change.type === 'constraint-added' && change.constraint.backingIndexOid !== null) {
      adopted.add(change.constraint.backingIndexOid);
    }
  }

  // 4. Its columns, then its constraints, then its indexes
  return [
    ...changes,
    ...diffColumns(to, before.columns, after.columns, same, madeAgain),
    ...constraints,
    ...diffIndexes(to, before.indexes, after.indexes, same, adopted)
  ];
}

/**
 * The changes between two snapshots: the enum types' first (`diffEnums`, by schema and name), then
 * the tables', ordered by the table's schema and name (its later name for a kept table, its
 * earlier for a removed one), a table's own change first, then its columns by attnum, then its
 * constraints by name, then its indexes by name. A table added or removed lists no column,
 * constraint or index changes: they come with it.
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

  // 2. The earlier tables by the key that identifies a table across the two snapshots; a schema
  // name holds no NUL, so the joined key is unambiguous
  const keyOf = (table: SnapshotTable) =>
    same ? String(table.oid) : `${table.namespace}\u0000${table.name}`;
  const earlier = new Map(before.tables.map((table) => [keyOf(table), table]));

  // 3. Each later table: added, or matched with its earlier self
  const groups: Group[] = [];
  const kept = new Set<string>();
  for (const table of after.tables) {
    const old = earlier.get(keyOf(table));
    const at = { namespace: table.namespace, name: table.name, phase: 1 };
    // A table with no earlier self is added
    if (old === undefined) {
      const added: Change = { type: 'table-added', table: nameOf(table), tableKind: table.kind };
      groups.push({ ...at, changes: [added] });
      continue;
    }
    // Matched by key: it is kept, and its own changes and its columns are compared
    kept.add(keyOf(table));
    groups.push({ ...at, changes: keptChanges(old, table, same, madeAgain) });
  }

  // 4. Each earlier table no later one matched is removed
  for (const table of before.tables) {
    if (kept.has(keyOf(table))) continue;
    const removed: Change = { type: 'table-removed', table: nameOf(table), tableKind: table.kind };
    groups.push({ namespace: table.namespace, name: table.name, phase: 0, changes: [removed] });
  }

  // 5. In schema, then name order, removed before kept on a tie
  groups.sort(
    (a, b) => byBytes(a.namespace, b.namespace) || byBytes(a.name, b.name) || a.phase - b.phase
  );
  const tableChanges = groups.flatMap((group) => group.changes);

  // 6. The enum types' changes first, as a type is made before a column uses it
  return [...diffEnums(before.enums, after.enums, same, madeAgain), ...tableChanges];
}
