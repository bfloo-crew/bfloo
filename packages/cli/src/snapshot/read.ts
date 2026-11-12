// A database's snapshot read from its catalogs: in a session already open and read-only, as the
// replay of migrations will (as of 2026-11-12), or from settings, on a connection opened and ended
// here

import type { Client } from 'pg';

import { explain } from '../connection/explain.ts';
import { openConnection } from '../connection/open.ts';
import { readOnly } from '../connection/session.ts';
import type { Settings } from '../connection/settings.ts';
import { type Words } from '../lib/utils/words.ts';
import {
  type ColumnRow,
  COLUMNS,
  type ConstraintRow,
  CONSTRAINTS,
  type EnumRow,
  ENUMS,
  INDEXES,
  type IndexRow,
  type TableRow,
  TABLES
} from './catalog.ts';
import { constraintOf } from './constraints.ts';
import { enumsOf } from './enums.ts';
import { indexOf } from './indexes.ts';
import { leftOutWhy } from './left-out.ts';
import type {
  IdentityKind,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex,
  SnapshotLeftOut,
  SnapshotTable
} from './types.ts';

// The identity kind a column's row names; the query writes only these two words or null
function identityOf(word: string | null): IdentityKind | null {
  return word === 'always' || word === 'by default' ? word : null;
}

// A column row as the snapshot holds it, its number converted explicitly as pg may type it
function columnOf(row: ColumnRow): SnapshotColumn {
  return {
    attnum: Number(row.attnum),
    name: row.name,
    type: row.type,
    notNull: row.not_null,
    default: row.default,
    identity: identityOf(row.identity),
    generated: row.generated,
    collation: row.collation,
    typeOid: Number(row.type_oid),
    typeModifier: Number(row.type_modifier),
    collationOid: Number(row.collation_oid),
    defaultStored: row.default_stored,
    generatedStored: row.generated_stored
  };
}

/**
 * Reads the snapshot of the database a session is on: plain and partitioned tables with their
 * live columns, their constraints and their indexes, and the enum types, outside PostgreSQL's own
 * schemas, and without the built-in list every comparison leaves out (`leftOutWhy`), which it
 * records in `leftOut` (as of 2026-11-12). Five queries however many tables there are, the
 * columns, constraints and indexes put with their tables here by `oid`. It writes nothing, and it
 * requires a read-only transaction ({@link readOnly}): it asks the server first, in one query, and
 * reads nothing from a session that could change data. It pins `search_path` to `pg_catalog` for
 * the transaction, so a type or a default outside `pg_catalog` is written with its schema whatever
 * the session had. It reads PostgreSQL 16's catalogs and doesn't check the version: the caller
 * does (`versionProblem`).
 *
 * @param client - An open connection, which stays open, in a read-only transaction.
 * @returns The snapshot, its tables and its left-out tables each ordered by namespace and name.
 * @throws {Error} When the transaction can change data, or there is none: a caller's bug.
 * @throws {unknown} What `pg` throws when a query fails.
 */
export async function readSnapshotIn(client: Client): Promise<Snapshot> {
  // 1. The transaction asked whether it can change nothing, before anything else runs: 'on' only
  // inside BEGIN READ ONLY, 'off' in a plain transaction and outside any
  const mode = await client.query<{ read_only: string }>(
    "SELECT current_setting('transaction_read_only') AS read_only"
  );
  if (mode.rows[0]?.read_only !== 'on') {
    throw new Error('The snapshot is read only in a transaction that can change nothing.');
  }

  // 2. The search_path pinned to pg_catalog, always visible: format_type and pg_get_expr qualify
  // a name by the session's search_path, so the role's or the server's would change what is read
  await client.query('SET LOCAL search_path = pg_catalog');

  // 3. The tables, all their columns, constraints and indexes, and the enum types, one query each
  const tables = await client.query<TableRow>(TABLES);
  const columns = await client.query<ColumnRow>(COLUMNS);
  const constraints = await client.query<ConstraintRow>(CONSTRAINTS);
  const indexes = await client.query<IndexRow>(INDEXES);
  const enums = await client.query<EnumRow>(ENUMS);

  // 4. The columns, the constraints and the indexes grouped by their table's oid, already in
  // attnum order and in name order
  const byTable = new Map<number, SnapshotColumn[]>();
  for (const row of columns.rows) {
    const oid = Number(row.table_oid);
    const group = byTable.get(oid) ?? [];
    group.push(columnOf(row));
    byTable.set(oid, group);
  }
  const constraintsByTable = new Map<number, SnapshotConstraint[]>();
  for (const row of constraints.rows) {
    const oid = Number(row.table_oid);
    const group = constraintsByTable.get(oid) ?? [];
    group.push(constraintOf(row));
    constraintsByTable.set(oid, group);
  }
  const indexesByTable = new Map<number, SnapshotIndex[]>();
  for (const row of indexes.rows) {
    const oid = Number(row.table_oid);
    const group = indexesByTable.get(oid) ?? [];
    group.push(indexOf(row));
    indexesByTable.set(oid, group);
  }

  // 5. Each table kept with its columns, constraints and indexes, and each one left out with why,
  // in the order the query gave (namespace, then name, in byte order)
  const kept: SnapshotTable[] = [];
  const leftOut: SnapshotLeftOut[] = [];
  for (const row of tables.rows) {
    const why = leftOutWhy(row.namespace, row.name, row.extension);
    if (why !== null) {
      leftOut.push({ namespace: row.namespace, name: row.name, ...why });
      continue;
    }
    const oid = Number(row.oid);
    kept.push({
      oid,
      namespace: row.namespace,
      name: row.name,
      kind: row.relkind === 'p' ? 'partitioned' : 'table',
      columns: byTable.get(oid) ?? [],
      constraints: constraintsByTable.get(oid) ?? [],
      indexes: indexesByTable.get(oid) ?? []
    });
  }
  return { tables: kept, enums: enumsOf(enums.rows), leftOut };
}

/**
 * Reads the snapshot of a database: the connection opened (`openConnection`), the snapshot read in
 * a transaction that changes nothing ({@link readOnly}), and the connection ended, whatever
 * happened. Like {@link readSnapshotIn}, which it gives the read-only transaction that function
 * requires, it reads PostgreSQL 16's catalogs and leaves the version to the caller.
 *
 * @param settings - How the database is reached (`connectionSettings`).
 * @returns The snapshot; or why it couldn't be read, in a person's words (`explain`).
 */
export async function readSnapshot(
  settings: Settings
): Promise<{ snapshot: Snapshot } | { problem: Words }> {
  // 1. The connection, or why it couldn't be opened
  const opened = await openConnection(settings);
  if ('problem' in opened) {
    return opened;
  }
  const { client } = opened;

  // 2. The snapshot, a failure said in words, and the connection ended either way
  try {
    return { snapshot: await readOnly(client, readSnapshotIn) };
  } catch (error) {
    return { problem: explain(error, settings, 'reading') };
  } finally {
    await client.end().catch(() => {});
  }
}
