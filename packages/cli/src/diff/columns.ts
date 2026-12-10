// The changes between the columns of one table in two snapshots: which are added, removed,
// renamed, or kept with other fields

import { byBytes } from '../snapshot/order.ts';
import type { PortableColumn, SnapshotColumn } from '../snapshot/types.ts';
import { type PortableDefinition, sameDefinitionAcrossDatabases } from './portable.ts';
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

// The portable forms of one column on each side of a comparison across two databases, matched by
// the column's name; undefined where a snapshot has none for it (a fixture's)
interface PortableSides {
  before: PortableColumn | undefined;
  after: PortableColumn | undefined;
}

// Whether two expressions of one column (its default, or its generation expression), printed by
// two databases, are the same. An extension may sit in another schema in each database, so the
// printed text alone differs (`extensions.uuid_generate_v4()` against `public.uuid_generate_v4()`)
// where nothing changed, and the portable text, printed with the schemas of extensions on the path,
// stands for it; but a person's own function or type moved to another schema prints alike in the
// portable text too, so the objects each expression uses (`uses`) must also be the same
function sameExpressionAcrossDatabases(
  field: 'default' | 'generated',
  before: SnapshotColumn,
  after: SnapshotColumn,
  portable: PortableSides
): boolean {
  // 1. No expression on one side or both: the same only when none is on either
  const printedBefore = before[field];
  const printedAfter = after[field];
  if (printedBefore === null || printedAfter === null) return printedBefore === printedAfter;

  // 2. A default that is only a nextval of a sequence prints the sequence's name, which differs
  // between databases when a table was renamed (PostgreSQL keeps the sequence's name:
  // `old_orders_id_seq` stays under `orders`), so any two such defaults are the same
  if (
    field === 'default' &&
    NEXTVAL_DEFAULT.test(printedBefore) &&
    NEXTVAL_DEFAULT.test(printedAfter)
  ) {
    return true;
  }

  // 3. The rest is the rule every printed definition follows across two databases
  return sameDefinitionAcrossDatabases(
    { before: printedBefore, after: printedAfter },
    { before: portableOf(field, portable.before), after: portableOf(field, portable.after) }
  );
}

// One expression of a column's portable form as a portable definition; undefined where the column
// has no portable form, or none for this expression
function portableOf(
  field: 'default' | 'generated',
  form: PortableColumn | undefined
): PortableDefinition | undefined {
  const text = form?.[field];
  if (form === undefined || text === null || text === undefined) return undefined;
  return { text, uses: form.uses };
}

// Whether two columns' types, printed by two databases, are the same type. A type an extension
// made prints the schema the extension sits in, which may differ between the two
// (`extensions.citext` and `public.citext`), so two such types are the same when one extension
// made both and they print alike without it. A type a person made keeps its schema, and is never
// the same as an extension's, even printed alike. With no portable form on a side (one or both: a
// snapshot built by hand), a type is the same when printed alike
function sameTypeAcrossDatabases(
  before: SnapshotColumn,
  after: SnapshotColumn,
  portable: PortableSides
): boolean {
  // 1. No portable form on a side: the same when printed alike
  if (portable.before === undefined || portable.after === undefined) {
    return before.type === after.type;
  }
  // 2. Two types no extension made: the same when printed alike
  const extensionBefore = portable.before.extensionType;
  const extensionAfter = portable.after.extensionType;
  if (extensionBefore === null && extensionAfter === null) return before.type === after.type;
  // 3. An extension's type against a person's: never the same
  if (extensionBefore === null || extensionAfter === null) return false;
  // 4. Two extensions' types: the same extension, and printed alike without the schema
  return (
    extensionBefore.extension === extensionAfter.extension &&
    extensionBefore.type === extensionAfter.type
  );
}

// The fields of a column that differ between its two snapshots; empty when none does. Whether it is
// NOT NULL, and how a generated one is held (stored or virtual), are plain values; the validity of
// its NOT NULL is compared only while it stays NOT NULL. Within one database a type and a
// collation differ by what PostgreSQL stores, and a default and a generation expression by both
// what it stores and the printed text, as the printed text alone changes when another object is
// renamed and the stored form alone when a type is cast again; across two, by the printed text,
// except that a type an extension made is compared by the extension and the type without its
// schema (`sameTypeAcrossDatabases`), and a default and a generation expression by the printed
// text or its portable form, with the objects it uses (`sameExpressionAcrossDatabases`). The change
// carries the printed text either way, which is what a person is shown, never the portable forms.
// A column moved from an enum type to the same type made again (`madeAgain`) has not changed its
// type, nor has one moved from its array type to the later's
function fieldsChanged(
  before: SnapshotColumn,
  after: SnapshotColumn,
  sameDatabase: boolean,
  madeAgain: Map<number, number>,
  portable: PortableSides
): ColumnFieldChanges {
  const fields: ColumnFieldChanges = {};

  // The type and nullability change what the column can hold
  const typeMoved =
    before.typeOid !== after.typeOid && madeAgain.get(before.typeOid) !== after.typeOid;
  const typeDiffers = sameDatabase
    ? typeMoved || before.typeModifier !== after.typeModifier
    : !sameTypeAcrossDatabases(before, after, portable);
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
    : !sameExpressionAcrossDatabases('default', before, after, portable);
  if (defaultDiffers) fields.default = { before: before.default, after: after.default };
  if (before.identity !== after.identity) {
    fields.identity = { before: before.identity, after: after.identity };
  }
  const generatedDiffers = sameDatabase
    ? before.generatedStored !== after.generatedStored && before.generated !== after.generated
    : !sameExpressionAcrossDatabases('generated', before, after, portable);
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
 * a sequence count as one, whatever the sequences are named, and, by the columns' portable forms,
 * that two types one extension made count as one when they print alike without their schemas, and
 * a default or an expression counts as one when it prints alike without the schemas of extensions
 * and uses the same objects (`PortableColumn`). A change carries the printed text, never the
 * portable forms.
 * @param madeAgain - The enum types made again under their name (`pairMadeAgain`), by the earlier
 * type's oid, and its array type's, to the later's; a column moved along one of these pairs has
 * not changed its type. Empty across two databases.
 * @param portable - The portable forms of the table's columns in each snapshot
 * (`SnapshotTable.portable`), matched to the columns by name; read only across two databases. A
 * column with no entry on a side (a snapshot built by hand) is compared as printed.
 * @returns The changes; none for identical columns.
 */
export function diffColumns(
  table: TableName,
  before: SnapshotColumn[],
  after: SnapshotColumn[],
  sameDatabase: boolean,
  madeAgain: Map<number, number>,
  portable: { before: PortableColumn[]; after: PortableColumn[] }
): Change[] {
  // 1. The earlier columns by the key that identifies a column across the two snapshots, and each
  // side's portable forms by the column's name
  const keyOf = (column: SnapshotColumn) => (sameDatabase ? column.attnum : column.name);
  const earlier = new Map(before.map((column) => [keyOf(column), column]));
  const portableBefore = new Map(portable.before.map((form) => [form.name, form]));
  const portableAfter = new Map(portable.after.map((form) => [form.name, form]));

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
    const fields = fieldsChanged(old, column, sameDatabase, madeAgain, {
      before: portableBefore.get(old.name),
      after: portableAfter.get(column.name)
    });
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
