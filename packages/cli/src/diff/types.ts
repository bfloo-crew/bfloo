// The shape of a diff: the changes between two snapshots' enum types, tables, columns, constraints
// and indexes, told apart by PostgreSQL's ids where both were read from one database. Plain data
// only (strings, numbers, booleans, null, arrays and objects), as the changes go into a review
// record; and the problem a comparison across two databases ends with when it cannot read what it
// compares, which no record holds

import type { KeyRefusal } from '../lib/node-tree/types.ts';
import type {
  ByteOrder,
  GeneratedKind,
  IdentityKind,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex,
  TableKind
} from '../snapshot/types.ts';

/** A table as a person names it: its schema and its name. */
export interface TableName {
  /** The name of the schema the table is in. */
  namespace: string;
  /** The table's name. */
  name: string;
}

/**
 * A field's value before a change and after it.
 *
 * @typeParam T - The field's type.
 */
export interface Before<T> {
  /** The value in the earlier snapshot. */
  before: T;
  /** The value in the later snapshot. */
  after: T;
}

/**
 * What one difference between two databases names (as of 2026-12-10): the kind of the thing that
 * differs, as a stable word a script can read.
 *
 * | Option           | The part that differs                                                   | Its sides are said as                              |
 * | ---------------- | ----------------------------------------------------------------------- | -------------------------------------------------- |
 * | `calls`          | The function a stored expression calls                                  | `public.norm(text)`, `similarity(text, text) of pg_trgm` |
 * | `uses`           | The same function, said by two owners (a person's and an extension's, or two extensions') | `similarity(text, text) of pg_trgm`, `similarity(text, text) of your own (public)` |
 * | `operator`       | An operator                                                             | `public.=(text, text)`                             |
 * | `type`           | A type, in a cast, a constant or a column                               | `public.status`, `integer`                         |
 * | `collation`      | A collation                                                             | `public.de`, `"C"`                                 |
 * | `operator_class` | The operator class of a key column                                      | `gin_trgm_ops (gin)`, `public.my_ops (btree)`      |
 * | `relation`       | A table, sequence, index or other relation that a `regclass` constant or a foreign key points at | `app.owners`                              |
 * | `column`         | A column a stored expression refers to                                  | `a`                                                |
 * | `constant`       | The value of a constant of a type that can be printed                   | `0.3`, `'eu'`, `true`                              |
 * | `shape`          | Anything else: the parts do not line up, or no leaf can be named        | The part's whole definition, as PostgreSQL prints it |
 */
export type DifferenceKind =
  | 'calls'
  | 'uses'
  | 'operator'
  | 'type'
  | 'collation'
  | 'operator_class'
  | 'relation'
  | 'column'
  | 'constant'
  | 'shape';

/**
 * The part of a table a difference is of (as of 2026-12-11): a word a script can read, the noun a
 * person is told the difference under.
 *
 * | Option       | The difference is in                                                          |
 * | ------------ | ----------------------------------------------------------------------------- |
 * | `type`       | A column's type                                                               |
 * | `collation`  | A column's collation                                                          |
 * | `default`    | A column's default                                                            |
 * | `generated`  | A column's generation expression                                              |
 * | `check`      | A check constraint                                                            |
 * | `constraint` | A constraint that is no check (a key, a unique, an exclusion, a foreign key)  |
 * | `index`      | An index                                                                      |
 * | `key`        | A partitioned table's key                                                     |
 * | `bound`      | A partition's bounds                                                          |
 */
export type DifferencePart =
  | 'type'
  | 'collation'
  | 'default'
  | 'generated'
  | 'check'
  | 'constraint'
  | 'index'
  | 'key'
  | 'bound';

/**
 * One thing that differs between what the migrations make and what the target holds (as of
 * 2026-12-11), told in the words a person reads: plain text with no marks. `before` is what the
 * earlier database holds (the migrations' replay, the base of a drift) and `after` what the later
 * one holds (the target); a person is told `after` first, as `after` on the target, `before`
 * expected. A side that is `none` is a side that has nothing there (no collation, no such part).
 *
 * For a `shape`, the two sides are the whole definition of the part, printed with the objects of
 * extensions left bare so an extension in another schema prints alike on both sides (a column's
 * default, a constraint's or an index's definition, a partition's bounds, a partitioned table's
 * key), and a part that is none on a side is `none`. For `uses`, both sides say the function with
 * its owner (`similarity(text, text) of pg_trgm` and `similarity(text, text) of your own
 * (public)`), so a sentence reads `uses similarity(text, text) of your own (public) on production,
 * pg_trgm's expected`.
 */
