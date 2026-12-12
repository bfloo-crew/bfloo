// A table's name in the two forms the rows area needs it in: as a key that no other table shares,
// to find it by, and as a person reads it, to say it (as of 2026-12-12)

import type { TableName } from '../diff/types.ts';

/**
 * Makes a table into one key: its schema and its name as a JSON list, so no two tables share one,
 * whatever characters their names hold.
 *
 * @param table - The table, by schema and name.
 * @returns The key, for a `Map` or a `Set` of tables.
 */
export function tableKey({ namespace, name }: TableName): string {
  return JSON.stringify([namespace, name]);
}

/**
 * Writes a table as a person reads its name: `schema.table`, with nothing quoted.
 *
 * @param table - The table, by schema and name.
 * @returns The name, as the words of a line name a table (`public.orders`).
 */
export function nameOfTable({ namespace, name }: TableName): string {
  return `${namespace}.${name}`;
}
