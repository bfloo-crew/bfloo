// The forms of each column a comparison across two databases reads, read under a path that names
// the schemas of extensions (`readPortableColumns`)

import type { Client } from 'pg';

import { PORTABLE_COLUMNS, PORTABLE_PATH, type PortableColumnRow } from './catalog.ts';
import { PINNED_SEARCH_PATH } from './constants.ts';
import { byBytes } from './order.ts';
import type { ExtensionType, PortableColumn } from './types.ts';

// The extension that made a portable row's type, with the type without its schema; the query sets
// both or neither, so one without the other is a bug
function extensionTypeOf(row: PortableColumnRow): ExtensionType | null {
  if (row.type_extension === null && row.type_without_schema === null) return null;
  if (row.type_extension === null || row.type_without_schema === null) {
    throw new Error(`The type of column '${row.name}' has its extension or its name alone.`);
  }
  return { extension: row.type_extension, type: row.type_without_schema };
}

// A portable row as the snapshot holds it: its `uses` sorted in byte order, never the server's
// collation, and without duplicates
function portableOf(row: PortableColumnRow): PortableColumn {
  return {
    name: row.name,
    extensionType: extensionTypeOf(row),
    default: row.default,
    generated: row.generated,
    uses: [...new Set(row.uses)].sort(byBytes)
  };
}

/**
 * Reads the portable forms of every covered column, grouped by table `oid`, in `attnum` order. The
 * `search_path` is set to the portable path ({@link PORTABLE_PATH}: `pg_catalog`, the schemas
 * given, the schemas of the database's extensions, `pg_temp`) for the one query, and put back to
 * the pinned one ({@link PINNED_SEARCH_PATH}) after it, so what follows prints as the rest of the
 * read does (as of 2026-12-09).
 *
 * @param client - An open connection inside the snapshot's transaction, its `search_path` pinned
 * to {@link PINNED_SEARCH_PATH}.
 * @param schemas - The schemas to read, the same list the other queries of the read are given.
 * @returns The columns' portable forms by their table's `oid`.
 * @throws {Error} When a row has its extension or its type name alone.
 * @throws {unknown} What `pg` throws when a query fails.
 */
export async function readPortableColumns(
  client: Client,
  schemas: readonly string[]
): Promise<Map<number, PortableColumn[]>> {
  // The portable path, then the columns read under it, then the pinned path back
  await client.query(PORTABLE_PATH, [schemas]);
  const rows = await client.query<PortableColumnRow>(PORTABLE_COLUMNS, [schemas]);
  await client.query(`SET LOCAL search_path = ${PINNED_SEARCH_PATH}`);

  // The rows grouped by their table's oid, in the order the query gave
  const byTable = new Map<number, PortableColumn[]>();
  for (const row of rows.rows) {
    const oid = Number(row.table_oid);
    const group = byTable.get(oid) ?? [];
    group.push(portableOf(row));
    byTable.set(oid, group);
  }
  return byTable;
}
