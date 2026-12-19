// The changes between the columns of one table in two snapshots: which are added, removed,
// renamed, or kept with other fields

import { sameNormalized } from '../lib/node-tree/normalize.ts';
import type { Normalized } from '../lib/node-tree/types.ts';
import { byBytes } from '../snapshot/order.ts';
import { type TreesByName, treesByName } from '../snapshot/trees-by-name.ts';
import type { SnapshotColumn } from '../snapshot/types.ts';
import { sideWords } from './difference-words.ts';
import {
  type AcrossTable,
  type AcrossTables,
  differsAs,
  identityAcross,
  sameStoredAcross,
  type Told,
  unreadable
} from './same-across.ts';
import { shapeAcross } from './shape-across.ts';
import { typeWords } from './type-words.ts';
import type {
  Across,
  AcrossProblem,
  Change,
  ColumnChanged,
  ColumnFieldChanges,
  Difference,
  TableName
} from './types.ts';

// A change with the place it sorts at: its column's attnum, then its column's name
interface Placed {
  attnum: number;
  name: string;
  change: Change;
}

// Which of a column's four compared parts differ, the answer within one database and across two,
// and across two what differs in them, in the order of the fields (empty within one database)
interface Differs {
  type: boolean;
  default: boolean;
  generated: boolean;
  collation: boolean;
  differences: Difference[];
}

// Whether the type or the collation of a column is the same in two databases, or why a side could
// not be read; what differs is the printed words of each side
type NamedTold = { same: boolean } | { problem: AcrossProblem };

// The four parts within one database: a type and a collation differ by what PostgreSQL stores,
// and a default and a generation expression by both what it stores and the printed text, as the
// printed text alone changes when another object is renamed and the stored form alone when a type
// is cast again. A collation is a change only where a column names one of its own, as across two
// databases: a column that follows its type's holds the id its type gives it, so a column moved
// from `ltree` (0) to `text` (100) changes its type alone. A column moved from an enum type or a
// domain to the same type made again (`madeAgain`) has not changed its type, nor has one moved
// from its array type to the later's
function differsWithin(
  before: SnapshotColumn,
  after: SnapshotColumn,
  madeAgain: Map<number, number>
): Differs {
  const typeMoved =
    before.typeOid !== after.typeOid && madeAgain.get(before.typeOid) !== after.typeOid;
  return {
    type: typeMoved || before.typeModifier !== after.typeModifier,
    default: before.defaultStored !== after.defaultStored && before.default !== after.default,
    generated:
      before.generatedStored !== after.generatedStored && before.generated !== after.generated,
    collation:
      before.collationOid !== after.collationOid &&
      (before.collation !== null || after.collation !== null),
    differences: []
  };
}

// A column's type or collation as the database it is in names it, as plain data two databases can
// compare: the type's identity with its modifier, the collation's identity. The id a column holds
// is another number in another database, so it is never compared as it stands
function namedAcross(
  side: 'before' | 'after',
  part: 'type' | 'collation',
  column: SnapshotColumn,
  where: AcrossTable
): { normalized: Normalized } | { problem: AcrossProblem } {
  const id = part === 'type' ? column.typeOid : column.collationOid;
  const named = identityAcross(where.snapshot, part, id);
  if ('problem' in named) {
    return unreadable(side, part, where.table, column.name, named.problem);
  }
  return {
    normalized: part === 'type' ? [named.normalized, column.typeModifier] : named.normalized
  };
}

// Whether a column's type or collation is the same in the two databases, or why a side could not
// be named
function sameNamedAcross(
  part: 'type' | 'collation',
  before: SnapshotColumn,
  after: SnapshotColumn,
  across: AcrossTables
): NamedTold {
  const was = namedAcross('before', part, before, across.before);
  if ('problem' in was) return was;
  const is = namedAcross('after', part, after, across.after);
  if ('problem' in is) return is;
  return { same: sameNormalized(was.normalized, is.normalized) };
}

