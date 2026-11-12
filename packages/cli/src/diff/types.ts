// The shape of a diff: the changes between two snapshots' tables, columns and constraints, told
// apart by PostgreSQL's ids where both were read from one database. Plain data only (strings,
// numbers, booleans, null, arrays and objects), as the changes go into a review record

import type {
  IdentityKind,
  SnapshotColumn,
  SnapshotConstraint,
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

/** A table the later snapshot has and the earlier one lacks. */
export interface TableAdded {
  /** The change's kind. */
  type: 'table-added';
  /** The new table. */
  table: TableName;
  /** Whether it is a plain or a partitioned table. */
  tableKind: TableKind;
}

/** A table the earlier snapshot has and the later one lacks. */
export interface TableRemoved {
  /** The change's kind. */
  type: 'table-removed';
  /** The table that is gone, by the name it had. */
  table: TableName;
  /** Whether it was a plain or a partitioned table. */
  tableKind: TableKind;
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
  /** Whether the column refuses null. */
  notNull?: Before<boolean>;
  /** The default expression. */
  default?: Before<string | null>;
  /** How the column is an identity column. */
  identity?: Before<IdentityKind | null>;
  /** The generated column's expression. */
  generated?: Before<string | null>;
  /** The collation, where it differs from the type's default. */
  collation?: Before<string | null>;
}

/** A kept column whose fields changed: one change for the column, with every changed field. */
export interface ColumnChanged {
  /** The change's kind. */
  type: 'column-changed';
  /** The table, by its later name. */
  table: TableName;
  /** The column, by its later name. */
  column: string;
  /** The fields that differ; at least one. */
  fields: ColumnFieldChanges;
}

/**
 * A constraint the later snapshot's table has and the earlier one's lacks. In one database, not
 * one that only got a new oid: a removal and an addition of the same name, definition, kind and
 * flags are dropped.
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
 * one that only got a new oid: see `ConstraintAdded`.
 */
export interface ConstraintRemoved {
  /** The change's kind. */
  type: 'constraint-removed';
  /** The table, by its later name. */
  table: TableName;
  /** The constraint that is gone, with every field it had. */
  constraint: SnapshotConstraint;
}

/** A constraint kept under another name (same table, same oid); in one database only. */
export interface ConstraintRenamed {
  /** The change's kind. */
  type: 'constraint-renamed';
  /** The table, by its later name. */
  table: TableName;
  /** The constraint's oid, the same in both snapshots. */
  oid: number;
  /** The constraint's name before. */
  before: string;
  /** The constraint's name after. */
  after: string;
}

/**
 * The fields of a constraint that can differ: its covered `columns`, the foreign key's
 * `references` (the table and its columns), `onUpdate`, `onDelete` and `match`, `deferrable`,
 * `deferred`, `validated`, a check's stored form (`check`), and its printed `definition`, which
 * counts only across two databases.
 */
export type ConstraintField =
  | 'columns'
  | 'references'
  | 'onUpdate'
  | 'onDelete'
  | 'match'
  | 'deferrable'
  | 'deferred'
  | 'validated'
  | 'check'
  | 'definition';

/**
 * A kept constraint whose fields changed: one change for the constraint. Within one database a
 * field counts when what PostgreSQL stores for it differs, so a definition that was reprinted
 * because a column it uses was renamed is no change; across two, when the printed definition,
 * `deferrable`, `deferred` or `validated` differ.
 */
export interface ConstraintChanged {
  /** The change's kind. */
  type: 'constraint-changed';
  /** The table, by its later name. */
  table: TableName;
  /** The constraint, by its later name. */
  constraint: string;
  /** The fields that differ; at least one. */
  fields: ConstraintField[];
  /** The printed definition before and after, which is what a person is shown. */
  definition: Before<string>;
}

/** One difference between two snapshots. */
export type Change =
  | TableAdded
  | TableRemoved
  | TableRenamed
  | TableMoved
  | TableKindChanged
  | ColumnAdded
  | ColumnRemoved
  | ColumnRenamed
  | ColumnChanged
  | ConstraintAdded
  | ConstraintRemoved
  | ConstraintRenamed
  | ConstraintChanged;
