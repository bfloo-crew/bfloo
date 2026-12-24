// Test only: what every stack's spec shares (diff/stack-*.integration.spec.ts, one per tool):
// a stack's SQL read as text and run in a fresh database, its snapshot, a listing of what a
// database holds from the catalog and from a snapshot, the facts of its parts said as strings,
// and the whole values a diff names

import { expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from 'pg';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import type { IdentityKind, Snapshot, SnapshotTable } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from './snapshot.fixtures.ts';

/**
 * A listing of what a database holds, as sorted lists of plain strings: the same words whether
 * they come from the catalog (`catalogListing`) or from a snapshot (`listingOf`).
 */
export interface Listing {
  /** The tables, as `schema.table`. */
  tables: string[];
  /** The columns, as `schema.table.column #n`, `n` counting from 1 in the table's order. */
  columns: string[];
  /** The constraints, as `schema.table.name kind`. */
  constraints: string[];
  /** The indexes that back no constraint, as `schema.table.name`. */
  indexes: string[];
  /** The enum types, as `schema.name(label, label)`, the labels in their order. */
  enums: string[];
}

// The tables of the catalog's own listing, outside PostgreSQL's own schemas, with their schema
const TABLES_QUERY = `SELECT table_schema AS schema, table_name AS "table"
  FROM information_schema.tables
  WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')`;

// The columns of those tables, numbered from 1 in the order of their position
const COLUMNS_QUERY = `SELECT c.table_schema AS schema, c.table_name AS "table", c.column_name AS name,
    row_number() OVER (PARTITION BY c.table_schema, c.table_name ORDER BY c.ordinal_position) AS place
  FROM information_schema.columns c
  JOIN information_schema.tables t USING (table_schema, table_name)
  WHERE t.table_type = 'BASE TABLE' AND c.table_schema NOT IN ('pg_catalog', 'information_schema')`;

// The constraints of those tables with their kind in the snapshot's words. A NOT NULL, which
// PostgreSQL 18 keeps as a constraint of kind n, is a column's property in the snapshot on every
// major, so the listing leaves it out as the snapshot does (as of 2026-11-25).
const CONSTRAINTS_QUERY = `SELECT n.nspname AS schema, r.relname AS "table", c.conname AS name,
    CASE c.contype WHEN 'p' THEN 'primary-key' WHEN 'u' THEN 'unique' WHEN 'f' THEN 'foreign-key'
      WHEN 'c' THEN 'check' WHEN 'x' THEN 'exclusion' END AS kind
  FROM pg_constraint c
  JOIN pg_class r ON r.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = r.relnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND c.contype <> 'n'`;

// The indexes no constraint backs: one named like a primary key, unique or exclusion constraint
// of its table is that constraint's
const INDEXES_QUERY = `SELECT i.schemaname AS schema, i.tablename AS "table", i.indexname AS name
  FROM pg_indexes i
  WHERE i.schemaname NOT IN ('pg_catalog', 'information_schema')
    AND NOT EXISTS (
      SELECT 1 FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE c.conname = i.indexname AND n.nspname = i.schemaname AND c.contype IN ('p', 'u', 'x')
    )`;

// The enum types with their labels in their order, as one array each
const ENUMS_QUERY = `SELECT n.nspname AS schema, t.typname AS name,
    array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  JOIN pg_enum e ON e.enumtypid = t.oid
  WHERE t.typtype = 'e' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  GROUP BY n.nspname, t.typname`;

// One row of the catalog queries: the table it belongs to and the rest of its words
interface Row {
  schema: string;
  table: string;
  name: string;
  place: string;
  kind: string;
  labels: string[];
}

/**
 * Reads a stack's SQL file as text.
 *
 * @param stack - The stack's folder under `src/test/stacks`, such as `prisma`.
 * @param file - The file's name in it, such as `base.sql`.
 * @returns The file's text, to run as one query.
 */
export function stackSql(stack: string, file: string): string {
  return readFileSync(join(import.meta.dir, 'stacks', stack, file), 'utf8');
}

/**
 * Lists what a database holds, from the catalog, with queries of its own that share nothing with
 * the snapshot's.
 *
 * @param sql - An open connection to the database.
 * @param leftOut - The tables a snapshot leaves out, as `schema.table`; nothing of them is listed.
 * @returns The listing, every list sorted.
 */
export async function catalogListing(sql: Client, leftOut: string[]): Promise<Listing> {
  // 1. Each query's rows, without the tables left out
  const kept = async (query: string) => {
    const { rows } = await sql.query<Row>(query);
    return rows.filter((row) => !leftOut.includes(`${row.schema}.${row.table}`));
  };

  // 2. The words of each list
  const tables = (await kept(TABLES_QUERY)).map((r) => `${r.schema}.${r.table}`);
  const columns = (await kept(COLUMNS_QUERY)).map(
    (r) => `${r.schema}.${r.table}.${r.name} #${r.place}`
  );
  const constraints = (await kept(CONSTRAINTS_QUERY)).map(
    (r) => `${r.schema}.${r.table}.${r.name} ${r.kind}`
  );
  const indexes = (await kept(INDEXES_QUERY)).map((r) => `${r.schema}.${r.table}.${r.name}`);
  const { rows: enumRows } = await sql.query<Row>(ENUMS_QUERY);
  const enums = enumRows.map((r) => `${r.schema}.${r.name}(${r.labels.join(', ')})`);

  // 3. Every list sorted
  return {
    tables: tables.sort(),
    columns: columns.sort(),
    constraints: constraints.sort(),
    indexes: indexes.sort(),
    enums: enums.sort()
  };
}

/**
 * Lists what a snapshot holds, in the words of `catalogListing`.
 *
 * @param snapshot - The snapshot to list.
 * @returns The listing, every list sorted.
 */
export function listingOf(snapshot: Snapshot): Listing {
  // 1. Each table's words, from its place and its parts
  const named = snapshot.tables.map((t) => ({ t, at: `${t.namespace}.${t.name}` }));

  // 2. Every list sorted
  return {
    tables: named.map(({ at }) => at).sort(),
    columns: named
      .flatMap(({ t, at }) => t.columns.map((c, i) => `${at}.${c.name} #${i + 1}`))
      .sort(),
    constraints: named
      .flatMap(({ t, at }) => t.constraints.map((c) => `${at}.${c.name} ${c.kind}`))
      .sort(),
    indexes: named.flatMap(({ t, at }) => t.indexes.map((i) => `${at}.${i.name}`)).sort(),
    enums: snapshot.enums
      .map((e) => `${e.namespace}.${e.name}(${e.labels.map((l) => l.label).join(', ')})`)
      .sort()
  };
}

/**
 * Reads the snapshot of a test's database as the CLI reads it.
 *
 * @param connection - The test's database, from `freshDatabase`.
 * @returns The snapshot.
 * @throws {Error} When the database cannot be read, with the problem in plain words, so the test fails.
 */
export async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  // 1. The read, as the CLI makes it
  const read = await readSnapshotOfEverySchema(settingsOf(connection));

  // 2. A problem fails the test; a snapshot is the answer
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

/**
 * Makes a fresh database and runs a stack's files in it, in order.
 *
 * @param stack - The stack's folder under `src/test/stacks`, such as `prisma`.
 * @param files - The files to run, such as `base.sql` and `migration.sql`; each runs as one query,
 *   as the tool sends a file.
 * @returns The fresh database, from `freshDatabase`, with its connection and open client.
 */
export async function databaseWith(stack: string, ...files: string[]) {
  // 1. The empty database
  const database = await freshDatabase();

  // 2. Each file's whole text as one query, in order
  for (const file of files) {
    await database.sql.query(stackSql(stack, file));
  }
  return database;
}

/**
 * Says the stable facts of the things a snapshot holds, by name.
 *
 * @param snapshot - The snapshot to read.
 * @param names - The things, each as `schema.table.item`.
 * @param say - Says one thing's facts from its table and its name in the table (`columnFact`,
 *   `constraintFact` and the other facts helpers here); `undefined` for an item the table lacks.
 * @returns Each name with its facts, or `'missing'` when the snapshot lacks the table or the item.
 */
export function factsOf(
  snapshot: Snapshot,
  names: string[],
  say: (table: SnapshotTable, item: string) => string | undefined
) {
  return Object.fromEntries(
    names.map((name) => {
      const [namespace, table, item] = name.split('.');
      const found = snapshot.tables.find((t) => t.namespace === namespace && t.name === table);
      return [name, (found && item !== undefined ? say(found, item) : undefined) ?? 'missing'];
    })
  );
}

/**
 * Says a column's facts, for `factsOf`.
 *
 * @param table - The column's table.
 * @param item - The column's name.
 * @returns `type | notNull | default | identity | generated | collation`, or `undefined` for no
 *   such column.
 */
export function columnFact(table: SnapshotTable, item: string) {
  const c = table.columns.find((column) => column.name === item);
  return (
    c && `${c.type} | ${c.notNull} | ${c.default} | ${c.identity} | ${c.generated} | ${c.collation}`
  );
}

/**
 * Says a constraint's facts, for `factsOf`.
 *
 * @param table - The constraint's table.
 * @param item - The constraint's name.
 * @returns `kind | columns | referenced table | referenced columns | on update | on delete |
 *   definition`, the foreign key's parts being `null` for another kind; `undefined` for no such
 *   constraint.
 */
export function constraintFact(table: SnapshotTable, item: string) {
  const c = table.constraints.find((constraint) => constraint.name === item);
  const to = c?.references;
  return (
    c &&
    `${c.kind} | ${c.columns} | ${to ? `${to.namespace}.${to.name}` : null} | ${to ? to.columns : null} | ${to ? to.onUpdate : null} | ${to ? to.onDelete : null} | ${c.definition}`
  );
}

/**
 * Says a constraint's flags, for `factsOf`: what `constraintFact` leaves out.
 *
 * @param table - The constraint's table.
 * @param item - The constraint's name.
 * @returns `deferrable | deferred | validated | match`, the match being `null` for a constraint
 *   that is not a foreign key; `undefined` for no such constraint.
 */
export function constraintFlagsFact(table: SnapshotTable, item: string) {
  const c = table.constraints.find((constraint) => constraint.name === item);
  return c && `${c.deferrable} | ${c.deferred} | ${c.validated} | ${c.references?.match ?? null}`;
}

/**
 * Says an index's facts, for `factsOf`.
 *
 * @param table - The index's table.
 * @param item - The index's name.
 * @returns `unique | method | columns | definition`, a column being 0 for an expression;
 *   `undefined` for no such index.
 */
export function indexFact(table: SnapshotTable, item: string) {
  const i = table.indexes.find((index) => index.name === item);
  return i && `${i.unique} | ${i.method} | ${i.columns} | ${i.definition}`;
}

/**
 * Says what an index carries besides its key, for `factsOf`: what `indexFact` leaves out.
 *
 * @param table - The index's table.
 * @param item - The index's name.
 * @returns `includes | nullsNotDistinct`, the included columns being empty for none; `undefined`
 *   for no such index.
 */
export function indexFlagsFact(table: SnapshotTable, item: string) {
  const i = table.indexes.find((index) => index.name === item);
  return i && `${i.includes} | ${i.nullsNotDistinct}`;
}

/**
 * Says an index's stored forms, for `factsOf`.
 *
 * @param table - The index's table.
 * @param item - The index's name.
 * @returns `expressions | WHERE condition`, both as stored and `null` for none; `undefined` for
 *   no such index.
 */
export function storedIndexFact(table: SnapshotTable, item: string) {
  const i = table.indexes.find((index) => index.name === item);
  return i && `${i.expressionsStored} | ${i.predicateStored}`;
}

/**
 * Says a constraint's stored form and whether an index backs it, for `factsOf`.
 *
 * @param table - The constraint's table.
 * @param item - The constraint's name.
 * @returns `check's stored expression | backing index`, the index being `'an index'` or `'none'`;
 *   `undefined` for no such constraint.
 */
export function storedConstraintFact(table: SnapshotTable, item: string) {
  const c = table.constraints.find((constraint) => constraint.name === item);
  return c && `${c.checkStored} | ${c.backingIndexOid === null ? 'none' : 'an index'}`;
}

/**
 * Lists the labels of the enum types of a snapshot.
 *
 * @param snapshot - The snapshot to read.
 * @returns Each enum type's `schema.name` with its labels in order.
 */
export function enumLabels(snapshot: Snapshot) {
  return Object.fromEntries(
    snapshot.enums.map((e) => [`${e.namespace}.${e.name}`, e.labels.map((l) => l.label)])
  );
}

/**
 * Matches any oid or table oid, which differs from one run's database to the next. Typed by
 * `expect`, so it stands in any field of an expected value.
 */
export const OID = expect.any(Number);

/**
 * The fields of a column that a whole column is built from: the four every column has, the two
 * that name its type, and the ones a plain column leaves at their default.
 */
export interface WholeColumnFields {
  /** The column's number in its table. */
  attnum: number;
  /** The column's name. */
  name: string;
  /** The type as `format_type` writes it. */
  type: string;
  /** Whether the column refuses null. */
  notNull: boolean;
  /** The type's oid: a number, or a matcher (`OID`) for a type the stack made. */
  typeOid: unknown;
  /** The collation's oid: 0 for a type with none, 100 for the default collation's. */
  collationOid: number;
  /** The printed default; `null` when left out. */
  default?: string | null;
  /** The stored default; `null` when left out. A matcher where it holds an oid. */
  defaultStored?: unknown;
  /** How it is an identity column; `null` when left out. */
  identity?: IdentityKind | null;
  /** The printed expression of a generated column; `null` when left out. */
  generated?: string | null;
  /** The stored expression of a generated column; `null` when left out. */
  generatedStored?: unknown;
  /** The printed collation, where it differs from the type's; `null` when left out. */
  collation?: string | null;
  /** The types under the column's domain; `null` when left out. */
  typeOver?: string | null;
  /** The type's modifier; -1 when left out. */
  typeModifier?: number;
}

/**
 * Builds a column as the snapshot holds it, with every field. What `column` leaves out is a
 * plain column's: no default, identity, generation or collation, no length modifier, and a NOT
 * NULL that is validated; a generated column it builds is a stored one.
 *
 * @param column - The fields that differ from a plain column's.
 * @returns The whole column, to compare with `toEqual`.
 */
export function wholeColumn(column: WholeColumnFields) {
  return {
    ...column,
    notNullValidated: true,
    default: column.default ?? null,
    identity: column.identity ?? null,
    generated: column.generated ?? null,
    generatedKind: column.generated === undefined || column.generated === null ? null : 'stored',
    collation: column.collation ?? null,
    typeOver: column.typeOver ?? null,
    typeModifier: column.typeModifier ?? -1,
    defaultStored: column.defaultStored ?? null,
    generatedStored: column.generatedStored ?? null
  };
}

/**
 * Builds a column of the type `text` whole, with the default collation.
 *
 * @param attnum - The column's number in its table.
 * @param name - The column's name.
 * @param notNull - Whether the column refuses null.
 * @param more - The fields that differ from a plain column's, such as `default`.
 * @returns The whole column, as `wholeColumn` builds it.
 */
export function wholeTextColumn(
  attnum: number,
  name: string,
  notNull: boolean,
  more: Pick<
    WholeColumnFields,
    'default' | 'defaultStored' | 'identity' | 'generated' | 'generatedStored' | 'collation'
  > = {}
) {
  return wholeColumn({
    ...more,
    attnum,
    name,
    type: 'text',
    notNull,
    typeOid: 25,
    collationOid: 100
  });
}

/**
 * Builds a foreign key as the snapshot holds it, with every field. What `key` leaves out is a
 * plain key's: not deferrable, not deferred, validated, enforced, a simple match. The names of its
 * columns (`columnNames`, `toColumnNames`, `onDeleteColumnNames`) are held by the snapshot's own
 * specs, so a stack's spec gives them only where it cares, and any list stands for them else.
 *
 * @param key -The key's words and the fields that differ from a plain key's.
 * @returns The whole foreign key, to compare with `toEqual`.
 */
export function wholeForeignKey(key: {
  name: string;
  definition: string;
  columns: number[];
  columnNames?: string[];
  to: { namespace: string; name: string };
  toColumns: number[];
  toColumnNames?: string[];
  onUpdate: string;
  onDelete: string;
  onDeleteColumns?: number[];
  onDeleteColumnNames?: string[];
  deferrable?: boolean;
  deferred?: boolean;
  validated?: boolean;
  match?: string;
}) {
  return {
    oid: OID,
    name: key.name,
    kind: 'foreign-key',
    definition: key.definition,
    columns: key.columns,
    columnNames: key.columnNames ?? expect.any(Array),
    deferrable: key.deferrable ?? false,
    deferred: key.deferred ?? false,
    validated: key.validated ?? true,
    enforced: true,
    references: {
      tableOid: OID,
      namespace: key.to.namespace,
      name: key.to.name,
      columns: key.toColumns,
      columnNames: key.toColumnNames ?? expect.any(Array),
      onUpdate: key.onUpdate,
      onDelete: key.onDelete,
      onDeleteColumns: key.onDeleteColumns ?? [],
      onDeleteColumnNames: key.onDeleteColumnNames ?? expect.any(Array),
      match: key.match ?? 'simple'
    },
    checkStored: null,
    noInherit: false,
    backingIndexOid: null,
    backingStored: null
  };
}

/**
 * Builds an index as the snapshot holds it, with every field. What `index` leaves out is a plain
 * btree index's: no included columns, expression, condition or options, nulls distinct, valid. The
 * names of its columns (`keyNames`, `includeNames`) are held by the snapshot's own specs, so a
 * stack's spec gives them only where it cares, and any list stands for them else.
 *
 * @param index -The index's words and the fields that differ from a plain index's.
 * @returns The whole index, to compare with `toEqual`.
 */
export function wholeIndex(index: {
  name: string;
  definition: string;
  unique: boolean;
  columns: number[];
  keyNames?: string[];
  method?: string;
  includes?: number[];
  includeNames?: string[];
  expressionsStored?: unknown;
  predicateStored?: unknown;
  nullsNotDistinct?: boolean;
  valid?: boolean;
  options?: string[] | null;
}) {
  return {
    oid: OID,
    name: index.name,
    definition: index.definition,
    method: index.method ?? 'btree',
    unique: index.unique,
    columns: index.columns,
    keyNames: index.keyNames ?? expect.any(Array),
    includes: index.includes ?? [],
    includeNames: index.includeNames ?? expect.any(Array),
    expressionsStored: index.expressionsStored ?? null,
    predicateStored: index.predicateStored ?? null,
    nullsNotDistinct: index.nullsNotDistinct ?? false,
    valid: index.valid ?? true,
    options: index.options ?? null
  };
}

/**
 * Builds a constraint that is not a foreign key as the snapshot holds it, with every field. What
 * `constraint` leaves out is a plain one's: not deferrable, not deferred, validated, enforced, no
 * stored check, not NO INHERIT, and a backing index (`OID`) for a primary key, unique or exclusion
 * constraint. The names of its columns (`columnNames`) are held by the snapshot's own specs, so a
 * stack's spec gives them only where it cares, and any list stands for them else.
 *
 * @param constraint -The constraint's words and the fields that differ from a plain one's.
 * @returns The whole constraint, to compare with `toEqual`.
 */
export function wholeConstraint(constraint: {
  name: string;
  kind: 'primary-key' | 'unique' | 'check' | 'exclusion';
  definition: string;
  columns: number[];
  columnNames?: string[];
  deferrable?: boolean;
  deferred?: boolean;
  validated?: boolean;
  checkStored?: unknown;
  noInherit?: boolean;
  backingIndexOid?: unknown;
  backingStored?: unknown;
}) {
  return {
    oid: OID,
    name: constraint.name,
    kind: constraint.kind,
    definition: constraint.definition,
    columns: constraint.columns,
    columnNames: constraint.columnNames ?? expect.any(Array),
    deferrable: constraint.deferrable ?? false,
    deferred: constraint.deferred ?? false,
    validated: constraint.validated ?? true,
    enforced: true,
    references: null,
    checkStored: constraint.checkStored ?? null,
    noInherit: constraint.noInherit ?? false,
    backingIndexOid: constraint.backingIndexOid ?? (constraint.kind === 'check' ? null : OID),
    backingStored:
      constraint.backingStored ??
      (constraint.kind === 'check' ? null : { includes: [], expressions: null, predicate: null })
  };
}