// Whether a column's default or generation expression is the same in the two databases, by the
// trees each snapshot holds for the column (`sameStoredAcross`): none on both sides, or the two
// trees walked with each database's own names. A column with one on a side only differs, whatever
// that one holds: only what is compared is read
function sameTreeAcross(
  part: 'default' | 'generated expression',
  column: string,
  trees: { before: TreesByName; after: TreesByName },
  across: AcrossTables
): Told {
  // The tree of the part in one snapshot: `undefined` when it holds no entry for the column
  const treeIn = (side: TreesByName) => {
    const stored = side.columns.get(column);
    if (stored === undefined) return undefined;
    return part === 'default' ? stored.default : stored.generated;
  };
  const stored = { before: treeIn(trees.before), after: treeIn(trees.after) };
  const shaped = part === 'default' ? 'default' : 'generated';
  return sameStoredAcross(part, column, stored, across, () =>
    shapeAcross(across, { part: shaped, column })
  );
}

// A column's default or generation expression told by its printed text alone: the same when both
// sides print alike, else the part's shape
function printedAcross(
  part: 'default' | 'generated',
  before: SnapshotColumn,
  after: SnapshotColumn,
  across: AcrossTables
): Told {
  const same =
    part === 'default' ? before.default === after.default : before.generated === after.generated;
  return same
    ? { same: true }
    : differsAs(() => shapeAcross(across, { part, column: before.name }));
}

// The collation of a column told as a difference, or as the same, or why a side could not be read
type CollationTold =
  { same: true } | { same: false; difference: Difference } | { problem: AcrossProblem };

// A collation a column follows from its type, said with its name and whose it is: the default one
// as `default`, as the printed collation says its absence
function followedWords(words: string): string {
  if (words === 'none') return words;
  return `${words === '"default"' ? 'default' : words} (its type's)`;
}

// Whether a column's collation is the same in the two databases, by the identity of each. A column
// naming none follows its type's: two such columns of two types differ by their types alone, of
// one type (a domain over `text COLLATE "C"` against one over `text`) by the type's collation. A
// column written `COLLATE "default"` stores its type's own, so it names none
function collationAcross(
  before: SnapshotColumn,
  after: SnapshotColumn,
  sameType: boolean,
  across: AcrossTables
): CollationTold {
  // 1. A type that differs says it all for columns that name no collation of their own
  const named = before.collation !== null || after.collation !== null;
  if (!named && !sameType) return { same: true };

  // 2. Each side's collation by its identity
  const was = namedAcross('before', 'collation', before, across.before);
  if ('problem' in was) return was;
  const is = namedAcross('after', 'collation', after, across.after);
  if ('problem' in is) return is;
  if (sameNormalized(was.normalized, is.normalized)) return { same: true };

  // 3. What each prints where a column names one, else what its type gives it
  if (named) return { same: false, difference: printedWords('collation', before, after) };
  const said = sideWords('collation', was.normalized, is.normalized);
  if (said === undefined) {
    return unreadable(
      'before',
      'collation',
      across.before.table,
      before.name,
      'a collation of the type could not be said in words'
    );
  }
  return {
    same: false,
    difference: {
      part: 'collation',
      kind: 'collation',
      before: followedWords(said.before),
      after: followedWords(said.after)
    }
  };
}

// The default and the generation expression across two databases: by their trees when the column's
// type is the same, by their printed text alone when it differs. A type that differs is a change
// of the type already; the trees hold the type's identity, so they would differ with it and only
// say it again, and a tree that cannot be read would stop a run that the type's drift blocks
function parts(
  before: SnapshotColumn,
  after: SnapshotColumn,
  sameType: boolean,
  trees: { before: TreesByName; after: TreesByName },
  across: AcrossTables
): { defaults: Told; generated: Told } {
  if (!sameType) {
    return {
      defaults: printedAcross('default', before, after, across),
      generated: printedAcross('generated', before, after, across)
    };
  }
  return {
    defaults: sameTreeAcross('default', before.name, trees, across),
    generated: sameTreeAcross('generated expression', before.name, trees, across)
  };
}

