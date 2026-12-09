// The shape of a snapshot: a database's structure as PostgreSQL holds it, with the ids that tell a
// rename from a drop, and the tables it leaves out. Plain data only (numbers, strings, booleans,
// null and arrays), as a snapshot goes into a review record

/** Whether a table is a plain one (`relkind` `r`) or a partitioned one (`p`). */
export type TableKind = 'table' | 'partitioned';

/** How a column is an identity column, from `attidentity`; `null` for a column that is not one. */
export type IdentityKind = 'always' | 'by default';

/**
 * How a generated column holds its value, from `attgenerated`: `stored` is written with the row,
 * `virtual` (PostgreSQL 18 and later) is computed when read and stores nothing. `null` for a
 * column that is not generated.
 */
export type GeneratedKind = 'stored' | 'virtual';

/**
 * A type an extension made, as a table's portable forms name it: what a comparison across two
 * databases uses, as the extension may sit in another schema in each.
 */
export interface ExtensionType {
  /** The extension's name (`citext`, `vector`). */
  extension: string;
  /**
   * The type as `format_type` prints it, without the schema the extension sits in: `citext` for
   * `extensions.citext`, `citext[]` for `public.citext[]`, `vector(3)` for `extensions.vector(3)`.
   * A type in `pg_catalog` is printed without one already.
   */
  type: string;
}

/**
 * One column of a table, as PostgreSQL holds it. The printed fields (`type`, `default`,
 * `generated`, `collation`) are what a person is shown; the stored ones (`typeOid` and the fields
 * after it) are what a comparison within one database uses, as the printed text follows the
 * renaming of other objects.
 */
export interface SnapshotColumn {
  /**
   * The column's number in its table (`attnum`). It survives a rename; a column dropped and added
   * again under the same name gets a new one.
   */
  attnum: number;
  /** The column's name. */
  name: string;
  /**
   * Its type as PostgreSQL writes it (`format_type`): `integer`, `character varying(20)`,
   * `numeric(10,2)`, `text[]`; a type outside `pg_catalog` is schema-qualified only where
   * `format_type` does so.
   */
  type: string;
  /**
   * Whether the column refuses null (`attnotnull`). PostgreSQL 18 sets it for a NOT NULL added
   * NOT VALID too: `notNullValidated` tells those apart (as of 2026-11-25).
   */
  notNull: boolean;
  /**
   * Whether PostgreSQL has checked the rows already there against the column's NOT NULL (the
   * `convalidated` of its NOT NULL constraint row, `pg_constraint` `contype` `n`); false only for
   * a NOT NULL added NOT VALID (PostgreSQL 18 and later). True for a column that is not NOT NULL,
   * and on 15 to 17, which keep no such row. NOT NULL is never a constraint of the snapshot.
   */
  notNullValidated: boolean;
  /** The default as `pg_get_expr` writes it; `null` for none, and for a generated column. */
  default: string | null;
  /** How it is an identity column; `null` for a column that is not one. */
  identity: IdentityKind | null;
  /**
   * The expression a generated column is computed from, as `pg_get_expr` writes it, for a stored
   * and a virtual one alike (a virtual column's is read since 2026-11-25); `null` for a column
   * that is not generated. `generatedKind` says which.
   */
  generated: string | null;
  /**
   * How a generated column holds its value (`attgenerated`): `stored` or `virtual`; `null` for a
   * column that is not generated, so it is `null` exactly when `generated` is. Not the stored form
   * of the expression, which is `generatedStored`.
   */
  generatedKind: GeneratedKind | null;
  /** The column's collation, only where it differs from its type's default; else `null`. */
  collation: string | null;
  /**
   * The type's `oid` (`atttypid`). It stays when another object is renamed, while the printed
   * `type` follows the rename. Oids compare only within one database; they differ between two.
   */
  typeOid: number;
  /**
   * The type's modifier (`atttypmod`): the length of `varchar(20)`, the precision of
   * `numeric(10,2)`; -1 for none. Compared with `typeOid`, within one database.
   */
  typeModifier: number;
  /**
   * The collation's `oid` (`attcollation`), 0 for a type that has none and the default
   * collation's for one that has; the printed `collation` only names where it differs from the
   * type's. Compares only within one database.
   */
  collationOid: number;
  /**
   * The default as PostgreSQL stores it (`pg_attrdef.adbin` as text, its `:location` fields
   * removed): names are oids and attnums there, so it stays when a column or a sequence is
   * renamed, while the printed `default` follows. `null` for none and for a generated column.
   * Compares only within one database.
   */
  defaultStored: string | null;
  /**
   * The generated column's expression as PostgreSQL stores it (the stored form of `generated`,
   * not the `stored` kind of `generatedKind`), in the form of `defaultStored`, for a stored and a
   * virtual column alike; `null` for a column that is not generated. Compares only within one
   * database.
   */
  generatedStored: string | null;
}

