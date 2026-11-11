// The changes between the columns of one table in two snapshots: which are added, removed,
// renamed, or kept with other fields

import type { SnapshotColumn } from '../snapshot/types.ts';
import { byBytes } from './order.ts';
import type { Change, ColumnFieldChanges, TableName } from './types.ts';

// A change with the place it sorts at: its column's attnum, then its column's name
interface Placed {
  attnum: number;
  name: string;
  change: Change;
}

// The fields of a column that differ between its two snapshots; empty when none does
function fieldsChanged(before: SnapshotColumn, after: SnapshotColumn): ColumnFieldChanges {
  const fields: ColumnFieldChanges = {};

  // The type and nullability change what the column can hold
  if (before.type !== after.type) fields.type = { before: before.type, after: after.type };
  if (before.notNull !== after.notNull) {
    fields.notNull = { before: before.notNull, after: after.notNull };
  }

  // The default, the identity and the generation expression change how a missing value is filled
  if (before.default !== after.default) {
    fields.default = { before: before.default, after: after.default };
  }
  if (before.identity !== after.identity) {
    fields.identity = { before: before.identity, after: after.identity };
  }
  if (before.generated !== after.generated) {
    fields.generated = { before: before.generated, after: after.generated };
  }

  // The collation changes how the column's text compares and sorts
  if (before.collation !== after.collation) {
    fields.collation = { before: before.collation, after: after.collation };
  }
  return fields;
}

/**
 * The changes between a table's columns in two snapshots, ordered by attnum and then name.
 *
 * @param table - The table, by its later name, which every change carries.
 * @param before - The table's columns in the earlier snapshot.
 * @param after - The table's columns in the later snapshot.
 * @param sameDatabase - Whether both snapshots were read from one database: columns are then
 * matched by attnum, so a renamed column is told from one dropped and added again; otherwise by
 * name, and none is renamed.
 * @returns The changes; none for identical columns.
 */
export function diffColumns(
  table: TableName,
  before: SnapshotColumn[],
  after: SnapshotColumn[],
  sameDatabase: boolean
): Change[] {
  // 1. The earlier columns by the key that identifies a column across the two snapshots
  const keyOf = (column: SnapshotColumn) => (sameDatabase ? column.attnum : column.name);
  const earlier = new Map(before.map((column) => [keyOf(column), column]));

  // 2. Each later column: added, or matched with its earlier self and renamed or changed
  const placed: Placed[] = [];
  const kept = new Set<number | string>();
  for (const column of after) {
    const old = earlier.get(keyOf(column));
    const at = { attnum: column.attnum, name: column.name };
    // A column with no earlier self is added
    if (old === undefined) {
      placed.push({ ...at, change: { type: 'column-added', table, column } });
      continue;
    }
    kept.add(keyOf(column));

    // Same key, other name: a rename
    if (old.name !== column.name) {
      const change: Change = {
        type: 'column-renamed',
        table,
        attnum: column.attnum,
        before: old.name,
        after: column.name
      };
      placed.push({ ...at, change });
    }
    // Same column, other fields: one change listing them
    const fields = fieldsChanged(old, column);
    if (Object.keys(fields).length > 0) {
      placed.push({
        ...at,
        change: { type: 'column-changed', table, column: column.name, fields }
      });
    }
  }

  // 3. Each earlier column no later one matched is removed
  for (const column of before) {
    if (kept.has(keyOf(column))) continue;
    const at = { attnum: column.attnum, name: column.name };
    placed.push({ ...at, change: { type: 'column-removed', table, column } });
  }

  // 4. In attnum order, then name order; a stable sort keeps a rename before its field changes
  placed.sort((a, b) => a.attnum - b.attnum || byBytes(a.name, b.name));
  return placed.map((item) => item.change);
}