// What a part that differs says: its differences, none for a part that is the same
function itemsOf(told: Told): Difference[] {
  return 'problem' in told || told.same ? [] : told.differences;
}

// A column's type or collation told in the words each side prints it with, the collation's absence
// (the type's own) as `default`
function printedWords(
  part: 'type' | 'collation',
  before: SnapshotColumn,
  after: SnapshotColumn
): Difference {
  if (part === 'type') {
    // Two printed names that read alike are told with the types under their domains, as the
    // change's `typeOver` is
    const alike = before.type === after.type;
    return {
      part,
      kind: 'type',
      before: alike ? typeWords(before.type, before.typeOver, (name) => name) : before.type,
      after: alike ? typeWords(after.type, after.typeOver, (name) => name) : after.type
    };
  }
  return {
    part,
    kind: 'collation',
    before: before.collation ?? 'default',
    after: after.collation ?? 'default'
  };
}

// The four parts across two databases, by the names each database gives what a column holds
// (`sameNamedAcross`, `parts`), or the first part a side could not read. A part is read only for a
// column on both sides, as only such a column is compared
function differsAcross(
  before: SnapshotColumn,
  after: SnapshotColumn,
  across: AcrossTables,
  trees: { before: TreesByName; after: TreesByName }
): Differs | { problem: AcrossProblem } {
  const type = sameNamedAcross('type', before, after, across);
  if ('problem' in type) return type;
  const { defaults, generated } = parts(before, after, type.same, trees, across);
  if ('problem' in defaults) return defaults;
  if ('problem' in generated) return generated;
  const collation = collationAcross(before, after, type.same, across);
  if ('problem' in collation) return collation;
  return {
    type: !type.same,
    default: !defaults.same,
    generated: !generated.same,
    collation: !collation.same,
    // What differs, in the order of the fields: the type, the default's or the generation
    // expression's leaves, then the collation
    differences: [
      ...(type.same ? [] : [printedWords('type', before, after)]),
      ...itemsOf(defaults),
      ...itemsOf(generated),
      ...(collation.same ? [] : [collation.difference])
    ]
  };
}

// The fields of a column that differ between its two snapshots; empty when none does. Whether it is
// NOT NULL, and how a generated one is held (stored or virtual), are plain values; the validity of
// its NOT NULL is compared only while it stays NOT NULL. The type, the default, the generation
// expression and the collation are told by `differs`. The change carries the printed text either
// way, which is what a person is shown, never the trees or the names
function fieldsChanged(
  before: SnapshotColumn,
  after: SnapshotColumn,
  differs: Differs
): ColumnFieldChanges {
  const fields: ColumnFieldChanges = {};

  // The type and nullability change what the column can hold
  if (differs.type) fields.type = { before: before.type, after: after.type };
  if (before.notNull !== after.notNull) {
    fields.notNull = { before: before.notNull, after: after.notNull };
  }
  // Its validity counts only while the column stays NOT NULL: a NOT NULL added or dropped carries
  // its validity as a fact of that change (`notNullNotValid`), never as a second change beside it
  if (before.notNull && after.notNull && before.notNullValidated !== after.notNullValidated) {
    fields.notNullValidated = { before: before.notNullValidated, after: after.notNullValidated };
  }

  // The default, the identity and the generation expression change how a missing value is filled
  if (differs.default) fields.default = { before: before.default, after: after.default };
  if (before.identity !== after.identity) {
    fields.identity = { before: before.identity, after: after.identity };
  }
  if (differs.generated) fields.generated = { before: before.generated, after: after.generated };
  // Whether a generated column is stored or virtual, a plain value in both databases
  if (before.generatedKind !== after.generatedKind) {
    fields.generatedKind = { before: before.generatedKind, after: after.generatedKind };
  }

  // The collation changes how the column's text compares and sorts
  if (differs.collation) fields.collation = { before: before.collation, after: after.collation };
  return fields;
}

