// The columns a diff adds with nothing to fill them: a unique key or index over only those can
// never be broken by a row already there

import type { Change, TableName } from '../diff/types.ts';

// A column as one key: its table's name and its attnum
function key(table: TableName, attnum: number): string {
  return JSON.stringify([table.namespace, table.name, attnum]);
}

/**
 * Finds the columns the diff adds without a default, an identity or a generation expression, so
 * every row already in the table holds NULL in them. It assumes the migration does not fill the
 * column before adding the key, which the diff cannot see (as of 2026-11-13).
 *
 * @param changes - The diff's changes.
 * @returns The set of those columns, to ask `isOnlyNewColumns`.
 */
export function newUnfilledColumns(changes: Change[]): Set<string> {
  const found = new Set<string>();
  for (const change of changes) {
    if (change.type !== 'column-added') continue;
    const { attnum, default: fallback, identity, generated } = change.column;
    if (fallback === null && identity === null && generated === null) {
      found.add(key(change.table, attnum));
    }
  }
  return found;
}

/**
 * Tells whether a key covers only new unfilled columns, so each row there holds NULL in all of
 * them, which a foreign key and a unique key both pass. A key over an expression (attnum 0) or
 * over no column is never covered. It assumes the migration does not fill the column before adding
 * the key, which the diff cannot see (as of 2026-11-13).
 *
 * @param unfilled - The columns from `newUnfilledColumns`.
 * @param table - The table of the key.
 * @param attnums - The attnums the key covers.
 * @returns Whether every one is a new unfilled column of the table.
 */
export function isOnlyNewColumns(
  unfilled: Set<string>,
  table: TableName,
  attnums: number[]
): boolean {
  return attnums.length > 0 && attnums.every((attnum) => unfilled.has(key(table, attnum)));
}
