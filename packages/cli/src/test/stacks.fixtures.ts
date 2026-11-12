// Test only: what every stack's spec shares (diff/stack-prisma.integration.spec.ts): a stack's SQL
// read as text, and a listing of what a database holds, made from the catalog and from a snapshot

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from 'pg';

import type { Snapshot } from '../snapshot/types.ts';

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

// The constraints of those tables with their kind in the snapshot's words
const CONSTRAINTS_QUERY = `SELECT n.nspname AS schema, r.relname AS "table", c.conname AS name,
    CASE c.contype WHEN 'p' THEN 'primary-key' WHEN 'u' THEN 'unique' WHEN 'f' THEN 'foreign-key'
      WHEN 'c' THEN 'check' ELSE 'exclusion' END AS kind
  FROM pg_constraint c
  JOIN pg_class r ON r.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = r.relnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')`;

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
