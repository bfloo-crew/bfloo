// A database's snapshot read from its catalogs, of the schemas it is given: in a session already
// open and read-only (`readSnapshotIn`), or from settings, on a connection opened and ended here
// (`readSnapshot`); and the schemas the database has (`readSchemasIn`) (as of 2026-11-28)

import type { Client } from 'pg';

import { closeConnection } from '@bfloo/database/connection/close';
import { PINNED_SEARCH_PATH } from '@bfloo/database/connection/constants';
import { explain, type Failure } from '@bfloo/database/connection/explain';
import { openConnection } from '@bfloo/database/connection/open';
import { majorOfVersionNumber, readOnly } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';

import { readByteOrder } from './byte-order.ts';
import {
  CLONED_CONSTRAINTS,
  CLONED_INDEXES,
  type ColumnRow,
  COLUMNS,
  type ConstraintRow,
  CONSTRAINTS,
  type EnumRow,
  ENUMS,
  INDEXES,
  type IndexRow,
  type ReferenceRow,
  REFERENCES,
  type SchemaRow,
  SCHEMAS,
  type TableRow,
  TABLES
} from './catalog.ts';
import { OWN_SCHEMAS, PRINT_SETTINGS, RUN_SETTING } from './constants.ts';
import { constraintOf, constraintTreesOf } from './constraints.ts';
import { noPrints, readDisplayPrints } from './display.ts';
import { enumsOf } from './enums.ts';
import { readIdentities } from './identities.ts';
import { indexOf, indexTreesOf } from './indexes.ts';
import { leftOutWhy } from './left-out.ts';
import { readPrintedReferences } from './printed-references.ts';
import { referencesOf } from './references.ts';
import {
  partitionTreesOf,
  readExpression,
  type StoredExpression,
  type TreeReader,
  treeReaderOf
} from './trees.ts';
import type {
  ColumnTrees,
  GeneratedKind,
  IdentityKind,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex,
  SnapshotLeftOut,
  SnapshotParent,
  SnapshotTable,
  StoredTrees
} from './types.ts';

// The identity kind a column's row names; the query writes only these two words or null
function identityOf(word: string | null): IdentityKind | null {
  return word === 'always' || word === 'by default' ? word : null;
}

// The generation kind a column's row names; the query writes only these two words or null
function generatedKindOf(word: string | null): GeneratedKind | null {
  return word === 'stored' || word === 'virtual' ? word : null;
}

// A column row as the snapshot holds it, its number converted explicitly as pg may type it, with
// its default's and its generation expression's stored trees as they were read
function columnOf(
  row: ColumnRow,
  defaultTree: StoredExpression | null,
  generatedTree: StoredExpression | null
): SnapshotColumn {
  return {
    attnum: Number(row.attnum),
    name: row.name,
    type: row.type,
    typeOver: row.type_over,
    notNull: row.not_null,
    notNullValidated: row.not_null_validated,
    default: row.default,
    identity: identityOf(row.identity),
    generated: row.generated,
    generatedKind: generatedKindOf(row.generated_kind),
    collation: row.collation,
    typeOid: Number(row.type_oid),
    typeModifier: Number(row.type_modifier),
    collationOid: Number(row.collation_oid),
    defaultStored: defaultTree?.review ?? null,
    generatedStored: generatedTree?.review ?? null
  };
}

// A column's trees for a comparison across two databases, tied to the column by its name
function columnTreesOf(
  row: ColumnRow,
  defaultTree: StoredExpression | null,
  generatedTree: StoredExpression | null
): ColumnTrees {
  return {
    name: row.name,
    default: defaultTree?.tree ?? null,
    generated: generatedTree?.tree ?? null
  };
}

// The rows of a query grouped by their table's oid, each group in the order the query gave
function groupByTable<Row extends { table_oid: number }>(rows: readonly Row[]): Map<number, Row[]> {
  const groups = new Map<number, Row[]>();
  for (const row of rows) {
    const oid = Number(row.table_oid);
    const group = groups.get(oid) ?? [];
    group.push(row);
    groups.set(oid, group);
  }
  return groups;
}

// The stored expressions of a constraint's row, each read once: its check's, then those and the
// condition of the index that backs it
function constraintExpressions(
  row: ConstraintRow,
  reader: TreeReader
): [
  check: StoredExpression | null,
  backingExpressions: StoredExpression | null,
  backingPredicate: StoredExpression | null
] {
  return [
    readExpression(row.check_tree, reader),
    readExpression(row.backing_expressions_tree, reader),
    readExpression(row.backing_predicate_tree, reader)
  ];
}

