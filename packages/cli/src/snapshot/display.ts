// The definitions a person is shown where two databases differ, read under a path that leaves an
// extension's objects and a covered schema's own bare (`readDisplayPrints`) (as of 2026-12-11)

import type { Client } from 'pg';

import { PINNED_SEARCH_PATH } from '@bfloo/database/connection/constants';

import { DISPLAY, DISPLAY_PATH, type DisplayRow } from './catalog.ts';
import type { DisplayPrints } from './types.ts';

/**
 * The prints of a table that has none: no column with a default, no constraint or index, no key
 * and no bound.
 *
 * @returns A new, empty set of prints.
 */
export function noPrints(): DisplayPrints {
  return { columns: [], constraints: [], indexes: [], partitionKey: null, bound: null };
}

// One row put on its table's prints: a column's default or generation expression joins the entry of
// its name, a constraint's and an index's definition is listed, a key and a bound are the table's
function placed(prints: DisplayPrints, row: DisplayRow): void {
  switch (row.kind) {
    case 'default':
    case 'generated': {
      const column = prints.columns.find(({ name }) => name === row.name);
      const entry = column ?? { name: row.name, default: null, generated: null };
      if (column === undefined) prints.columns.push(entry);
      entry[row.kind] = row.text;
      return;
    }
    case 'constraint':
      if (row.text !== null) prints.constraints.push({ name: row.name, definition: row.text });
      return;
    case 'index':
      if (row.text !== null) prints.indexes.push({ name: row.name, definition: row.text });
      return;
    case 'key':
      prints.partitionKey = row.text;
      return;
    case 'bound':
      prints.bound = row.text;
      return;
    default:
      return;
  }
}

/**
 * Reads the definitions of every covered table that a comparison across two databases may show,
 * printed under the display path ({@link DISPLAY_PATH}: `pg_catalog`, the schemas that hold an
 * extension, the covered schemas, `pg_temp`): the path set, the one statement ({@link DISPLAY}) and the pinned path
 * ({@link PINNED_SEARCH_PATH}) put back, so what follows prints as the rest of the read does.
 * Three statements however many tables there are (as of 2026-12-10).
 *
 * @param client - An open connection inside the snapshot's transaction, its `search_path` pinned
 * to {@link PINNED_SEARCH_PATH}.
 * @param schemas - The schemas to read, the same list the other queries of the read are given.
 * @returns Each covered table's prints by its `oid`; a table with none has no entry.
 * @throws {unknown} What `pg` throws when a statement fails.
 */
export async function readDisplayPrints(
  client: Client,
  schemas: readonly string[]
): Promise<Map<number, DisplayPrints>> {
  // 1. The display path, the definitions read under it, and the pinned path back
  await client.query(DISPLAY_PATH, [[...schemas]]);
  const rows = await client.query<DisplayRow>(DISPLAY, [[...schemas]]);
  await client.query(`SET LOCAL search_path = ${PINNED_SEARCH_PATH}`);

  // 2. Each row on its table's prints, in the order the statement gave
  const byTable = new Map<number, DisplayPrints>();
  for (const row of rows.rows) {
    const oid = Number(row.table_oid);
    const prints = byTable.get(oid) ?? noPrints();
    placed(prints, row);
    byTable.set(oid, prints);
  }
  return byTable;
}
