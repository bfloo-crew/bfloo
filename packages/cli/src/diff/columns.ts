// The changes between the columns of one table in two snapshots: which are added, removed,
// renamed, or kept with other fields

import { byBytes } from '../snapshot/order.ts';
import type { SnapshotColumn } from '../snapshot/types.ts';
import type { Change, ColumnChanged, ColumnFieldChanges, TableName } from './types.ts';

// A change with the place it sorts at: its column's attnum, then its column's name
interface Placed {
  attnum: number;
  name: string;
  change: Change;
}

// A default that only calls nextval on a sequence, as `pg_get_expr` prints it: the quoted name of
// the sequence (quotes inside it doubled) cast to regclass (as of 2026-11-12)
const NEXTVAL_DEFAULT = /^nextval\('(?:[^']|'')*'::regclass\)$/;

// Whether two defaults, printed by two databases, are the same default. A default that is only a
// nextval of a sequence prints the sequence's name, which differs between databases when a table
// was renamed (PostgreSQL keeps the sequence's name: `old_orders_id_seq` stays under `orders`),
// so any two such defaults are the same; anything else is the same when printed alike
function sameDefaultAcrossDatabases(before: string | null, after: string | null): boolean {
  if (before === after) return true;
  return (
    before !== null && after !== null && NEXTVAL_DEFAULT.test(before) && NEXTVAL_DEFAULT.test(after)
  );
}

// Whether two columns' types, printed by two databases, are the same type. A type an extension
// made prints the schema the extension sits in, which may differ between the two
// (`extensions.citext` and `public.citext`), so two such types are the same when one extension
// made both and they print alike without it. A type a person made keeps its schema, and is never
// the same as an extension's, even printed alike
function sameTypeAcrossDatabases(before: SnapshotColumn, after: SnapshotColumn): boolean {
  // 1. Two types no extension made: the same when printed alike
  if (before.extensionType === null && after.extensionType === null) {
    return before.type === after.type;
  }
  // 2. An extension's type against a person's: never the same
  if (before.extensionType === null || after.extensionType === null) return false;
  // 3. Two extensions' types: the same extension, and printed alike without the schema
  return (
    before.extensionType.extension === after.extensionType.extension &&
    before.extensionType.type === after.extensionType.type
  );
}

// The fields of a column that differ between its two snapshots; empty when none does. Whether it is
// NOT NULL, and how a generated one is held (stored or virtual), are plain values; the validity of
// its NOT NULL is compared only while it stays NOT NULL. Within one database a type and a
// collation differ by what PostgreSQL stores, and a default and a generation expression by both
// what it stores and the printed text, as the printed text alone changes when another object is
// renamed and the stored form alone when a type is cast again; across two, by the printed text,
// except that a type an extension made is compared by the extension and the type without its
// schema (`sameTypeAcrossDatabases`). The change carries the printed text either way, which is
// what a person is shown. A column moved from an enum type to the same type made again
// (`madeAgain`) has not changed its type, nor has one moved from its array type to the later's
function fieldsChanged(
  before: SnapshotColumn,
  after: SnapshotColumn,
  sameDatabase: boolean,
  madeAgain: Map<number, number>
): ColumnFieldChanges {
  const fields: ColumnFieldChanges = {};

  // The type and nullability change what the column can hold
  const typeMoved =
    before.typeOid !== after.typeOid && madeAgain.get(before.typeOid) !== after.typeOid;
  const typeDiffers = sameDatabase
    ? typeMoved || before.typeModifier !== after.typeModifier
    : !sameTypeAcrossDatabases(before, after);
  if (typeDiffers) fields.type = { before: before.type, after: after.type };
  if (before.notNull !== after.notNull) {
    fields.notNull = { before: before.notNull, after: after.notNull };
  }
  // Its validity counts only while the column stays NOT NULL: a NOT NULL added or dropped carries
  // its validity as a fact of that change (`notNullNotValid`), never as a second change beside it
  if (before.notNull && after.notNull && before.notNullValidated !== after.notNullValidated) {
    fields.notNullValidated = { before: before.notNullValidated, after: after.notNullValidated };
  }

  // The default, the identity and the generation expression change how a missing value is filled
  // (Within one database a change must also show in the printed text: ALTER COLUMN TYPE
  // re-parses a default and may store it anew, e.g. with other collation ids, printing the same)
  const defaultDiffers = sameDatabase
    ? before.defaultStored !== after.defaultStored && before.default !== after.default
    : !sameDefaultAcrossDatabases(before.default, after.default);
  if (defaultDiffers) fields.default = { before: before.default, after: after.default };
  if (before.identity !== after.identity) {
    fields.identity = { before: before.identity, after: after.identity };
  }
  const generatedDiffers = sameDatabase
    ? before.generatedStored !== after.generatedStored && before.generated !== after.generated
    : before.generated !== after.generated;
  if (generatedDiffers) fields.generated = { before: before.generated, after: after.generated };
  // Whether a generated column is stored or virtual, a plain value in both databases
  if (before.generatedKind !== after.generatedKind) {
    fields.generatedKind = { before: before.generatedKind, after: after.generatedKind };
  }

  // The collation changes how the column's text compares and sorts
  const collationDiffers = sameDatabase
    ? before.collationOid !== after.collationOid
    : before.collation !== after.collation;
  if (collationDiffers) fields.collation = { before: before.collation, after: after.collation };
  return fields;
}

/**
 * The changes between a table's columns in two snapshots, ordered by attnum and then name.
 *
 * @param table - The table, by its later name, which every change carries.
 * @param before - The table's columns in the earlier snapshot.
 * @param after - The table's columns in the later snapshot.
 * @param sameDatabase - Whether both snapshots were read from one database: columns are then
 * matched by attnum, so a renamed column is told from one dropped and added again, and its type,
 * default, generation expression and collation compared as PostgreSQL stores them (a default and
 * an expression also have to print differently); otherwise matched by name, none is renamed, and
 * those four are compared as printed, except that two defaults which each only call `nextval` on
 * a sequence count as one, whatever the sequences are named, and two types one extension made
 * count as one when they print alike without their schemas (`SnapshotColumn.extensionType`).
 * @param madeAgain - The enum types made again under their name (`pairMadeAgain`), by the earlier
 * type's oid, and its array type's, to the later's; a column moved along one of these pairs has
 * not changed its type. Empty across two databases.
 * @returns The changes; none for identical columns.
 */
export function diffColumns(
  table: TableName,
  before: SnapshotColumn[],
  after: SnapshotColumn[],
  sameDatabase: boolean,
  madeAgain: Map<number, number>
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
    const fields = fieldsChanged(old, column, sameDatabase, madeAgain);
    if (Object.keys(fields).length > 0) {
      const changed: ColumnChanged = {
        type: 'column-changed',
        table,
        column: { name: column.name },
        fields
      };
      // A NOT NULL added NOT VALID says so, as the change's own fact
      if (fields.notNull?.after === true && !column.notNullValidated) {
        changed.notNullNotValid = true;
      }
      // A type change says whether the column is NOT NULL now, as `fields` lists only a move
      if (fields.type !== undefined) changed.notNull = column.notNull;
      // A generated column says how it is held and computed now, as `fields` lists only a move
      if (column.generatedKind !== null && column.generated !== null) {
        changed.generation = {
          kind: column.generatedKind,
          expression: column.generated,
          notNull: column.notNull
        };
      }
      placed.push({ ...at, change: changed });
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