// What a table keeps of its columns, constraints and indexes, from their rows: the entities, and
// the stored trees of each read once, so the form `review` compares and the tree for a
// comparison across two databases come from one parse
function contentsOf(
  columnRows: readonly ColumnRow[],
  constraintRows: readonly ConstraintRow[],
  indexRows: readonly IndexRow[],
  reader: TreeReader
): {
  columns: SnapshotColumn[];
  constraints: SnapshotConstraint[];
  indexes: SnapshotIndex[];
  trees: Omit<StoredTrees, 'partition'>;
} {
  // 1. The columns, each with the trees of its default and its generation expression
  const columns = columnRows.map((row) => {
    const defaultTree = readExpression(row.default_tree, reader);
    const generatedTree = readExpression(row.generated_tree, reader);
    return {
      column: columnOf(row, defaultTree, generatedTree),
      trees: columnTreesOf(row, defaultTree, generatedTree)
    };
  });

  // 2. The constraints, each with its check's tree, its lists of operators and the trees of the
  // expressions and the condition of the index that backs it
  const constraints = constraintRows.map((row) => {
    const stored = constraintExpressions(row, reader);
    return { constraint: constraintOf(row, ...stored), trees: constraintTreesOf(row, ...stored) };
  });

  // 3. The indexes, each with the trees of its expressions and its condition
  const indexes = indexRows.map((row) => {
    const expressions = readExpression(row.expressions_tree, reader);
    const predicate = readExpression(row.predicate_tree, reader);
    return {
      index: indexOf(row, expressions, predicate),
      trees: indexTreesOf(row, expressions, predicate)
    };
  });
  return {
    columns: columns.map(({ column }) => column),
    constraints: constraints.map(({ constraint }) => constraint),
    indexes: indexes.map(({ index }) => index),
    trees: {
      columns: columns.map(({ trees }) => trees),
      constraints: constraints.map(({ trees }) => trees),
      indexes: indexes.map(({ trees }) => trees)
    }
  };
}

// The partitioned table a table row says it is a partition of, or null for a table that is none.
// The four parent columns come from one LEFT JOIN chain, so they are all null or all set; each is
// checked on its own only to narrow the types
function parentOf(row: TableRow): SnapshotParent | null {
  if (
    row.parent_oid === null ||
    row.parent_namespace === null ||
    row.parent_name === null ||
    row.parent_bound === null
  ) {
    return null;
  }
  return {
    oid: Number(row.parent_oid),
    namespace: row.parent_namespace,
    name: row.parent_name,
    bound: row.parent_bound
  };
}

// The clones of one table's constraints as the snapshot holds them: read as its own are, but with
// no tree kept, as a clone is never compared across two databases by what it refers to
function clonedConstraintsOf(
  rows: readonly ConstraintRow[],
  reader: TreeReader
): SnapshotConstraint[] {
  return rows.map((row) => constraintOf(row, ...constraintExpressions(row, reader)));
}

// The clones of one table's indexes as the snapshot holds them, as `clonedConstraintsOf` holds
// the constraints'
function clonedIndexesOf(rows: readonly IndexRow[], reader: TreeReader): SnapshotIndex[] {
  return rows.map((row) =>
    indexOf(
      row,
      readExpression(row.expressions_tree, reader),
      readExpression(row.predicate_tree, reader)
    )
  );
}

/**
 * Reads the schemas a database has: every one that PostgreSQL does not own and that is not bfloo's
 * own (`OWN_SCHEMAS`), empty ones included, in byte order (as of 2026-11-28). One query, every
 * name in it schema-qualified, so the answer is the same under the session's own `search_path` and
 * under the one `readSnapshotIn` pins.
 *
 * @param client - An open connection, which stays open.
 * @returns The schemas' names.
 * @throws {unknown} What `pg` throws when the query fails.
 */
export async function readSchemasIn(client: Client): Promise<string[]> {
  const rows = await client.query<SchemaRow>(SCHEMAS, [[...OWN_SCHEMAS.names], OWN_SCHEMAS.prefix]);
  return rows.rows.map((row) => row.name);
}