/**
 * The kind of a constraint, from `contype`. NOT NULL is not one: PostgreSQL 15 to 17 keep it
 * apart, and 18 keeps a row for it in `pg_constraint` that the snapshot leaves out and reads as a
 * property of its column (`SnapshotColumn.notNull` and `notNullValidated`, as of 2026-11-25).
 */
export type ConstraintKind = 'primary-key' | 'unique' | 'foreign-key' | 'check' | 'exclusion';

/** What a foreign key does on update or delete, from `confupdtype` and `confdeltype`. */
export type ReferentialAction = 'no action' | 'restrict' | 'cascade' | 'set null' | 'set default';

/** How a foreign key matches a null in a composite key, from `confmatchtype`. */
export type MatchType = 'simple' | 'full' | 'partial';

/** The table a foreign key points at, and how. */
export interface ConstraintReference {
  /** The referenced table's `oid`. It compares only within one database. */
  tableOid: number;
  /** The name of the referenced table's schema. */
  namespace: string;
  /** The referenced table's name. */
  name: string;
  /** The referenced columns' attnums (`confkey`), in the key's order. */
  columns: number[];
  /** What happens to this table's rows when a referenced key is updated (`ON UPDATE`). */
  onUpdate: ReferentialAction;
  /** What happens to this table's rows when a referenced row is deleted (`ON DELETE`). */
  onDelete: ReferentialAction;
  /**
   * The attnums of the columns `ON DELETE SET NULL (...)` or `SET DEFAULT (...)` acts on
   * (`confdelsetcols`, PostgreSQL 15 and later), as PostgreSQL stores them; empty when the action
   * names no columns. The list is a set: a comparison does not read its order.
   */
  onDeleteColumns: number[];
  /** How a null in a composite key is matched (`MATCH`). */
  match: MatchType;
}

/**
 * One constraint of a table, from `pg_constraint`. The printed `definition` is what a person is
 * shown; the other fields are what PostgreSQL stores, which a comparison within one database uses,
 * as the printed text follows the renaming of a column.
 */
