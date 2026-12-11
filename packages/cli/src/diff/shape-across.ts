// The `shape` difference of a part of a table across two databases: the part's whole definition on
// each side, as the display print gives it (as of 2026-12-11)

import type { DisplayPrints, SnapshotTable } from '../snapshot/types.ts';
import type { AcrossTables } from './same-across.ts';
import type { Difference } from './types.ts';

// The part of a table a `shape` difference is of: a column's default or generation expression by
// the column's name, a check, another constraint or an index by its name, the partitioned table's
// key, or the partition's bounds
type ShapedPart =
  | { part: 'default' | 'generated'; column: string }
  | { part: 'check' | 'constraint' | 'index'; name: string }
  | { part: 'key' | 'bound' };

// The printed fields of a table as a display print holds them: what the read gives a table when no
// display print was asked for
function plainPrints(table: SnapshotTable): DisplayPrints {
  return {
    columns: table.columns,
    constraints: table.constraints,
    indexes: table.indexes,
    partitionKey: table.partitionKey,
    bound: table.partitionOf?.bound ?? null
  };
}

// The definition of a part in a set of prints, or null when the prints hold none of it
function printOf(prints: DisplayPrints, shaped: ShapedPart): string | null {
  switch (shaped.part) {
    case 'default':
    case 'generated': {
      const column = prints.columns.find(({ name }) => name === shaped.column);
      return (shaped.part === 'default' ? column?.default : column?.generated) ?? null;
    }
    case 'check':
    case 'constraint':
      return prints.constraints.find(({ name }) => name === shaped.name)?.definition ?? null;
    case 'index':
      return prints.indexes.find(({ name }) => name === shaped.name)?.definition ?? null;
    case 'key':
      return prints.partitionKey;
    case 'bound':
      return prints.bound;
  }
}

// One side's words for a part: the display print, else the plain print, else `none`
function sideOf(table: SnapshotTable, shaped: ShapedPart): string {
  const displayed = table.display === undefined ? null : printOf(table.display, shaped);
  return displayed ?? printOf(plainPrints(table), shaped) ?? 'none';
}

/**
 * Makes the `shape` difference of a part that differs in two databases: its whole definition on
 * each side, printed for a person.
 *
 * Each side says the part as the display print holds it (`SnapshotTable.display`: an extension's
 * objects without their schema, so an extension in another schema prints alike on both sides), or
 * as the printed fields hold it when the snapshot has no display print for the part, or `none`
 * when it has no such part.
 *
 * @param tables - The table in each snapshot with its snapshot.
 * @param shaped - Which part of the table it is.
 * @returns A `shape` difference of that part, the earlier snapshot's definition as `before`.
 */
export function shapeAcross(tables: AcrossTables, shaped: ShapedPart): Difference {
  return {
    part: shaped.part,
    kind: 'shape',
    before: sideOf(tables.before.table, shaped),
    after: sideOf(tables.after.table, shaped)
  };
}