export interface Difference {
  /** The part of the table it is in. */
  part: DifferencePart;
  /** What differs. */
  kind: DifferenceKind;
  /** What the earlier database holds. */
  before: string;
  /** What the later database holds. */
  after: string;
}

/**
 * A difference not yet placed in a part of a table (as of 2026-12-11): what the words of a tree's
 * leaves say, which the rule that compares the part stamps with its `part`.
 */
export type Said = Omit<Difference, 'part'>;

/** A table the later snapshot has and the earlier one lacks. */
export interface TableAdded {
  /** The change's kind. */
  type: 'table-added';
  /** The new table. */
  table: TableName;
  /** Whether it is a plain or a partitioned table. */
  tableKind: TableKind;
  /**
   * The partitioned table it is a partition of, by its name in the later snapshot (as of
   * 2026-11-30); left out for a table that is no partition, so the comment can call a partition
   * one.
   */
  parent?: TableName;
}

/** A table the earlier snapshot has and the later one lacks. */
export interface TableRemoved {
  /** The change's kind. */
  type: 'table-removed';
  /** The table that is gone, by the name it had. */
  table: TableName;
  /** Whether it was a plain or a partitioned table. */
  tableKind: TableKind;
  /**
   * The partitioned table it was a partition of, by its name in the earlier snapshot (as of
   * 2026-11-30); left out for a table that was no partition.
   */
  parent?: TableName;
}

/** A table kept under another name in the same schema (same oid). */
export interface TableRenamed {
  /** The change's kind. */
  type: 'table-renamed';
  /** The table's name before. */
  before: TableName;
  /** The table's name after; the same schema. */
  after: TableName;
}

/**
 * A table kept in another schema (same oid). A table moved and renamed at once is this one change:
 * its two names differ in both fields.
 */
export interface TableMoved {
  /** The change's kind. */
  type: 'table-moved';
  /** The table's name before. */
  before: TableName;
  /** The table's name after. */
  after: TableName;
}

/**
 * A table that is plain in one snapshot and partitioned in the other. It comes only from a
 * comparison by schema and name: PostgreSQL has no ALTER between plain and partitioned, and a
 * partitioned table gets a new oid, so within one database it is a removal and an addition.
 */
export interface TableKindChanged {
  /** The change's kind. */
  type: 'table-kind-changed';
  /** The table, by its later name. */
  table: TableName;
  /** Its kind before and after. */
  tableKind: Before<TableKind>;
}

/**
 * A partitioned table split by another key in the later snapshot (as of 2026-12-10): another
 * strategy, other columns or expressions, another operator class or collation. It comes only from a
 * comparison by schema and name of two databases, where the key is told by what it refers to:
 * PostgreSQL cannot change a partitioned table's key in place, so within one database a migration
 * that changes it drops the table and makes it again, a removal and an addition. A table that is
 * plain on one side is a `table-kind-changed`, never also this. Under a table with this change no
 * partition's bounds are told as changed (`PartitionBoundChanged`), as the key says it; a partition
 * attached or detached is.
 */
export interface PartitionKeyChanged {
  /** The change's kind. */
  type: 'partition-key-changed';
  /** The table, by its later name. */
  table: TableName;
  /**
   * The key as `pg_get_partkeydef` prints it in each snapshot (`RANGE (created_at)`), which is
   * shown and is not what the comparison read.
   */
  partitionKey: Before<string>;
  /**
   * What differs in the key, one item for each (as of 2026-12-10); at least one. Present across
   * two databases, where a key can differ and print alike (`id` of an `integer` column and of a
   * `bigint` one), and absent otherwise.
   */
  differences?: Difference[];
}

/**
 * A table that became a partition of a partitioned table (`ATTACH PARTITION`) in the later
 * snapshot. The copies of the parent's keys and indexes PostgreSQL then keeps on it are not told
 * as constraints or indexes added.
 */