export interface SnapshotConstraint {
  /**
   * The constraint's `oid`. It survives a rename of the constraint and of the columns it uses; a
   * constraint dropped and added again under its name gets a new one, and so does one that uses a
   * column whose type is changed (`ALTER COLUMN TYPE` rebuilds it). Compares only within one
   * database.
   */
  oid: number;
  /** The constraint's name. */
  name: string;
  /** Its kind. */
  kind: ConstraintKind;
  /** Its definition as `pg_get_constraintdef` writes it, `NOT VALID` and `DEFERRABLE` included. */
  definition: string;
  /**
   * The attnums of the table's columns it covers (`conkey`), in the key's order; 0 stands for an
   * expression of an exclusion constraint. Empty for a check over no column.
   */
  columns: number[];
  /** Whether it may be deferred to the end of a transaction (`condeferrable`). */
  deferrable: boolean;
  /** Whether it is deferred until then by default (`condeferred`). */
  deferred: boolean;
  /**
   * Whether PostgreSQL has checked the rows already there (`convalidated`); false for NOT VALID,
   * and for NOT ENFORCED, which is never validated.
   */
  validated: boolean;
  /**
   * Whether PostgreSQL checks rows against it (`conenforced`, PostgreSQL 18 and later); false for
   * a NOT ENFORCED constraint. True for every constraint on 15 to 17, which have no such column.
   * With `validated` it makes three states: enforced and validated, enforced and NOT VALID, and
   * NOT ENFORCED (`validated` false too).
   */
  enforced: boolean;
  /** The table a foreign key points at; `null` for any other kind. */
  references: ConstraintReference | null;
  /**
   * A check's expression as PostgreSQL stores it (`conbin` as text, its `:location` fields
   * removed): it names columns by attnum, so it stays when a column is renamed. `null` for any
   * other kind. Compares only within one database.
   */
  checkStored: string | null;
  /**
   * Whether a check is NO INHERIT (`connoinherit`), so `INHERITS` children and partitions do not
   * get it; false for every other kind (PostgreSQL sets the column for them by its own rules,
   * which say nothing a person wrote).
   */
  noInherit: boolean;
  /**
   * The `oid` of the index that backs a primary key, unique or exclusion constraint
   * (`conindid`); `null` for any other kind, a foreign key's `conindid` being the referenced
   * table's index. The snapshot leaves that index out of `indexes`. `ADD CONSTRAINT ... USING
   * INDEX` adopts an existing index under this oid (renamed to the constraint's name), which a
   * comparison within one database uses to tell it from an index dropped. Compares only within
   * one database.
   */
  backingIndexOid: number | null;
}

/**
 * One index of a table, from `pg_index`, for an index no constraint backs: a primary key, a unique
 * or an exclusion constraint creates its own index, which the constraint tells (as of 2026-11-12).
 * The printed `definition` is what a person is shown; the other fields are what PostgreSQL stores,
 * which a comparison within one database uses, as the printed text follows the renaming of a
 * column or a table.
 */
export interface SnapshotIndex {
  /**
   * The index's `oid`. It survives a rename of the index, of its columns and of its table; an index
   * dropped and created again under its name gets a new one, and so does one over a column whose
   * type is changed (`ALTER COLUMN TYPE` rebuilds it, as of 2026-11-12). Compares only within one
   * database.
   */
  oid: number;
  /** The index's name. */
  name: string;
  /** Its definition as `pg_get_indexdef` writes it: the `CREATE INDEX` statement that makes it. */
  definition: string;
  /**
   * Its access method (`pg_am.amname`): `btree`, `hash`, `gin`, `gist`, `brin` or `spgist`, or the
   * name of one an extension adds.
   */
  method: string;
  /** Whether it refuses duplicates (`indisunique`). */
  unique: boolean;
  /**
   * The attnums of the table's columns it is keyed on (`indkey`, the first `indnkeyatts`), in key
   * order; 0 stands for an expression, which `expressionsStored` holds.
   */
  columns: number[];
  /** The attnums of the columns it carries in `INCLUDE`, in order; empty for none. */
  includes: number[];
  /**
   * The expressions of its key as PostgreSQL stores them (`indexprs` as text, its `:location`
   * fields removed): it names columns by attnum, so it stays when a column is renamed. `null` for
   * an index over columns only. Compares only within one database.
   */
  expressionsStored: string | null;
  /**
   * Its `WHERE` condition as PostgreSQL stores it (`indpred`, in the form of
   * `expressionsStored`); `null` for an index over all rows. Compares only within one database.
   */
  predicateStored: string | null;
  /** Whether a unique index counts nulls as equal (`indnullsnotdistinct`). */
  nullsNotDistinct: boolean;
  /**
   * Whether the index is usable (`indisvalid`): a `CREATE INDEX CONCURRENTLY` that failed leaves an
   * invalid one, which queries ignore and writes still keep up to date.
   */
  valid: boolean;
  /**
   * Its storage options (`pg_class.reloptions` of the index, such as `fillfactor=50`), sorted in
   * byte order; `null` for none. `ALTER INDEX ... SET (...)` changes them and keeps the `oid`.
   */
  options: string[] | null;
}