/**
 * The changes between a table's columns in two snapshots, ordered by attnum and then name.
 *
 * Within one database (`across` is `null`) columns are matched by attnum, so a renamed column is
 * told from one dropped and added again, and its type, default, generation expression and
 * collation are compared as PostgreSQL stores them (a default and an expression also have to print
 * differently). A collation is a change within one database only where a column names one of its
 * own. Across two databases columns are matched by name, none is renamed, and those four are
 * compared by what each database names them: a type by its identity and its modifier, a collation
 * by its identity (two columns of two types that name none follow their types, which say it all),
 * a default and a generation expression by their stored trees walked with each database's own
 * names (`sameStoredAcross`), so a sequence a default calls is the same only by its schema and its
 * name. A column whose type differs has its default and generation expression told by their
 * printed text alone, as the type's change already says the rest. A change carries the printed
 * text, never the trees or the names; two columns of one type that follow different collations
 * of it (a domain's) carry the type's, as `"C" (its type's)`.
 *
 * Across two databases only a column on both sides is compared, so a column only one side has
 * is added or removed whatever it holds, and what a column holds that cannot be read stops the
 * comparison: the problem is returned, never a guess either way.
 *
 * @param table - The table, by its later name, which every change carries.
 * @param before - The table's columns in the earlier snapshot.
 * @param after - The table's columns in the later snapshot.
 * @param madeAgain - The enum types made again under their name (`pairMadeAgain`), by the earlier
 * type's oid, and its array type's, to the later's, and the domains made again under theirs
 * (`pairDomainsMadeAgain`), by the earlier column type's id to the later's; a column moved along
 * one of these pairs has not changed its type. Empty across two databases.
 * @param across - The table in each snapshot with its snapshot, for a comparison across two
 * databases; `null` when both snapshots were read from one database.
 * @returns The changes, none for identical columns; or, across two databases, the first part of
 * a column a side could not read.
 */
export function diffColumns(
  table: TableName,
  before: SnapshotColumn[],
  after: SnapshotColumn[],
  madeAgain: Map<number, number>,
  across: AcrossTables | null
): Across {
  // 1. The earlier columns by the key that identifies a column across the two snapshots, and each
  // side's trees by the name of the column that holds them (across two databases)
  const keyOf = (column: SnapshotColumn) => (across === null ? column.attnum : column.name);
  const earlier = new Map(before.map((column) => [keyOf(column), column]));
  const crossed =
    across === null
      ? null
      : {
          tables: across,
          trees: {
            before: treesByName(across.before.table),
            after: treesByName(across.after.table)
          }
        };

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
    // Same column, other fields: one change listing them, or the problem of a part of it that a
    // side could not be read
    const differs =
      crossed === null
        ? differsWithin(old, column, madeAgain)
        : differsAcross(old, column, crossed.tables, crossed.trees);
    if ('problem' in differs) return differs;
    const fields = fieldsChanged(old, column, differs);
    if (Object.keys(fields).length > 0) {
      const changed: ColumnChanged = {
        type: 'column-changed',
        table,
        column: { name: column.name },
        fields,
        // What differs, named, across two databases only
        ...(differs.differences.length > 0 ? { differences: differs.differences } : {})
      };
      // A NOT NULL added NOT VALID says so, as the change's own fact
      if (fields.notNull?.after === true && !column.notNullValidated) {
        changed.notNullNotValid = true;
      }
      // A type that prints the same on both sides says what is under each, as the printed name
      // does not, unless neither has a domain and there is nothing to say
      if (
        fields.type !== undefined &&
        old.type === column.type &&
        (old.typeOver !== null || column.typeOver !== null)
      ) {
        changed.typeOver = { before: old.typeOver, after: column.typeOver };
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
  return { changes: placed.map((item) => item.change) };
}