export interface PartitionAttached {
  /** The change's kind. */
  type: 'partition-attached';
  /** The table, by its later name. */
  table: TableName;
  /** The partitioned table it is now a partition of, by its name in the later snapshot. */
  parent: TableName;
  /** The bounds it is attached with, as PostgreSQL prints them (`FOR VALUES FROM (1) TO (10)`). */
  bound: string;
}

/**
 * A partition that stays a partition of the same parent but covers other bounds in the later
 * snapshot, as when it is detached and attached again with other bounds, or moved to the
 * `DEFAULT` partition. A partition that changes its parent is told as detached and attached
 * instead.
 */
export interface PartitionBoundChanged {
  /** The change's kind. */
  type: 'partition-bound-changed';
  /** The partition, by its later name. */
  table: TableName;
  /** The partitioned table it is a partition of, by its name in the later snapshot. */
  parent: TableName;
  /** The bounds, as PostgreSQL prints them, before and after. */
  bound: Before<string>;
  /**
   * What differs in the bounds, one item for each (as of 2026-12-10); at least one. Present
   * across two databases, where bounds that print alike can differ (an enum value of two types of
   * one name), and absent otherwise.
   */
  differences?: Difference[];
}

/**
 * A table that stopped being a partition (`DETACH PARTITION`) in the later snapshot. The copies
 * of the parent's keys and indexes it kept become its own, and are not told as constraints or
 * indexes added.
 */
export interface PartitionDetached {
  /** The change's kind. */
  type: 'partition-detached';
  /** The table, by its later name. */
  table: TableName;
  /** The partitioned table it was a partition of, by its name in the earlier snapshot. */
  parent: TableName;
}

/** A column the later snapshot's table has and the earlier one's lacks. */
export interface ColumnAdded {
  /** The change's kind. */
  type: 'column-added';
  /** The table, by its later name. */
  table: TableName;
  /** The new column, with every field. */
  column: SnapshotColumn;
}

/** A column the earlier snapshot's table has and the later one's lacks. */
export interface ColumnRemoved {
  /** The change's kind. */
  type: 'column-removed';
  /** The table, by its later name. */
  table: TableName;
  /** The column that is gone, with every field it had. */
  column: SnapshotColumn;
}

/** A column kept under another name (same table, same attnum). */
export interface ColumnRenamed {
  /** The change's kind. */
  type: 'column-renamed';
  /** The table, by its later name. */
  table: TableName;
  /** The column's attnum, the same in both snapshots. */
  attnum: number;
  /** The column's name before. */
  before: string;
  /** The column's name after. */
  after: string;
}

/**
 * The fields of a column that differ, each with its value before and after, as printed: within
 * one database a field is listed only when what PostgreSQL stores for it differs, so a printed
 * text that changed because another object was renamed is not a change.
 */
export interface ColumnFieldChanges {
  /** The type, as `format_type` writes it. */
  type?: Before<string>;
  /**
   * Whether the column refuses null. When it is added NOT VALID, the change says so
   * (`ColumnChanged.notNullNotValid`).
   */
  notNull?: Before<boolean>;
  /**
   * Whether the rows already there are known to hold the column's NOT NULL. Listed only while the
   * column is NOT NULL on both sides: when NOT NULL is added or dropped, its validity is a fact of
   * that change (`ColumnChanged.notNullNotValid`), never a second field beside `notNull`.
   */
  notNullValidated?: Before<boolean>;
  /** The default expression. */
  default?: Before<string | null>;
  /** How the column is an identity column. */
  identity?: Before<IdentityKind | null>;
  /** The generated column's expression, stored or virtual. */
  generated?: Before<string | null>;
  /**
   * How the generated column holds its value (`stored` or `virtual`). It is also listed, beside
   * `generated`, when the column becomes generated or stops being: told then by the expression.
   */
  generatedKind?: Before<GeneratedKind | null>;
  /** The collation, where it differs from the type's default. */
  collation?: Before<string | null>;
}

/**
 * What a kept column is as a generated column in the later snapshot, whether or not a field of it
 * changed: `fields` lists only what moved, and a finding about a column whose kind or expression
 * stayed needs both (as of 2026-11-26).
 */