/**
 * Reads the snapshot of the database a session is on: plain and partitioned tables with their
 * live columns, their constraints and their indexes, the copies PostgreSQL keeps for another
 * table's constraints and indexes (told apart, not described), and the enum types, in the schemas
 * given and no others (matched by exact name), and without the built-in list every comparison
 * leaves out (`leftOutWhy`), which it records in `leftOut` (as of 2026-11-12). It also records
 * the schemas the database has (`readSchemasIn`) in `schemas`, whichever it was given, and the
 * references from the kept tables' objects onto objects in schemas not given (`REFERENCES`) in
 * `references` (as of 2026-11-28). It reads each stored expression's tree (a default, a
 * generation expression, a check, an index's expressions and condition, those of the index behind
 * a primary key, unique or exclusion constraint, a partition's bound and a partitioned table's
 * key) once, as the form `bfloo review` compares and as a parsed tree for a
 * comparison across two databases (`trees`, `readExpression`); each index's key expressions and
 * condition printed alone under the pinned path, and the functions, operators, types and
 * collations they refer to (`printed` of each index's trees and of the index behind a constraint,
 * `readPrintedReferences`, as of 2026-12-11), and each constraint's check printed and each foreign
 * key's equality types, with what they refer to (`printed` of its trees, as of 2026-12-12), which
 * a later run sends to another database; the
 * server's byte order, from a constant the server stored itself (`byteOrder`, `readByteOrder`);
 * and the names of the ids the trees, the rows and the constants hold (`identities`,
 * `readIdentities`); and the server's major version and encoding (`server`), asked with the first
 * query. Fifteen queries however many tables there are, the columns, constraints, indexes and
 * clones put with their tables here by `oid`: the twelve that ask the transaction what it is, pin
 * the session and read the tables and what they hold (as of 2026-12-11: no form for a comparison
 * across two databases is read apart from the rows, a constraint's and an index's own rows
 * holding what it compares and its printed keys), the byte order's one, the identities' first,
 * which is always sent (with no id held it asks about none), and the printed references' one,
 * also always sent. A second identities statement is made only when the first answer brought more
 * ids to light, which a constant that holds an array or a composite of registered objects does,
 * and a third only when the second's did, so the count is sixteen for a second and seventeen at
 * most (`MAX_IDENTITY_READS`); an id the last answer still leaves unnamed is a problem in
 * `identities`, never a guess. With `options.display` it reads three more, the definitions a
 * person is shown where two databases differ, under a path that leaves an extension's objects
 * bare (`display` of each table, `readDisplayPrints`, as of 2026-12-10), which puts the pinned
 * path back before the printed references are named: eighteen queries, nineteen for a second
 * identities statement and twenty at most. It writes nothing, and it requires a read-only
 * transaction that sees one moment ({@link readOnly}: repeatable read): it asks the server first, in one query, and reads nothing
 * from a session that could change data or would read each query at a different moment. It pins
 * `search_path` to `pg_catalog, pg_temp` for the transaction, so a type or a default outside
 * `pg_catalog` is written with its schema whatever the session had, and no temporary table of the
 * session stands in for a catalog; and each setting of `PRINT_SETTINGS` (time zone, date style and
 * the rest), so a definition is printed the same whatever the role, the database or the server
 * sets. It also turns JIT compilation off (`RUN_SETTING`, as of 2026-12-11), as compiling a
 * statement of the read costs far more than running it.
 *
 * What stays open: "one moment" holds for the catalog rows, not for the printed text. PostgreSQL's
 * own printing functions (`pg_get_expr`, `format_type`, `pg_get_constraintdef`,
 * `pg_get_indexdef`) read the catalog's latest state, not the transaction's, so a change another
 * session commits during the read can show in a printed definition. A concurrent `DROP` of an
 * index, a constraint or a table can also make a printing function return NULL (`pg_get_indexdef`)
 * or the read fail with the server's internal error "cache lookup failed for ..." (`XX000`). The
 * guard checks the transaction's mode (read only; repeatable read or serializable), not that no
 * DDL committed after the snapshot was taken. bfloo takes no lock on a team's tables to prevent
 * it: the gate must never make a production database wait (as of 2026-11-13).
 *
 * It reads the catalogs of PostgreSQL 15 to 18 (as of 2026-11-25) and doesn't check the version:
 * the caller does (`versionProblem`).
 *
 * @param client - An open connection, which stays open, in a read-only transaction that sees one
 * moment.
 * @param schemas - The schemas to read, by exact name: a name no schema has reads nothing, and
 * neither does one PostgreSQL owns (`information_schema` and the `pg_` prefix, `OWN_SCHEMAS`), so
 * its catalog tables are never read as a team's. There is no way to read every schema; a caller
 * that wants them all names them (`readSchemasIn`).
 * @param options - What else to read; left out: nothing more.
 * @param options.display - Whether to read the definitions a person is shown where two databases
 * differ (`SnapshotTable.display`): the gate's two snapshots that are compared across databases.
 * @returns The snapshot, its tables and its left-out tables each ordered by namespace and name.
 * @throws {Error} When the transaction can change data or reads each query at its own moment, or
 * there is none.
 * @throws {unknown} What `pg` throws when a query fails.
 */
