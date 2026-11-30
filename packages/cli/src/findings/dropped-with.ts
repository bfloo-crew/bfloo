// The constraints and indexes PostgreSQL drops along with a column or table the same diff drops:
// their removals are no news next to the drop, so they tell no finding of their own: the finding of
// the drop takes them in (`dropKeyOf` and `owningDrop` pair them, as of 2026-11-30)

import type { Change, TableName } from '../diff/types.ts';

/** The columns and tables a diff drops, as keys to ask `isDroppedWith`. */
export interface Dropped {
  /** The columns dropped without a column of their name added again, by table and attnum. */
  columns: Set<string>;
  /** The tables dropped, by schema and name. */
  tables: Set<string>;
}

// A table as one key: its schema and name
function tableKey(table: TableName): string {
  return JSON.stringify([table.namespace, table.name]);
}

// A column as one key: its table and its attnum
function columnKey(table: TableName, attnum: number): string {
  return JSON.stringify([table.namespace, table.name, attnum]);
}

// The key of the first of the attnums that is a dropped column of the table; none when no one is
function firstDropped(dropped: Dropped, table: TableName, attnums: number[]): string | undefined {
  return attnums.map((attnum) => columnKey(table, attnum)).find((key) => dropped.columns.has(key));
}

/**
 * Finds the columns and tables a diff drops. A column dropped and added again under its name is
 * not one: it is a replaced column, and its keys and indexes are told with it. A removed
 * constraint or index, and the column or table it covers, come from the earlier snapshot, so
 * their attnums agree whether the two snapshots are of one database or of two.
 *
 * @param changes - The diff's changes.
 * @returns The columns and tables dropped, to ask `isDroppedWith`.
 */
export function droppedIn(changes: Change[]): Dropped {
  // 1. The names of the columns added, to tell a column replaced from one dropped
  const added = new Set<string>();
  for (const change of changes) {
    if (change.type === 'column-added') {
      added.add(JSON.stringify([change.table.namespace, change.table.name, change.column.name]));
    }
  }

  // 2. The tables and columns removed
  const dropped: Dropped = { columns: new Set(), tables: new Set() };
  for (const change of changes) {
    if (change.type === 'table-removed') dropped.tables.add(tableKey(change.table));
    if (change.type !== 'column-removed') continue;
    const name = JSON.stringify([change.table.namespace, change.table.name, change.column.name]);
    if (!added.has(name)) dropped.columns.add(columnKey(change.table, change.column.attnum));
  }
  return dropped;
}

/**
 * Finds the drop a change is made with: the key of the column or table whose drop PostgreSQL
 * makes the change for by itself. A constraint or index over a dropped column is made with that
 * column's drop (the first of its columns that is dropped); a foreign key to a dropped table, or
 * to a dropped column of one, with that drop, unless a column of its own table is dropped, which
 * is asked first. An index over an expression (attnum 0), or a partial index whose predicate
 * alone names the dropped column, is not caught, so its removal is told (as of 2026-11-13). A
 * foreign key to a table renamed in the same diff, with a column of it dropped, is told too: the
 * reference holds the earlier name.
 *
 * @param change - The change.
 * @param dropped - The drops, from `droppedIn`.
 * @returns The key of the drop, as `dropKeyOf` gives it for the change that drops; `undefined`
 * when the change is not a constraint or index removed by a drop in the same diff.
 */
export function owningDrop(change: Change, dropped: Dropped): string | undefined {
  switch (change.type) {
    case 'constraint-removed': {
      const { columns, references } = change.constraint;
      const own = firstDropped(dropped, change.table, columns);
      if (own !== undefined || references === null) return own;
      return dropped.tables.has(tableKey(references))
        ? tableKey(references)
        : firstDropped(dropped, references, references.columns);
    }
    case 'index-removed': {
      const { columns, includes } = change.index;
      return firstDropped(dropped, change.table, [...columns, ...includes]);
    }
    default:
      return undefined;
  }
}

/**
 * Tells whether a change is a removal PostgreSQL makes by itself because of a drop (`owningDrop`).
 *
 * @param change - The change.
 * @param dropped - The drops, from `droppedIn`.
 * @returns Whether the change is a constraint or index removed by a drop in the same diff.
 */
export function isDroppedWith(change: Change, dropped: Dropped): boolean {
  return owningDrop(change, dropped) !== undefined;
}

/**
 * Finds the key of the drop a change is: the dropped table of a table removed, the dropped column
 * of a column removed that no column of its name replaces. The changes `owningDrop` pairs to it
 * share the key.
 *
 * @param change - The change.
 * @param dropped - The drops, from `droppedIn`.
 * @returns The key; `undefined` for any other change, and for a column replaced.
 */
export function dropKeyOf(change: Change, dropped: Dropped): string | undefined {
  if (change.type === 'table-removed') {
    return dropped.tables.has(tableKey(change.table)) ? tableKey(change.table) : undefined;
  }
  if (change.type !== 'column-removed') return undefined;
  const key = columnKey(change.table, change.column.attnum);
  return dropped.columns.has(key) ? key : undefined;
}