export interface ColumnGeneration {
  /** How the column holds its value in the later snapshot: `stored` or `virtual`. */
  kind: GeneratedKind;
  /** The expression the column is computed from in the later snapshot, as it is printed. */
  expression: string;
  /** Whether the column is NOT NULL in the later snapshot. */
  notNull: boolean;
}

/** A kept column whose fields changed: one change for the column, with every changed field. */
export interface ColumnChanged {
  /** The change's kind. */
  type: 'column-changed';
  /** The table, by its later name. */
  table: TableName;
  /**
   * The column, as an object like the one `column-added` and `column-removed` hold, so a reader
   * finds the name at `column.name` in all three. It holds the name only: what changed is in
   * `fields`.
   */
  column: {
    /** The column's later name. */
    name: string;
  };
  /** The fields that differ; at least one. */
  fields: ColumnFieldChanges;
  /**
   * What differs, one item for each (as of 2026-12-11), present across two databases only (within
   * one database a field is compared by what PostgreSQL stores, and nothing is named). In the
   * order of `fields`, each item under its own part: a `type` item (part `type`) when
   * `fields.type` lists the type, then the items of the default's (part `default`) and of the
   * generation expression's tree (part `generated`) when they differ (the leaves that differ, or
   * one `shape` item when the trees do not line up, one side holds none, or the column's type
   * differs, in which case the printed texts tell), then a `collation` item (part `collation`)
   * when `fields.collation` lists the collation. Absent when no field has an item (a column that
   * only went from NOT NULL to nullable).
   */
  differences?: Difference[];
  /**
   * Present only when `fields.type` lists the type, the two printed type names are the same
   * (`before.type === after.type`) and at least one side is a domain or an array of one, as when a
   * domain is dropped and made again over another type or modifier: the types under each side's
   * domain (`SnapshotColumn.typeOver`), which say what the two names do not, `null` for a side
   * that has no domain (as of 2026-12-19). Absent in every other case, within one database and
   * across two.
   */
  typeOver?: Before<string | null>;
  /**
   * Present, and `true`, only when the column's NOT NULL is added NOT VALID (`fields.notNull`
   * goes to true and the later column's NOT NULL is not validated): PostgreSQL 18 sets the flag
   * but checks no row already there. Absent in every other case.
   */
  notNullNotValid?: true;
  /**
   * Present only when the column's type changed (`fields.type`): whether the later column is NOT
   * NULL, which `fields.notNull` lists only when it moved. The finding of a type change needs it
   * (a NOT NULL virtual column refuses an insert or update of a row whose value no longer fits).
   * Absent in every other case.
   */
  notNull?: boolean;
  /**
   * Present only when the later column is generated, stored or virtual: its kind, expression and
   * NOT NULL as the later snapshot has them. `fields.generatedKind` says a kind only when it
   * moved, so a column that stayed virtual is told virtual here. Absent for a column that is not
   * generated.
   */
  generation?: ColumnGeneration;
}

/**
 * A constraint the later snapshot's table has and the earlier one's lacks. In one database, not
 * one made again under its name with a new oid, unless it became a constraint of another kind:
 * a removal and an addition of one name and kind are dropped if it is the same one, else replaced
 * by a `ConstraintChanged`, or told as a `ConstraintMadeAgain` if it is the same rule; nor one
 * made again under another name as the same rule, which is one `ConstraintMadeAgain` too (see
 * `diffConstraints`).
 */
export interface ConstraintAdded {
  /** The change's kind. */
  type: 'constraint-added';
  /** The table, by its later name. */
  table: TableName;
  /** The new constraint, with every field. */
  constraint: SnapshotConstraint;
}

/**
 * A constraint the earlier snapshot's table has and the later one's lacks. In one database, not
 * one made again under its name with a new oid, nor one made again under another name as the same
 * rule, which is one `ConstraintMadeAgain` (see `diffConstraints`): see `ConstraintAdded`.
 */
export interface ConstraintRemoved {
  /** The change's kind. */
  type: 'constraint-removed';
  /** The table, by its later name. */
  table: TableName;
  /** The constraint that is gone, with every field it had. */
  constraint: SnapshotConstraint;
}