/** The partitioned table a partition belongs to. */
export interface SnapshotParent {
  /** The parent's `oid`. It survives a rename. Compares only within one database. */
  oid: number;
  /** The name of the parent's schema. */
  namespace: string;
  /** The parent's name. */
  name: string;
  /**
   * The partition's bounds as PostgreSQL prints them (`pg_get_expr` of `relpartbound`), such as
   * `FOR VALUES FROM (1) TO (10)`, `FOR VALUES IN ('a', 'b')`,
   * `FOR VALUES WITH (modulus 4, remainder 0)` or `DEFAULT`. The print is under the read's pinned
   * settings, as a date in a bound is printed by `DateStyle`. Two partitions of one parent that
   * cover another range differ here.
   */
  bound: string;
}

/**
 * A copy PostgreSQL keeps on a table for another table's constraint or index (as of 2026-11-13):
 * a partition's copy of its parent's primary key, unique key, foreign key or index, or the
 * foreign key a referencing table gets for each partition of the table it points at. Only what
 * tells it apart is read; no definition is printed for a clone.
 */
export interface SnapshotClone {
  /**
   * The clone's `oid`. It stays when the clone becomes the table's own, as a partition is
   * detached, and when the table's own becomes a clone, as one is attached. Compares only within
   * one database.
   */
  oid: number;
  /** The clone's name. */
  name: string;
}

/**
 * One column's forms for a comparison across two databases, read with the schemas of extensions on
 * the `search_path` (`PORTABLE_COLUMNS`): never shown to a person and never in the JSON record
 * (as of 2026-12-09).
 */
export interface PortableColumn {
  /** The column's name, which ties this entry to its `SnapshotColumn`. */
  name: string;
  /**
   * The extension that made the column's type, and the type without its schema, for a type an
   * extension made, or an array or a multirange of one (`citext[]`); `null` for any other, a domain
   * over an extension's type included, as a person made the domain.
   */
  extensionType: ExtensionType | null;
  /**
   * The default expression printed under the portable path, so an extension's objects and the
   * objects of the schemas compared come without their schema; `null` exactly where
   * `SnapshotColumn.default` is.
   */
  default: string | null;
  /**
   * The generation expression printed under the portable path; `null` exactly where
   * `SnapshotColumn.generated` is.
   */
  generated: string | null;
  /**
   * The objects the default or the generation expression depends on, each named by what it is and
   * where it is, in byte order and without duplicates: `extension "uuid-ossp" function
   * uuid_generate_v4()` for an extension's object (its schema left out), `function
   * public.norm(text)` for any other, schema included. The printed text alone would pass a
   * person's own function moved to another schema; this tells it apart. A whole relation (a
   * sequence a `nextval` names, the table a `regclass` literal names) is named by its schema alone,
   * `relation public`, its name left out so the entry stays the same when a sequence keeps its old
   * name after a rename, or by the extension and its name if one owns it. The table's own columns
   * are left out.
   */
  uses: string[];
}

/**
 * One constraint's forms for a comparison across two databases, read with the schemas of
 * extensions on the `search_path` (`PORTABLE_CONSTRAINTS`): never shown to a person and never in
 * the JSON record (as of 2026-12-10).
 */
export interface PortableConstraint {
  /** The constraint's name, which ties this entry to its `SnapshotConstraint`. */
  name: string;
  /**
   * `pg_get_constraintdef` printed under the portable path, so an extension's objects and the
   * objects of the schemas compared come without their schema.
   */
  definition: string;
  /**
   * The objects the constraint depends on, each named as `PortableColumn.uses` names them, in byte
   * order and without duplicates: a check's functions, operators and types; a foreign key's
   * equality operator and the index of the key it references (a whole relation, named by its
   * schema alone, `relation public`, or by the extension and the table when the index belongs to a
   * table an extension owns, `extension postgis relation spatial_ref_sys`); for a primary key, a
   * unique or an exclusion constraint, the operator classes and a person's collation of the index
   * that backs it (its link to a partitioned parent's index is no use of an object); and a
   * constraint's operators from `conexclop`: an exclusion's, and, on PostgreSQL 18, those of a
   * key `WITHOUT OVERLAPS`. The printed text alone would pass a person's own object moved to
   * another schema; this tells it apart. The constraint's own table and its columns are left out.
   */
  uses: string[];
}

