// The forms of each column, constraint and index a comparison across two databases reads, read
// under a path that names the schemas of extensions (`readPortableForms`)

import type { Client } from 'pg';

import {
  PORTABLE_COLUMNS,
  PORTABLE_CONSTRAINTS,
  PORTABLE_INDEXES,
  PORTABLE_PATH,
  type PortableColumnRow,
  type PortableConstraintRow,
  type PortableIndexRow
} from './catalog.ts';
import { PINNED_SEARCH_PATH } from './constants.ts';
import { byBytes } from './order.ts';
import type { ExtensionType, PortableColumn, PortableConstraint, PortableIndex } from './types.ts';

/** The portable forms of the columns, constraints and indexes, each by its table's `oid`. */
export interface PortableByTable {
  /** Every covered table's column forms, in `attnum` order. */
  columns: Map<number, PortableColumn[]>;
  /** Every covered table's constraint forms, in the order of `SnapshotTable.constraints`. */
  constraints: Map<number, PortableConstraint[]>;
  /** Every covered table's index forms, in the order of `SnapshotTable.indexes`. */
  indexes: Map<number, PortableIndex[]>;
}

// The extension that made a portable row's type, with the type without its schema; the query sets
// both or neither, so one without the other is a bug
function extensionTypeOf(row: PortableColumnRow): ExtensionType | null {
  if (row.type_extension === null && row.type_without_schema === null) return null;
  if (row.type_extension === null || row.type_without_schema === null) {
    throw new Error(`The type of column '${row.name}' has its extension or its name alone.`);
  }
  return { extension: row.type_extension, type: row.type_without_schema };
}

// The names a portable row depends on, in byte order, never the server's collation, and without
// duplicates (two dependencies named alike)
function usesSorted(uses: string[]): string[] {
  return [...new Set(uses)].sort(byBytes);
}

// A portable column row as the snapshot holds it
function portableColumnOf(row: PortableColumnRow): PortableColumn {
  return {
    name: row.name,
    extensionType: extensionTypeOf(row),
    default: row.default,
    generated: row.generated,
    uses: usesSorted(row.uses)
  };
}

// A portable constraint row as the snapshot holds it
function portableConstraintOf(row: PortableConstraintRow): PortableConstraint {
  return { name: row.name, definition: row.definition, uses: usesSorted(row.uses) };
}

// A portable index row as the snapshot holds it
function portableIndexOf(row: PortableIndexRow): PortableIndex {
  return { name: row.name, definition: row.definition, uses: usesSorted(row.uses) };
}

// The rows grouped by their table's oid, each group in the order the query gave
function groupByTable<Row extends { table_oid: number }, Form>(
  rows: Row[],
  formOf: (row: Row) => Form
): Map<number, Form[]> {
  const byTable = new Map<number, Form[]>();
  for (const row of rows) {
    const oid = Number(row.table_oid);
    const group = byTable.get(oid) ?? [];
    group.push(formOf(row));
    byTable.set(oid, group);
  }
  return byTable;
}

/**
 * Reads the portable forms of every covered column, constraint and index, grouped by table `oid`,
 * the columns in `attnum` order and the constraints and indexes in the order of `CONSTRAINTS` and
 * `INDEXES`. The `search_path` is set to the portable path ({@link PORTABLE_PATH}: `pg_catalog`,
 * the schemas given, the schemas of the database's extensions, `pg_temp`) for the three queries,
 * and put back to the pinned one ({@link PINNED_SEARCH_PATH}) after them, so what follows prints
 * as the rest of the read does (as of 2026-12-10).
 *
 * @param client - An open connection inside the snapshot's transaction, its `search_path` pinned
 * to {@link PINNED_SEARCH_PATH}.
 * @param schemas - The schemas to read, the same list the other queries of the read are given.
 * @returns The columns', constraints' and indexes' portable forms by their table's `oid`.
 * @throws {Error} When a row has its extension or its type name alone.
 * @throws {unknown} What `pg` throws when a query fails.
 */
export async function readPortableForms(
  client: Client,
  schemas: readonly string[]
): Promise<PortableByTable> {
  // 1. The portable path, then the columns, the constraints and the indexes read under it, then
  // the pinned path back
  await client.query(PORTABLE_PATH, [schemas]);
  const columns = await client.query<PortableColumnRow>(PORTABLE_COLUMNS, [schemas]);
  const constraints = await client.query<PortableConstraintRow>(PORTABLE_CONSTRAINTS, [schemas]);
  const indexes = await client.query<PortableIndexRow>(PORTABLE_INDEXES, [schemas]);
  await client.query(`SET LOCAL search_path = ${PINNED_SEARCH_PATH}`);

  // 2. Each kind of row grouped by its table
  return {
    columns: groupByTable(columns.rows, portableColumnOf),
    constraints: groupByTable(constraints.rows, portableConstraintOf),
    indexes: groupByTable(indexes.rows, portableIndexOf)
  };
}