/**
 * A constraint kept under another name (same table, one oid); in one database only. A constraint
 * dropped and added again under another name as the same rule is no rename: it is a
 * `ConstraintMadeAgain` (see `diffConstraints`).
 */
export interface ConstraintRenamed {
  /** The change's kind. */
  type: 'constraint-renamed';
  /** The table, by its later name. */
  table: TableName;
  /** The constraint's oid, the one both snapshots give it. */
  oid: number;
  /** The constraint's name before. */
  before: string;
  /** The constraint's name after. */
  after: string;
}

/**
 * A constraint made again as the same rule, under its name or another; in one database only.
 * Dropped and added again, PostgreSQL checks a foreign key's or a check's rows again and builds a
 * key's index again, and the table waits meanwhile; Django does it to every foreign key that
 * points at a renamed model, Prisma around a model rename. It is not told when PostgreSQL itself
 * made the constraint again because a column it covers, or a foreign key's referenced column,
 * changed its type, modifier or collation: that column's own change tells it (see
 * `diffConstraints`).
 *
 * As of 2026-11-13: PostgreSQL also makes a constraint again under its name when a column it
 * covers is set again to the type it has (`ALTER COLUMN ... TYPE` with the same type, which
 * Rails' `change_column` writes), without checking rows or building an index. The two snapshots
 * cannot tell that from a drop and an add under one name, so the change says "made again" and
 * its finding is a note that names the wait as a condition. Under two names it is always a drop
 * and an add, and its finding is a warning.
 */
export interface ConstraintMadeAgain {
  /** The change's kind. */
  type: 'constraint-made-again';
  /** The table, by its later name. */
  table: TableName;
  /** The constraint as it was, with its own oid; its name is the earlier one. */
  before: SnapshotConstraint;
  /** The constraint as it is, with its own oid; its name is the later one, equal or not. */
  after: SnapshotConstraint;
}

/**
 * The fields of a constraint that can differ: its `columns` (those it covers, and those its index
 * carries or reads in an expression or a condition), the foreign key's `references` (the table and
 * its columns), `onUpdate`, `onDelete` (with the columns of `ON DELETE SET NULL (...)`) and
 * `match`, `deferrable`, `deferred`, `enforced`, `validated`, a check's stored form (`check`), and
 * `definition`, which stands for any difference in what the constraint refers to across two
 * databases (the other stored fields are told by name there, not one by one), and in one database
 * for a constraint made again whose stored fields show no difference (NULLS NOT DISTINCT). A
 * constraint is in one of three states, enforced and validated, enforced and NOT VALID, or NOT
 * ENFORCED (never validated): `enforced` names a move into or out of NOT ENFORCED, and `validated`
 * only a move between the two enforced states, so one change never lists both.
 */
export type ConstraintField =
  | 'columns'
  | 'references'
  | 'onUpdate'
  | 'onDelete'
  | 'match'
  | 'deferrable'
  | 'deferred'
  | 'enforced'
  | 'validated'
  | 'check'
  | 'definition';

/**
 * A kept constraint whose fields changed: one change for the constraint. Within one database a
 * field counts when what PostgreSQL stores for it differs, so a definition that was reprinted
 * because a column it uses was renamed is no change; across two, when what the constraint refers
 * to differs (`fields` lists `definition`: its kind, its columns by name, a foreign key's table,
 * columns, actions and match type and operators, a check's expression, an exclusion's operators,
 * and for a primary key, unique or exclusion constraint its index's method, operator classes,
 * collations, options, expressions, condition and included columns, each by the identity of the
 * object it names, as of 2026-12-10), or `deferrable`, `deferred`, `enforced` or `validated`
 * differ. Also, in one database, the one change of a constraint dropped and added
 * again under its name with a new oid that is not the same one (a check rebuilt for a retyped
 * column, which cannot be told from one rewritten, is shown with both printed forms, and marked
 * `retyped` when only its stored form differs).
 */