/**
 * One index's forms for a comparison across two databases, read with the schemas of extensions on
 * the `search_path` (`PORTABLE_INDEXES`): never shown to a person and never in the JSON record
 * (as of 2026-12-10).
 */
export interface PortableIndex {
  /** The index's name, which ties this entry to its `SnapshotIndex`. */
  name: string;
  /**
   * `pg_get_indexdef` printed under the portable path, so an extension's objects and the objects
   * of the schemas compared come without their schema.
   */
  definition: string;
  /**
   * The objects the index depends on, each named as `PortableColumn.uses` names them, in byte
   * order and without duplicates: the operator classes of its keys (an extension's default one
   * too), a collation that is not the column's default, and the functions, operators and types of
   * its expressions and its `WHERE` condition. The printed text alone would pass a person's own
   * object moved to another schema; this tells it apart. The index's columns and its table are
   * left out.
   */
  uses: string[];
}

/**
 * What a comparison across two databases reads beside the printed forms, as an extension may sit
 * in another schema in each (as of 2026-12-10): the columns' (`PortableColumn`), the constraints'
 * (`PortableConstraint`) and the indexes' (`PortableIndex`).
 */
export interface PortableForms {
  /** One entry for each column of the table, in `attnum` order, as `columns` holds them. */
  columns: PortableColumn[];
  /** One entry for each constraint of the table, in the order `constraints` holds them. */
  constraints: PortableConstraint[];
  /** One entry for each index of the table, in the order `indexes` holds them. */
  indexes: PortableIndex[];
}

/** One table of a snapshot. */
export interface SnapshotTable {
  /**
   * The table's `oid`. It survives a rename; a table dropped and created again gets a new one.
   */
  oid: number;
  /** The name of the schema the table is in. */
  namespace: string;
  /** The table's name. */
  name: string;
  /** Whether it is a plain or a partitioned table; a partition is a table of its own. */
  kind: TableKind;
  /**
   * The partitioned table this table is a partition of (`relispartition`, with its one parent in
   * `pg_inherits`); `null` for a table that is not a partition, an `INHERITS` child included. A
   * partition that is itself partitioned names its direct parent. A partition whose
   * `DETACH PARTITION ... CONCURRENTLY` is half done (`inhdetachpending`) counts as detached.
   */
  partitionOf: SnapshotParent | null;
  /**
   * How a partitioned table is split, as `pg_get_partkeydef` prints it (`RANGE (ts)`,
   * `LIST (region)`, `HASH (id)`), so a table can be made again with its `PARTITION BY`; `null`
   * for a table that is not partitioned (as of 2026-11-30).
   */
  partitionKey: string | null;
  /** Its columns in `attnum` order, dropped and system columns left out. */
  columns: SnapshotColumn[];
  /**
   * Its constraints, ordered by name in byte order. They include what a partition or an `INHERITS`
   * child receives from its parent without a clone, such as a check (`conislocal` false), but not
   * the clones PostgreSQL makes on a partition of its parent's primary key, unique key or foreign
   * key, nor of a foreign key to a partitioned table (`conparentid` set), as of 2026-11-12: those
   * are in `clonedConstraints`.
   */
  constraints: SnapshotConstraint[];
  /**
   * Its indexes that no constraint backs, ordered by name in byte order. A partitioned table's
   * index is listed once, on the table that declares it: the copy PostgreSQL attaches on each
   * partition (`relispartition`) is left out, so adding a partition adds no index; an index a
   * partition declares for itself is its own (as of 2026-11-12). The copies are in
   * `clonedIndexes`.
   */
  indexes: SnapshotIndex[];
  /**
   * The constraints PostgreSQL keeps on this table as copies of another's (`conparentid` set, of
   * the kinds `constraints` holds), ordered by name in byte order; none of them is in
   * `constraints`. A comparison uses them to tell a copy that became the table's own, or the other
   * way, from a constraint added or removed.
   */
  clonedConstraints: SnapshotClone[];
  /**
   * The indexes PostgreSQL keeps on this table as copies of another's (`relispartition`) that no
   * primary key, unique or exclusion constraint backs, ordered by name in byte order; none of them
   * is in `indexes`. A backing index is told by its constraint, also when that is a clone.
   */
  clonedIndexes: SnapshotClone[];
  /**
   * The forms a comparison across two databases reads beside the printed ones; never shown to a
   * person and never in the JSON record (as of 2026-12-09).
   */
  portable: PortableForms;
}