export async function readSnapshotIn(
  client: Client,
  schemas: readonly string[],
  options: { display?: boolean } = {}
): Promise<Snapshot> {
  // 1. The transaction asked what it is, before anything else runs: read only is 'on' only inside
  // BEGIN READ ONLY, and one moment is 'repeatable read' or 'serializable', where a plain
  // transaction is 'read committed' and each query would see the database as it is then. The
  // guard runs before the search_path is pinned, so its function is named with its schema: a
  // session's own path can't put another current_setting in its place. The same statement reads
  // the server's version, whose major picks the table of nodes the stored trees are read with, and
  // its encoding, which the bytes of a text constant are read in (as of 2026-12-11)
  const mode = await client.query<{
    read_only: string;
    isolation: string;
    version: string;
    version_text: string;
    encoding: string;
  }>(
    `SELECT pg_catalog.current_setting('transaction_read_only') AS read_only,
            pg_catalog.current_setting('transaction_isolation') AS isolation,
            pg_catalog.current_setting('server_version_num') AS version,
            pg_catalog.current_setting('server_version') AS version_text,
            pg_catalog.current_setting('server_encoding') AS encoding`
  );
  const asked = mode.rows[0];
  if (asked?.read_only !== 'on') {
    throw new Error('The snapshot is read only in a transaction that can change nothing.');
  }
  if (asked.isolation !== 'repeatable read' && asked.isolation !== 'serializable') {
    throw new Error('The snapshot is read only in a transaction that sees one moment.');
  }

  // 2. The search_path pinned to pg_catalog then pg_temp, last: format_type and pg_get_expr
  // qualify a name by the session's search_path, so the role's or the server's would change what
  // is read; and PostgreSQL searches the session's temporary schema first unless the path names
  // it, so a temporary table called pg_class would stand in for the catalog
  await client.query(`SET LOCAL search_path = ${PINNED_SEARCH_PATH}`);

  // 3. Each setting that changes how a value, a name or a definition is printed pinned for the
  // transaction (PRINT_SETTINGS), as a role or a database may set any of them, and JIT compilation
  // turned off (RUN_SETTING), in the same statement
  const pins = [...PRINT_SETTINGS, RUN_SETTING];
  await client.query(
    'SELECT set_config(name, value, true) FROM unnest($1::text[], $2::text[]) AS pin(name, value)',
    [pins.map((setting) => setting.name), pins.map((setting) => setting.value)]
  );

  // 4. The schemas to read: those given but the ones PostgreSQL owns, which are never a team's
  // (bfloo's own namespace stays, as the caller may pass it to have its tables listed as left out)
  const given = schemas.filter(
    (name) => name !== 'information_schema' && !name.startsWith(OWN_SCHEMAS.prefix)
  );

  // 5. The tables, all their columns, constraints, indexes and clones, and the enum types, of the
  // schemas given, one query each
  const tables = await client.query<TableRow>(TABLES, [given]);
  const columns = await client.query<ColumnRow>(COLUMNS, [given]);
  const constraints = await client.query<ConstraintRow>(CONSTRAINTS, [given]);
  const indexes = await client.query<IndexRow>(INDEXES, [given]);
  const clonedConstraints = await client.query<ConstraintRow>(CLONED_CONSTRAINTS, [given]);
  const clonedIndexes = await client.query<IndexRow>(CLONED_INDEXES, [given]);
  const enums = await client.query<EnumRow>(ENUMS, [given]);

  // 6. The schemas the database has, which the snapshot records whichever it was given
  const schemasHad = await readSchemasIn(client);

  // 7. The references from the tables onto schemas not given
  const referencing = await client.query<ReferenceRow>(REFERENCES, [
    given,
    [...OWN_SCHEMAS.names],
    OWN_SCHEMAS.prefix
  ]);

  // 8. The definitions a person is shown where two databases differ, when asked for: read under
  // the display path, which `readDisplayPrints` puts back after
  const display = options.display === true ? await readDisplayPrints(client, given) : undefined;

  // 9. The server's byte order, which the bytes of a constant depend on, and the table of nodes
  // of its major, which the stored trees are read with
  const byteOrder = await readByteOrder(client);
  const reader = treeReaderOf(majorOfVersionNumber(Number(asked.version)));
  const server = {
    major: reader.major,
    version: asked.version_text.split(' ', 1).join(''),
    encoding: asked.encoding
  };

  // 10. The columns, the constraints, the indexes and the clones grouped by their table's oid,
  // already in attnum order and in name order
  const columnsByTable = groupByTable(columns.rows);
  const constraintsByTable = groupByTable(constraints.rows);
  const indexesByTable = groupByTable(indexes.rows);
  const clonedConstraintsByTable = groupByTable(clonedConstraints.rows);
  const clonedIndexesByTable = groupByTable(clonedIndexes.rows);

  // 11. Each table kept with its columns, constraints, indexes and clones, and the stored trees of
  // each read once, and each table left out with why, in the order the query gave (namespace,
  // then name, in byte order). A table left out has no tree read
  const kept: SnapshotTable[] = [];
  const leftOut: SnapshotLeftOut[] = [];
  for (const row of tables.rows) {
    const why = leftOutWhy(row.namespace, row.name, row.extension);
    if (why !== null) {
      leftOut.push({ namespace: row.namespace, name: row.name, ...why });
      continue;
    }
    const oid = Number(row.oid);
    const contents = contentsOf(
      columnsByTable.get(oid) ?? [],
      constraintsByTable.get(oid) ?? [],
      indexesByTable.get(oid) ?? [],
      reader
    );
    kept.push({
      oid,
      namespace: row.namespace,
      name: row.name,
      kind: row.relkind === 'p' ? 'partitioned' : 'table',
      partitionOf: parentOf(row),
      partitionKey: row.partition_key,
      columns: contents.columns,
      constraints: contents.constraints,
      indexes: contents.indexes,
      clonedConstraints: clonedConstraintsOf(clonedConstraintsByTable.get(oid) ?? [], reader),
      clonedIndexes: clonedIndexesOf(clonedIndexesByTable.get(oid) ?? [], reader),
      trees: { ...contents.trees, partition: partitionTreesOf(row, reader) },
      ...(display === undefined ? {} : { display: display.get(oid) ?? noPrints() })
    });
  }

  // 12. The names of the ids the trees, the rows and the constants hold: one statement that is
  // always sent, and a second and a third only for what the answer before brought to light
  const identities = await readIdentities(client, kept, reader.fields, byteOrder);

  // 13. What each index's printed keys and condition, and each constraint's printed check and
  // foreign key equality, refer to, named in one statement under the pinned path, which the
  // display print put back
  const printed = await readPrintedReferences(client, kept, reader.fields, byteOrder, identities);

  // 14. The references of the kept tables, named by their tables
  const references = referencesOf(
    referencing.rows,
    new Map(kept.map((table) => [table.oid, table]))
  );
  return {
    tables: printed,
    enums: enumsOf(enums.rows),
    leftOut,
    schemas: schemasHad,
    references,
    byteOrder,
    identities,
    server
  };
}