export interface ConstraintChanged {
  /** The change's kind. */
  type: 'constraint-changed';
  /** The table, by its later name. */
  table: TableName;
  /**
   * The constraint in the earlier snapshot, with every field. For a kept constraint it has the
   * oid of `after`; for one made again under its name, another; across two databases it is the
   * earlier database's. Its name is the earlier name when the same object was also renamed; that
   * rename is told by its own `constraint-renamed` change. Across two databases only `fields`,
   * the printed `definition` and the flags are comparable; the oids, attnums, `backingIndexOid`
   * and stored forms belong to their own database, so `before.oid` and `after.oid` differing
   * there is no change.
   */
  before: SnapshotConstraint;
  /**
   * The constraint in the later snapshot, with every field; its name is the constraint's name (the
   * later one after a rename), and its kind, columns and reference tell what the change risks.
   * The same holds across two databases as for `before`.
   */
  after: SnapshotConstraint;
  /** The fields that differ; at least one. */
  fields: ConstraintField[];
  /**
   * What differs where `fields` lists `definition` (as of 2026-12-10), one item for each; at least
   * one. Present across two databases only, where it is the whole of what `definition` stands for:
   * the flags are their own fields and name no item. Absent within one database.
   */
  differences?: Difference[];
  /**
   * Present, and `true`, only for a check that PostgreSQL made again because its column's type
   * changed and whose only difference is its stored form (`fields` is exactly `['check']`): the
   * check is likely untouched and re-written for the new type, though the diff cannot prove the
   * migration did not also edit it. Absent in every other case.
   */
  retyped?: true;
}

/**
 * An index the later snapshot's table has and the earlier one's lacks. In one database, not one
 * made again under its name with a new oid: a removal and an addition of one name are dropped if
 * it is the same one, else replaced by an `IndexChanged` (see `diffIndexes`).
 */
export interface IndexAdded {
  /** The change's kind. */
  type: 'index-added';
  /** The table, by its later name. */
  table: TableName;
  /** The new index, with every field. */
  index: SnapshotIndex;
}

/**
 * An index the earlier snapshot's table has and the later one's lacks. In one database, not one
 * made again under its name with a new oid: see `IndexAdded`.
 */
export interface IndexRemoved {
  /** The change's kind. */
  type: 'index-removed';
  /** The table, by its later name. */
  table: TableName;
  /** The index that is gone, with every field it had. */
  index: SnapshotIndex;
}

/** An index kept under another name (same table, same oid); in one database only. */
export interface IndexRenamed {
  /** The change's kind. */
  type: 'index-renamed';
  /** The table, by its later name. */
  table: TableName;
  /** The index's oid, the same in both snapshots. */
  oid: number;
  /** The index's name before. */
  before: string;
  /** The index's name after. */
  after: string;
}

/**
 * The fields of an index that can differ: its access `method`, `unique`, its key `columns`, its
 * `includes`, its `expressions`, its `predicate` (the `WHERE` condition), `nullsNotDistinct`,
 * `valid`, its storage `options` (`WITH (...)`), and `definition`, which stands for any difference
 * in what the index refers to across two databases (the other stored fields are told by name
 * there, not one by one), and in one database for an index made again whose stored fields show no
 * difference (a column made DESC).
 */
export type IndexField =
  | 'method'
  | 'unique'
  | 'columns'
  | 'includes'
  | 'expressions'
  | 'predicate'
  | 'nullsNotDistinct'
  | 'options'
  | 'valid'
  | 'definition';

/**
 * A kept index whose fields changed: one change for the index. Within one database a field counts
 * when what PostgreSQL stores for it differs, so a definition reprinted because a column it uses
 * was renamed is no change; across two, when what the index refers to differs (`fields` lists
 * `definition`: its method, uniqueness, keys by column name, expressions and condition, operator
 * classes, collations, key options, operator class options, `NULLS NOT DISTINCT` and `INCLUDE`
 * columns, each by the identity of the object it names, and its storage options, as of
 * 2026-12-10) or the validity differs. Also, in one database, the one change of an index dropped
 * and created again under its name with a new oid that is not the same one.
 */