/** One label of an enum type, with the id that tells a rename of the label from a new one. */
export interface SnapshotEnumLabel {
  /**
   * The label's `oid` (`pg_enum.oid`). It survives `ALTER TYPE ... RENAME VALUE`; a label added
   * gets a new one. Compares only within one database.
   */
  oid: number;
  /** The label's text. */
  label: string;
}

/** One enum type of a snapshot. */
export interface SnapshotEnum {
  /** The type's `oid`. It survives a rename and a move to another schema. */
  oid: number;
  /**
   * The `oid` of the type's array type (`pg_type.typarray`), which a column of `name[]` has as its
   * `typeOid`. Like `oid`, it compares only within one database.
   */
  arrayOid: number;
  /** The name of the schema the type is in. */
  namespace: string;
  /** The type's name. */
  name: string;
  /** Its labels in their order (`enumsortorder`). */
  labels: SnapshotEnumLabel[];
}

/**
 * Why a table is left out of a snapshot: it is in bfloo's own namespace, an extension created it
 * (named), or a migration tool keeps it as its bookkeeping (named).
 */
export type LeftOutWhy = LeftOutBfloo | LeftOutExtension | LeftOutBookkeeping;

/** A table in bfloo's own namespace. */
export interface LeftOutBfloo {
  /** The reason: the table is in the `bfloo` namespace. */
  why: 'bfloo';
}

/** A table an extension created. */
export interface LeftOutExtension {
  /** The reason: an extension created the table. */
  why: 'extension';
  /** The extension's name. */
  extension: string;
}

/** A migration tool's bookkeeping table. */
export interface LeftOutBookkeeping {
  /** The reason: a migration tool keeps the table. */
  why: 'bookkeeping';
  /**
   * The tool, as a person knows it (`Prisma`), or every tool that shares the table's name
   * (`Rails, golang-migrate, dbmate and Ecto`, for `schema_migrations`), in one string.
   */
  tool: string;
}

/** Where a table left out sits. */
export interface LeftOutPlace {
  /** The name of the table's schema. */
  namespace: string;
  /** The table's name. */
  name: string;
}

/** One table a snapshot leaves out, with why, so the gate can show what it did not compare. */
export type SnapshotLeftOut = LeftOutPlace & LeftOutWhy;

/** One migration tool's bookkeeping table, matched exactly by name, in any namespace. */
export interface BookkeepingTable {
  /**
   * The tool that keeps the table, as a person knows it; every tool that shares the name, if
   * several.
   */
  tool: string;
  /** The table's name. */
  name: string;
}

/**
 * One kind of thing a snapshot reads or does not read, as a person reads it and as a machine names
 * it (as of 2026-11-23).
 */
export interface SnapshotScopeItem {
  /** The word a report says it with, in the plural: `enum types`. */
  word: string;
  /** The stable name the review and gate records hold, in snake_case: `enum_types`. */
  name: string;
  /**
   * What the word covers, in plain words with no stop at the end: `the labels and their order`.
   * The pull request comment and the manual say it beside the word; the terminal says the word
   * only (as of 2026-12-04).
   */
  covers: string;
}

/** One session setting the snapshot read pins, because it changes how PostgreSQL prints. */
export interface PrintSetting {
  /** The setting's name, as `set_config` takes it. */
  name: string;
  /** The value it is pinned to for the read. */
  value: string;
  /**
   * What the setting changes in what PostgreSQL prints, with an example. It is for a person
   * reading the table; no code reads it.
   */
  changes: string;
}