/**
 * Reads the snapshot of a database: the connection opened (`openConnection`), the snapshot read in
 * a transaction that changes nothing ({@link readOnly}), and the connection ended, whatever
 * happened. Like {@link readSnapshotIn}, which it gives the read-only transaction that function
 * requires, it reads the catalogs of PostgreSQL 15 to 18 (as of 2026-11-25) and leaves the version
 * to the caller.
 *
 * @param settings - How the database is reached (`connectionSettings`).
 * @param schemas - The schemas to read, by exact name ({@link readSnapshotIn}).
 * @param options - What else to read ({@link readSnapshotIn}); left out: nothing more.
 * @param options.display - Whether to read the definitions a person is shown where two databases
 * differ.
 * @returns The snapshot; or why it couldn't be read, in a person's words (`explain`: a
 * {@link Failure}, which `failureSentence` makes a sentence).
 */
export async function readSnapshot(
  settings: Settings,
  schemas: readonly string[],
  options: { display?: boolean } = {}
): Promise<{ snapshot: Snapshot } | { problem: Failure }> {
  // 1. The connection, or why it couldn't be opened
  const opened = await openConnection(settings);
  if ('problem' in opened) {
    return opened;
  }
  const { client } = opened;

  // 2. The snapshot, a failure said in words, and the connection ended either way
  try {
    return {
      snapshot: await readOnly(
        client,
        (session) => readSnapshotIn(session, schemas, options),
        settings.limits.query
      )
    };
  } catch (error) {
    return { problem: explain(error, settings, 'reading') };
  } finally {
    await closeConnection(client);
  }
}