export interface IndexChanged {
  /** The change's kind. */
  type: 'index-changed';
  /** The table, by its later name. */
  table: TableName;
  /**
   * The index in the earlier snapshot, with every field. For a kept index it has the oid of
   * `after`; for one made again under its name, another; across two databases it is the earlier
   * database's. Its name is the earlier name when the same object was also renamed; that rename
   * is told by its own `index-renamed` change. Across two databases only `fields`, the printed
   * `definition` and the flags are comparable; the oids, attnums and stored forms belong to their
   * own database, so `before.oid` and `after.oid` differing there is no change.
   */
  before: SnapshotIndex;
  /**
   * The index in the later snapshot, with every field; its name is the index's name (the later
   * one after a rename). The same holds across two databases as for `before`.
   */
  after: SnapshotIndex;
  /** The fields that differ; at least one. */
  fields: IndexField[];
  /**
   * What differs where `fields` lists `definition` (as of 2026-12-10), one item for each; at least
   * one. Present across two databases only; absent within one database.
   */
  differences?: Difference[];
}

/** An enum type as a person names it: its schema and its name. */
export interface EnumName {
  /** The name of the schema the type is in. */
  namespace: string;
  /** The type's name. */
  name: string;
}

/** An enum type the later snapshot has and the earlier one lacks. */
export interface EnumAdded {
  /** The change's kind. */
  type: 'enum-added';
  /** The new type. */
  enumType: EnumName;
  /** Its labels in their order. */
  labels: string[];
}

/** An enum type the earlier snapshot has and the later one lacks. */
export interface EnumRemoved {
  /** The change's kind. */
  type: 'enum-removed';
  /** The type that is gone, by the name it had. */
  enumType: EnumName;
  /** The labels it had, in their order. */
  labels: string[];
}

/** An enum type kept under another name in the same schema (same oid); in one database only. */
export interface EnumRenamed {
  /** The change's kind. */
  type: 'enum-renamed';
  /** The type's name before. */
  before: EnumName;
  /** The type's name after; the same schema. */
  after: EnumName;
}

/**
 * An enum type kept in another schema (same oid); in one database only. A type moved and renamed
 * at once is this one change: its two names differ in both fields.
 */
export interface EnumMoved {
  /** The change's kind. */
  type: 'enum-moved';
  /** The type's name before. */
  before: EnumName;
  /** The type's name after. */
  after: EnumName;
}

/**
 * A label the later snapshot's enum type has and the earlier one's lacks (`ALTER TYPE ... ADD
 * VALUE ... BEFORE | AFTER`). The enum changes are one kind per event, not one 'enum-changed' with
 * a list: a label added, renamed, removed or reordered each means something else to a reviewer
 * (an added label is safe, a renamed one breaks every query that names it), so a rule reads the
 * kind, as it reads a column's `type` and not a field list.
 */
export interface EnumLabelAdded {
  /** The change's kind. */
  type: 'enum-label-added';
  /** The type, by its later name. */
  enumType: EnumName;
  /** The new label. */
  label: string;
  /** Its place among the later labels, counted from 0. */
  index: number;
  /** The label just before it in the later type; null when it comes first. */
  precededBy: string | null;
}

/** A label the earlier snapshot's enum type has and the later one's lacks. */
export interface EnumLabelRemoved {
  /** The change's kind. */
  type: 'enum-label-removed';
  /** The type, by its later name. */
  enumType: EnumName;
  /** The label that is gone. */
  label: string;
  /** The place it had among the earlier labels, counted from 0. */
  index: number;
}

/**
 * A label kept under other text (same label oid, `ALTER TYPE ... RENAME VALUE`); in one database
 * only.
 */
export interface EnumLabelRenamed {
  /** The change's kind. */
  type: 'enum-label-renamed';
  /** The type, by its later name. */
  enumType: EnumName;
  /** The label's oid, the same in both snapshots. */
  oid: number;
  /** The label's text before. */
  before: string;
  /** The label's text after. */
  after: string;
}

/**
 * Labels kept in both snapshots that stand in another order. It lists only the kept labels, each
 * side in its own order, so an added or a removed label is not also a reorder.
 */
export interface EnumLabelsReordered {
  /** The change's kind. */
  type: 'enum-labels-reordered';
  /** The type, by its later name. */
  enumType: EnumName;
  /** The kept labels as the earlier snapshot orders and words them, and as the later one does. */
  labels: Before<string[]>;
}

