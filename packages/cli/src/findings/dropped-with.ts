// The constraints and indexes PostgreSQL drops along with a column or table the same diff drops:
// their removals are no news next to the drop, so they tell no finding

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

// Whether any of the attnums is a dropped column of the table
function hasDropped(dropped: Dropped, table: TableName, attnums: number[]): boolean {
  return attnums.some((attnum) => dropped.columns.has(columnKey(table, attnum)));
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
 * Tells whether a change is a removal PostgreSQL makes by itself because of a drop: a constraint
 * or index over a dropped column, or a foreign key to a dropped table or to a dropped column of
 * one. An index over an expression (attnum 0), or a partial index whose predicate alone names the
 * dropped column, is not caught, so its removal is told (as of 2026-11-13). A foreign key to a
 * table renamed in the same diff, with a column of it dropped, is told too: the reference holds
 * the earlier name.
 *
 * @param change - The change.
 * @param dropped - The drops, from `droppedIn`.
 * @returns Whether the change is a constraint or index removed by a drop in the same diff.
 */
export function isDroppedWith(change: Change, dropped: Dropped): boolean {
  switch (change.type) {
    case 'constraint-removed': {
      const { columns, references } = change.constraint;
      if (hasDropped(dropped, change.table, columns)) return true;
      if (references === null) return false;
      return (
        dropped.tables.has(tableKey(references)) ||
        hasDropped(dropped, references, references.columns)
      );
    }
    case 'index-removed': {
      const { columns, includes } = change.index;
      return hasDropped(dropped, change.table, [...columns, ...includes]);
    }
    default:
      return false;
  }
}