/**
 * How a reference refers (as of 2026-11-28): one value for each kind. The words each is said in
 * are in `REFERENCE_KINDS`.
 */
export type ReferenceKind =
  | 'foreign_key'
  | 'column_type'
  | 'default'
  | 'generated_expression'
  | 'collation'
  | 'check'
  | 'index'
  | 'partition'
  | 'inherits'
  | 'table_type'
  | 'depends_on';

/** One row of `REFERENCE_KINDS`: a kind's value and its words. */
export interface ReferenceKindRow {
  /** The kind's value. */
  kind: ReferenceKind;
  /** The words a report says it in, before the referrer's name when `named`. */
  words: string;
  /** Whether the words end with the referring constraint's or index's name (`check <name>`). */
  named: boolean;
}

/** The object of a compared schema that refers, as a snapshot names it. */
export interface ReferenceReferrer {
  /** The referring table's schema. */
  schema: string;
  /** The referring table's name. */
  table: string;
  /**
   * The referring columns, in order: the column of a column's type, default, generated expression
   * or collation, and the columns of a foreign key. Empty when the table itself refers (a
   * partition, an `INHERITS` child, a typed table), and for a check, an index or any other
   * constraint.
   */
  columns: string[];
  /**
   * The name of the foreign key, check or other constraint, or of the index, that refers; null
   * for a column or a table.
   */
  name: string | null;
}

/** The object in a schema that is not compared that is referred to, as a snapshot names it. */
export interface ReferenceTarget {
  /** The target's schema. */
  schema: string;
  /**
   * The target's name in parts, as a tree draws it: a table and its column (`users`, `id`), a
   * foreign key's columns as one part (`users`, `(id, tenant_id)`), a type (`citext`), a function
   * with its argument types (`is_slug(text)`), an operator class, a sequence or a collation, each
   * one part. An operator class, an operator family or a collation is named by its name alone, so
   * two of one name in one schema (an operator class for each access method) are one target.
   */
  name: string[];
}

/**
 * A reference from an object a snapshot reads, in a schema it compared, onto an object in a schema
 * it did not (as of 2026-11-28): read from PostgreSQL's dependency records (`REFERENCES`), one for
 * each referrer, kind and target.
 */
export interface SnapshotReference {
  /** How it refers. */
  kind: ReferenceKind;
  /** What refers. */
  referrer: ReferenceReferrer;
  /** What is referred to. */
  target: ReferenceTarget;
}

/**
 * A database's tables, columns, constraints, indexes and enum types at one moment, in the schemas
 * the read was given, without what every comparison leaves out (as of 2026-11-12): bfloo's own
 * namespace, the tables and enum types extensions created and the migration tools' bookkeeping
 * tables (`BOOKKEEPING_TABLES`).
 */
export interface Snapshot {
  /** The tables of the schemas given, ordered by namespace and then name. */
  tables: SnapshotTable[];
  /**
   * The enum types of the schemas given, bfloo's and the ones an extension made left out,
   * ordered by namespace and then name. Unlike a table left out, one left out is not recorded.
   */
  enums: SnapshotEnum[];
  /** The tables left out and why, ordered by namespace and then name; none is also in `tables`. */
  leftOut: SnapshotLeftOut[];
  /**
   * The schemas the database has, empty ones included, whether the read was given them or not:
   * every one that PostgreSQL does not own and that is not bfloo's own (`OWN_SCHEMAS`), in byte
   * order (as of 2026-11-28). Not the schemas the snapshot compares: `tables`, `enums` and
   * `leftOut` hold only the ones it was given.
   */
  schemas: string[];
  /**
   * The references from the kept tables' objects onto objects in schemas that are not compared,
   * sorted by the target's schema and name, then the referrer's schema, table, columns and name,
   * in byte order, so the same database gives the same list every time (as of 2026-11-28).
   */
  references: SnapshotReference[];
}