/** One difference between two snapshots. */
export type Change =
  | EnumAdded
  | EnumRemoved
  | EnumRenamed
  | EnumMoved
  | EnumLabelAdded
  | EnumLabelRemoved
  | EnumLabelRenamed
  | EnumLabelsReordered
  | TableAdded
  | TableRemoved
  | TableRenamed
  | TableMoved
  | TableKindChanged
  | PartitionKeyChanged
  | PartitionAttached
  | PartitionBoundChanged
  | PartitionDetached
  | ColumnAdded
  | ColumnRemoved
  | ColumnRenamed
  | ColumnChanged
  | ConstraintAdded
  | ConstraintRemoved
  | ConstraintRenamed
  | ConstraintMadeAgain
  | ConstraintChanged
  | IndexAdded
  | IndexRemoved
  | IndexRenamed
  | IndexChanged;

/**
 * What a comparison across two databases could not read (as of 2026-12-10).
 *
 * | Option                 | The thing read                                           |
 * | ---------------------- | -------------------------------------------------------- |
 * | `default`              | A column's default                                       |
 * | `generated expression` | A generated column's expression                          |
 * | `type`                 | A column's type                                          |
 * | `collation`            | A column's collation                                     |
 * | `bound`                | A partition's bound                                      |
 * | `check`                | A check constraint's expression                          |
 * | `constraint`           | What a key or an exclusion constraint refers to          |
 * | `index`                | What an index refers to                                  |
 * | `partition key`        | What a partitioned table's key refers to                 |
 */
export type UnreadablePart =
  | 'default'
  | 'generated expression'
  | 'type'
  | 'collation'
  | 'bound'
  | 'check'
  | 'constraint'
  | 'index'
  | 'partition key';

/**
 * A part of one database that a comparison across two databases cannot read, so it cannot say
 * whether it is the same there as in the other (as of 2026-12-10): a stored tree the CLI has no
 * table for, an id that names nothing, a constant it refuses. It never guesses, so the run stops.
 */
export interface Unreadable {
  /** Always `unreadable`. */
  kind: 'unreadable';
  /** The snapshot that holds it: the earlier one or the later one. */
  side: 'before' | 'after';
  /** What was being read. */
  part: UnreadablePart;
  /**
   * The name of what holds the part: a column's, a constraint's or an index's name; `null` for a
   * partition's bound and for a table's partition key, which the table holds.
   */
  name: string | null;
  /** The table that holds it; for a bound, the partition. */
  table: TableName;
  /** Why it cannot be read, in the words of the walk that met it. */
  cause: string;
  /** Why a value was refused on purpose (`KeyProblem.refused`); absent means a gap in what is read. */
  refused?: KeyRefusal;
}

/**
 * Two databases whose servers do not write numbers alike, or of which one is not known: the bytes
 * of a constant mean something else in each, so no constant is compared (as of 2026-12-10).
 */
export interface ByteOrdersApart {
  /** Always `byte-order`. */
  kind: 'byte-order';
  /** The earlier snapshot's server's byte order. */
  before: ByteOrder;
  /** The later snapshot's server's byte order. */
  after: ByteOrder;
}

/**
 * Two databases whose servers are not of one PostgreSQL major: a stored tree is written and read
 * by the table of its major, so two majors are not compared (as of 2026-12-10).
 */
export interface MajorsApart {
  /** Always `major`. */
  kind: 'major';
  /** The earlier snapshot's server's major. */
  before: number;
  /** The later snapshot's server's major. */
  after: number;
}

/**
 * Why a comparison across two databases could not be made (as of 2026-12-10). Discriminated by
 * `kind`.
 *
 * | `kind`       | Member           | Why                                                           |
 * | ------------ | ---------------- | ------------------------------------------------------------- |
 * | `unreadable` | {@link Unreadable}    | A part one side holds cannot be read                     |
 * | `byte-order` | {@link ByteOrdersApart} | The servers write numbers differently, or one is not known |
 * | `major`      | {@link MajorsApart}   | The servers are of two PostgreSQL majors                 |
 */
export type AcrossProblem = Unreadable | ByteOrdersApart | MajorsApart;

/**
 * What the comparison of two snapshots read from two databases gives (as of 2026-12-10): the
 * changes, or the problem that stopped it. Within one database a comparison cannot meet a problem
 * and gives the changes alone.
 */
export type Across =
  | {
      /** The changes, in the order `diffSnapshots` says. */
      changes: Change[];
    }
  | {
      /** Why the comparison could not be made. */
      problem: AcrossProblem;
    };
