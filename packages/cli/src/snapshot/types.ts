// The shape of a snapshot: a database's structure as PostgreSQL holds it, with the ids that tell a
// rename from a drop, and the tables it leaves out. Plain data (numbers, strings, booleans, null,
// arrays and, in the parsed trees and the identities a comparison across two databases reads, maps
// that no record holds: a review record keeps neither snapshot, as of 2026-12-10)

import type { NodeValue } from '../lib/node-tree/types.ts';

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
   * The types under the column's domain, for a column of a domain or of an array of one: each
   * type the domain is over as `format_type` writes it (`pg_type.typbasetype` and `typtypmod`),
   * from the column's domain down to the first type that is no domain, joined by ` over `:
   * `integer` for a domain over integer, `public.d1 over integer` for a domain over a domain over
   * integer, and the same for `public.d[]`; `null` for any other column. It names what `type`
   * does not when a domain is made again over another type (as of 2026-12-19).
   */
  typeOver: string | null;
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
   * The default as PostgreSQL stores it (`pg_attrdef.adbin`), as the form `bfloo review`
   * compares (`readExpression`, as of 2026-12-10): the stored tree walked with every id, attribute
   * number and constant byte kept as it is, and written as one string. What the tree holds for no
   * meaning of its own is left out (a position in the SQL, how a cast was written, a derived
   * id), so `x::bigint` and `int8(x)` give the same string, and so do two spellings of one
   * expression. Names are oids and attnums there, so it stays when a column or a sequence is
   * renamed, while the printed `default` follows. A tree that cannot be read (a node the server's
   * major has no table for) is the stored text with every `:location` removed, so it is still
   * compared as it stands; that form never equals a read one. `null` for none and for a generated
   * column. Compares only within one database.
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
  /**
   * The names of the referenced columns, one for each of `columns` in the same order, read with
   * them from the referenced table's own columns, in a schema the run compares or not. The record
   * writes these in place of `columns`.
   */
  columnNames: string[];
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
  /**
   * The names of `onDeleteColumns`, one for each in the same order; empty where it is. The record
   * writes these in place of `onDeleteColumns`.
   */
  onDeleteColumnNames: string[];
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
   * expression of an exclusion constraint, or a check's reference to the whole row. Empty for a
   * check over no column.
   */
  columns: number[];
  /**
   * The names of `columns`, one for each in the same order, read with them from the same catalog
   * row: a column's own name, for an exclusion constraint's expression (0 in `columns`) the
   * expression as PostgreSQL prints it alone, and for a check's reference to the whole row (0 too)
   * the table's name and `.*`, as PostgreSQL prints that reference (`t.*`). The record writes these in place of `columns`, so a
   * reader never needs a column's number.
   */
  columnNames: string[];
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
   * A check's expression as PostgreSQL stores it (`conbin`), in the form of
   * `SnapshotColumn.defaultStored`: it names columns by attnum, so it stays when a column is
   * renamed. `null` for any other kind. Compares only within one database.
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
  /**
   * What that index stores of the table's columns beside `columns` (as of 2026-12-24); `null`
   * exactly where `backingIndexOid` is.
   */
  backingStored: BackingStored | null;
}

/**
 * What the index behind a primary key, a unique or an exclusion constraint stores of the table's
 * columns beside the ones the constraint covers (as of 2026-12-24), as {@link SnapshotIndex} holds
 * it of an index of its own. Compares only within one database.
 */
export interface BackingStored {
  /** The attnums of the columns it carries in `INCLUDE`, in order; empty for none. */
  includes: number[];
  /** An exclusion constraint's expressions as PostgreSQL stores them; `null` for none. */
  expressions: string | null;
  /** An exclusion constraint's `WHERE` condition as PostgreSQL stores it; `null` for none. */
  predicate: string | null;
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
  /**
   * The names of the key `columns`, one for each in the same order, read with them from the same
   * catalog row: a plain key's column name, an expression key as PostgreSQL prints it alone
   * (`lower(status)`). The record writes these in place of `columns`.
   */
  keyNames: string[];
  /** The attnums of the columns it carries in `INCLUDE`, in order; empty for none. */
  includes: number[];
  /**
   * The names of `includes`, one for each in the same order; empty for none. The record writes
   * these in place of `includes`.
   */
  includeNames: string[];
  /**
   * The expressions of its key as PostgreSQL stores them (`indexprs`, a list of them), in the form
   * of `SnapshotColumn.defaultStored`: it names columns by attnum, so it stays when a column is
   * renamed. `null` for an index over columns only. Compares only within one database.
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
 * How the server writes a number in memory, which a constant's bytes depend on (as of
 * 2026-12-10): `little` or `big` as read from a constant the server stored itself
 * (`readByteOrder`), `unknown` when that constant was not found or reads as neither.
 */
export type ByteOrder = 'little' | 'big' | 'unknown';

/** A stored expression that was read whole (as of 2026-12-10). */
export interface TreeFound {
  /** The parsed tree, every node and field of which the server's table of nodes knows. */
  tree: NodeValue;
}

/** A stored expression that cannot be read (as of 2026-12-10). */
export interface TreeProblem {
  /**
   * Why: the node and the field the table lacks, that the text did not parse, or that the
   * server's major has no table.
   */
  problem: string;
}

/**
 * One stored expression as a comparison across two databases reads it: the parsed tree, or why it
 * cannot be read (as of 2026-12-10). A tree is one the server's table of nodes knows whole, so a
 * walk of it with other keys only meets what those keys answer.
 *
 * | Form                | When                                                                    |
 * | ------------------- | ----------------------------------------------------------------------- |
 * | {@link TreeFound}   | The text parsed, and every node and field in it is in the major's table |
 * | {@link TreeProblem} | The text did not parse, or the table lacks a node or a field of it      |
 */
export type StoredTree = TreeFound | TreeProblem;

/** The trees of one column, tied to its `SnapshotColumn` by `name`. */
export interface ColumnTrees {
  /** The column's name. */
  name: string;
  /** The default's stored tree (`pg_attrdef.adbin`); `null` exactly where `defaultStored` is. */
  default: StoredTree | null;
  /**
   * The generation expression's stored tree; `null` exactly where `generatedStored` is.
   */
  generated: StoredTree | null;
}

/**
 * What an index stores for each of its key columns beside its expressions and its condition (as of
 * 2026-12-10), as `pg_index` and the index's own `pg_attribute` rows keep it: one entry for each
 * key column (`indnkeyatts` of them), never for an `INCLUDE` column. An index of a table and the
 * index behind a primary key, a unique or an exclusion constraint hold it alike.
 */
export interface IndexKeys {
  /** The operator class of each key column (`indclass`). */
  operatorClasses: number[];
  /** The collation of each key column (`indcollation`). */
  collations: number[];
  /** The options of each key column (`indoption`): the flag bits for descending and nulls first. */
  keyOptions: number[];
  /**
   * The options of each key column's operator class (`pg_attribute.attoptions` of the index's own
   * column, such as `siglen=64` for `gist_trgm_ops`), each column's sorted in byte order and `[]`
   * for a column whose operator class has none. They are the only place PostgreSQL keeps them.
   */
  classOptions: string[][];
  /** The key's expressions as a stored list (`indexprs`); `null` for a key of columns only. */
  expressions: StoredTree | null;
  /** The `WHERE` condition's stored tree (`indpred`); `null` for none. */
  predicate: StoredTree | null;
}

/**
 * The catalog an object a printed key, condition, check or equality refers to is from (as of
 * 2026-12-11; a constraint's too since 2026-12-12).
 */
export type PrintedCatalog = 'function' | 'operator' | 'type' | 'collation';

/**
 * The ids of what an index's printed keys and condition, or a constraint's printed check and
 * equality, refer to, a set for each catalog (as of 2026-12-12).
 */
export type PrintedIds = Record<PrintedCatalog, Set<number>>;

/**
 * One object an index's printed keys or condition, or a constraint's printed check or equality,
 * refer to (as of 2026-12-12), named as the snapshot's pinned `search_path` (`pg_catalog,
 * pg_temp`) prints it, so two databases of one major compare it as text. A replay's snapshot keeps
 * it for the target to check that each name resolves there as it did in the replay.
 *
 * | Field        | Holds                                                                                          |
 * | ------------ | ---------------------------------------------------------------------------------------------- |
 * | `catalog`    | What it is: `function`, `operator`, `type` or `collation`                                      |
 * | `schema`     | The schema it lives in (`pg_namespace.nspname`), also for an object an extension owns          |
 * | `name`       | Its own name (`proname`, `oprname`, `typname`, `collname`), unquoted                           |
 * | `signature`  | Its name with its schema and, for a function or an operator, its argument types                |
 * | `candidates` | The `signature` of every function or operator of its schema and name, itself included, sorted  |
 *
 * A `signature` is quoted as PostgreSQL quotes it (`quote_ident`, `format_type`): a function is
 * `public."normalize"(text)`, an operator `public.###(integer,integer)`, `NONE` standing for the
 * side a prefix operator lacks, a type `public.email_t`, an array type `public.email_t[]`, whose own
 * name is `_email_t`, and a collation `pg_catalog."default"`.
 * `candidates` are sorted in byte order and hold every kind of function (`prokind`: a plain
 * function, an aggregate, a window function and a procedure), as PostgreSQL weighs each of them
 * when it resolves a call by its name and arguments, before it refuses all but a plain function;
 * they are `null` for a type and a collation, which a name alone resolves.
 */
export interface PrintedReference {
  /** What the object is. */
  catalog: PrintedCatalog;
  /** The schema it lives in, unquoted. */
  schema: string;
  /** Its own name, unquoted. */
  name: string;
  /** Its name with its schema and, for a function or an operator, its argument types. */
  signature: string;
  /**
   * The `signature` of every function or operator of the same schema and name, itself included,
   * sorted in byte order; `null` for a type and a collation.
   */
  candidates: string[] | null;
}

/**
 * An index's keys and condition as PostgreSQL prints them under the snapshot's pinned
 * `search_path`, and what they refer to (as of 2026-12-11): the form a later run sends to another
 * database, as the stored trees are only ever compared. Never compared itself, as the text depends
 * on the path, and never in the JSON record.
 *
 * | Field        | Holds                                                                                        |
 * | ------------ | -------------------------------------------------------------------------------------------- |
 * | `keys`       | One entry per key column (`indnkeyatts`): an expression's print, `null` for a plain column    |
 * | `predicate`  | The `WHERE` condition's print; `null` for none                                                |
 * | `references` | Each function, operator, type and collation the keys and the condition refer to, once        |
 *
 * A key prints as `pg_get_indexdef(index, n, true)` prints it (`lower(email)`,
 * `public."normalize"(code)`, `(n OPERATOR(public.###) 1)`), every object outside `pg_catalog`
 * with its schema; a key's own collation (`indcollation`) is not in that print. The condition
 * prints as `pg_get_expr(indpred, indrelid, true)` does.
 */
export interface PrintedKeys {
  /** One entry for each key column, in order: the expression's print, or `null` for a column. */
  keys: (string | null)[];
  /** The `WHERE` condition's print; `null` for an index with none. */
  predicate: string | null;
  /**
   * Every function, operator, type and collation the stored trees of the keys and the condition
   * hold, and the collation of each key column (`indcollation`, which no print shows), each once,
   * ordered by catalog (function, operator, type, collation) and then by `signature` in byte
   * order. An id the read could not name is left out: the snapshot's `identities` hold the
   * problem for it, as they name every id of the trees and the rows. A tree that could not be read
   * gives none (its `problem` says why).
   */
  references: PrintedReference[];
}

/**
 * The index behind a primary key, a unique or an exclusion constraint, as a comparison across two
 * databases reads it (as of 2026-12-10): what the constraint's own row does not hold. The key
 * columns are the constraint's `columns`; the index's expressions stand where they hold a 0. Its
 * keys and condition as printed under the pinned path come with it (`printed`, as of 2026-12-11),
 * which no comparison reads.
 */
export interface BackingIndexTrees extends IndexKeys {
  /** The access method's name (`pg_am.amname`): `btree`, `gist`, or one an extension adds. */
  method: string;
  /** The attnums of the `INCLUDE` columns of `indkey`, in order; empty for none. */
  includes: number[];
  /** Whether it counts nulls as equal (`indnullsnotdistinct`). */
  nullsNotDistinct: boolean;
  /**
   * Its storage options (`pg_class.reloptions` of the index, such as `fillfactor=70`), sorted in
   * byte order, as `SnapshotIndex.options` holds an index's; `null` for none.
   */
  options: string[] | null;
  /** Its keys and condition as printed under the pinned path, and what they refer to. */
  printed: PrintedKeys;
}

/**
 * One foreign key column's equality operator (`conpfeqop`, "PK = FK"): the operator's own schema
 * and name, and its input types, each written by `format_type` under the pinned `search_path` (as
 * of 2026-12-12). For an integer column that points at a bigint key the operator is
 * `pg_catalog.=` of `=(bigint,integer)`: `referenced` is `bigint` and `referencing` is `integer`.
 * A side is `null` where the operator's input is a pseudo-type (`anyenum` for an enum column,
 * `anyarray` for an array, `anyrange`, `anyelement`, `record`, ...): a count casts nothing there,
 * the operator taking the column's own type. A side and the operator are `null` too for an
 * operator the catalog has no row for, a bug of the catalog.
 *
 * | Field         | Holds                                                                             |
 * | ------------- | --------------------------------------------------------------------------------- |
 * | `referenced`  | The type on the operator's left, the referenced column's side; `null` for none    |
 * | `referencing` | The type on the operator's right, the referencing column's side; `null` for none  |
 * | `operator`    | The operator's schema and name, unquoted; `null` for an operator with no row      |
 */
export interface PrintedEquality {
  /** The type on the operator's left, the referenced column's side; `null` for no cast. */
  referenced: string | null;
  /** The type on the operator's right, the referencing column's side; `null` for no cast. */
  referencing: string | null;
  /**
   * The operator by its schema (`oprnamespace`) and name (`oprname`), as the count writes it
   * (`OPERATOR(pg_catalog.=)`); `null` for an operator the catalog has no row for.
   */
  operator: PrintedOperatorName | null;
}

/** An operator by its schema and name, unquoted (as of 2026-12-12). */
export interface PrintedOperatorName {
  /** The operator's schema (`oprnamespace`). */
  schema: string;
  /** The operator's name (`oprname`). */
  name: string;
}

/**
 * What a constraint's check and a foreign key's equality are, printed under the snapshot's pinned
 * `search_path`, and what they refer to (as of 2026-12-12): the form a later run sends to another
 * database, as the stored trees are only ever compared. Never compared itself, as the text depends
 * on the path, and never in the JSON record, like `PrintedKeys`.
 *
 * | Field        | Holds                                                                                       |
 * | ------------ | ------------------------------------------------------------------------------------------- |
 * | `check`      | A check's expression as printed; `null` for any other constraint                            |
 * | `equality`   | A foreign key's equality operator types, one entry per key column; empty for any other kind |
 * | `references` | Each function, operator, type and collation the check's tree and the equality refer to      |
 *
 * A check prints as `pg_get_expr(conbin, conrelid, true)` prints it (`price > 0::numeric`,
 * `public.positive(v)`, `w.* IS NOT NULL` for a reference to the table's whole row), every object
 * outside `pg_catalog` with its schema.
 */
export interface PrintedConstraint {
  /** A check's expression as printed; `null` for a constraint that is no check. */
  check: string | null;
  /**
   * The types of each equality operator of a foreign key (`conpfeqop`), one entry for each key
   * column in key order; empty for any other constraint.
   */
  equality: PrintedEquality[];
  /**
   * Every function, operator, type and collation the check's stored tree holds, and the equality
   * operators of a foreign key (`conpfeqop`), each once, ordered by catalog (function, operator,
   * type, collation) and then by `signature` in byte order. The equality's types are not listed
   * as type references: an operator's signature names them (`=(public.citext,public.citext)`),
   * which these references hold. An id the read could not name is left out: the snapshot's
   * `identities` hold the problem for it. A tree that could not be read gives none (its `problem`
   * says why).
   */
  references: PrintedReference[];
}

/**
 * The trees and the ids of one constraint, tied to its `SnapshotConstraint` by `name`. The four
 * lists of operators are `pg_constraint`'s own columns, each as the ids of the operators in order:
 * empty for a constraint that has none. Its check and equality as printed under the pinned path
 * come with it (`printed`, as of 2026-12-12), which no comparison reads but the gate's count.
 */
export interface ConstraintTrees {
  /** The constraint's name. */
  name: string;
  /**
   * Whether it is over a period (`conperiod`, PostgreSQL 18 and later): a foreign key with `PERIOD`
   * or a primary key or unique constraint `WITHOUT OVERLAPS`; false on 15 to 17, where the column
   * does not exist, and for any other constraint (as of 2026-12-10).
   */
  period: boolean;
  /** A check's stored tree (`conbin`); `null` exactly where `checkStored` is. */
  check: StoredTree | null;
  /**
   * The names of the columns a foreign key points at (`confkey` read through the referenced
   * table's columns), in the key's order; empty for any other constraint. A name, as the numbers
   * are the referenced table's own in each database, and the table may be one the snapshot does
   * not hold.
   */
  referencedColumns: string[];
  /**
   * The index behind a primary key, a unique or an exclusion constraint (`conindid`); `null` for
   * any other constraint.
   */
  backing: BackingIndexTrees | null;
  /**
   * The operators that compare a foreign key's referenced column with its referencing column
   * (`conpfeqop`), one for each column of the key.
   */
  primaryForeignEquality: number[];
  /**
   * The operators that compare two values of a foreign key's referenced column (`conppeqop`).
   */
  primaryEquality: number[];
  /**
   * The operators that compare two values of a foreign key's referencing column (`conffeqop`).
   */
  foreignEquality: number[];
  /**
   * The operators of an exclusion constraint (`conexclop`), or of a key `WITHOUT OVERLAPS` on
   * PostgreSQL 18, one for each column.
   */
  exclusion: number[];
  /**
   * Its check and its foreign key's equality as printed under the pinned path, and what they refer
   * to. `readPrintedReferences` puts the references in.
   */
  printed: PrintedConstraint;
}

/**
 * The trees and the ids of one index, tied to its `SnapshotIndex` by `name`: what the index keeps
 * for each column of its key (`IndexKeys`), the expressions and the condition `null` exactly where
 * `expressionsStored` and `predicateStored` are; and its keys and condition as printed under the
 * pinned path (`printed`, as of 2026-12-11), which no comparison reads but the gate's count.
 */
export interface IndexTrees extends IndexKeys {
  /** The index's name. */
  name: string;
  /** Its keys and condition as printed under the pinned path, and what they refer to. */
  printed: PrintedKeys;
}

/** How a partitioned table is split, from `partstrat`. */
export type PartitionStrategy = 'list' | 'range' | 'hash';

/**
 * A partitioned table's key as `pg_partitioned_table` stores it: the strategy, the columns, the
 * operator class and collation of each part, and the expressions' stored tree.
 */
export interface StoredPartitionKey {
  /** How the table is split (`partstrat`). */
  strategy: PartitionStrategy;
  /** The attribute number of each key column (`partattrs`); 0 stands for an expression. */
  columns: number[];
  /** The operator class of each key column (`partclass`). */
  operatorClasses: number[];
  /** The collation of each key column (`partcollation`). */
  collations: number[];
  /** The key's expressions as a stored list (`partexprs`); `null` for a key of columns only. */
  expressions: StoredTree | null;
}

/** What a table's partitioning stores: a partition's bound and a partitioned table's key. */
export interface PartitionTrees {
  /**
   * The partition's bound as a stored tree (`relpartbound`); `null` for a table that is no
   * partition, as `SnapshotTable.partitionOf` is.
   */
  bound: StoredTree | null;
  /** The partitioned table's key; `null` for a table that is not partitioned. */
  key: StoredPartitionKey | null;
}

/**
 * What a table holds for a comparison across two databases beside the printed forms (as of
 * 2026-12-10): each stored expression as a parsed tree, and the ids of the operator classes,
 * collations and operators the rows keep, with the options of the operator classes and, for a
 * constraint, what its backing index and its referenced columns hold; and each index's keys and
 * condition, and each constraint's check and foreign key equality, as printed under the pinned
 * path with what they refer to (`PrintedKeys`, as of 2026-12-11; `PrintedConstraint`, as of
 * 2026-12-12), which a later run sends to another database and no comparison reads. Never shown
 * to a person and never in the JSON record; the ids compare only within one database until
 * `Snapshot.identities` names them.
 */
export interface StoredTrees {
  /** One entry for each column of the table, in `attnum` order, as `columns` holds them. */
  columns: ColumnTrees[];
  /** One entry for each constraint of the table, in the order `constraints` holds them. */
  constraints: ConstraintTrees[];
  /** One entry for each index of the table, in the order `indexes` holds them. */
  indexes: IndexTrees[];
  /** The table's partition bound and partition key. */
  partition: PartitionTrees;
}

/** The default and the generation expression of one column, printed for a person to read. */
export interface DisplayColumn {
  /** The column's name. */
  name: string;
  /** The default, or `null` for a column that has none. */
  default: string | null;
  /** The generation expression, or `null` for a column that is not generated. */
  generated: string | null;
}

/** The definition of one constraint or index, printed for a person to read. */
export interface DisplayDefinition {
  /** The constraint's or the index's name. */
  name: string;
  /** Its definition. */
  definition: string;
}

/**
 * The definitions of one table printed for a person to read when two databases differ (as of
 * 2026-12-10): the same printing functions as the printed fields (`pg_get_expr`,
 * `pg_get_constraintdef`, `pg_get_indexdef`, `pg_get_partkeydef`), run under a `search_path` of
 * `pg_catalog`, the schemas that hold extensions, the covered schemas and `pg_temp`, so an object
 * of an extension or of a covered schema is written without its schema and an extension in
 * another schema prints alike on both sides. Only a `shape` difference shows them (`Difference`);
 * they are never compared and never in the JSON record's own fields.
 */
export interface DisplayPrints {
  /** The default and the generation expression of each column that has one, by column name. */
  columns: DisplayColumn[];
  /** The definition of each constraint, by name. */
  constraints: DisplayDefinition[];
  /** The definition of each index, by name. */
  indexes: DisplayDefinition[];
  /** The partitioned table's key; `null` for a table that is not partitioned. */
  partitionKey: string | null;
  /** The partition's bounds; `null` for a table that is no partition. */
  bound: string | null;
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
   * the kinds `constraints` holds), ordered by name in byte order, each read whole as an own
   * constraint is (as of 2026-12-24); none of them is in `constraints`. A comparison uses them to
   * tell a copy that became the table's own, or the other way, from a constraint added or removed,
   * and a copy of a partition that was detached and then dropped or altered from one that was
   * never there.
   */
  clonedConstraints: SnapshotConstraint[];
  /**
   * The indexes PostgreSQL keeps on this table as copies of another's (`relispartition`) that no
   * primary key, unique or exclusion constraint backs, ordered by name in byte order, each read
   * whole as an own index is (as of 2026-12-24); none of them is in `indexes`. A backing index is
   * told by its constraint, also when that is a clone.
   */
  clonedIndexes: SnapshotIndex[];
  /**
   * The stored trees and the ids a comparison across two databases reads (as of 2026-12-10);
   * never shown to a person and never in the JSON record.
   */
  trees: StoredTrees;
  /**
   * The definitions printed for a person where two databases differ (`DisplayPrints`, as of
   * 2026-12-10); absent unless the read was asked for them (`readSnapshotIn`'s `display`), which
   * the gate does, as it is the one command that compares two databases.
   */
  display?: DisplayPrints;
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
 * The catalogs an id can be from, as a comparison across two databases names it (as of
 * 2026-12-10): the five of a stored tree's fields (`Catalog` of the node-tree area) and the others
 * a constant or a row names.
 *
 * | Catalog                     | An id of          | Named from                                     |
 * | --------------------------- | ----------------- | ---------------------------------------------- |
 * | `type`                      | `pg_type`         | a node's type, a constant's type               |
 * | `function`                  | `pg_proc`         | a node's function, a `regproc` constant        |
 * | `operator`                  | `pg_operator`     | a node's operator, a `regoper` constant, `conexclop` |
 * | `operator-class`            | `pg_opclass`      | `indclass`, `partclass`                        |
 * | `operator-family`           | `pg_opfamily`     | a node's families                              |
 * | `collation`                 | `pg_collation`    | a node's collation, `indcollation`, `partcollation` |
 * | `relation`                  | `pg_class`        | a `regclass` constant, a foreign key's table   |
 * | `schema`                    | `pg_namespace`    | a `regnamespace` constant                      |
 * | `role`                      | `pg_authid`       | a `regrole` constant                           |
 * | `enum-label`                | `pg_enum`         | an enum constant                               |
 * | `text-search-configuration` | `pg_ts_config`    | a `regconfig` constant                         |
 * | `text-search-dictionary`    | `pg_ts_dict`      | a `regdictionary` constant                     |
 */
export type IdentityCatalog =
  | 'type'
  | 'function'
  | 'operator'
  | 'operator-class'
  | 'operator-family'
  | 'collation'
  | 'relation'
  | 'schema'
  | 'role'
  | 'enum-label'
  | 'text-search-configuration'
  | 'text-search-dictionary';

/** A set of ids for each catalog: the ids to ask the database about. */
export type IdSets = Record<IdentityCatalog, Set<number>>;

/**
 * What holds an object's name outside its database (as of 2026-12-10): the extension that owns
 * it, or else its schema. A member of an extension carries the extension alone, as the extension
 * may sit in another schema in each database; a built-in one is in the schema `pg_catalog`.
 */
export type IdentityOwner =
  | {
      /** The extension's name (`pg_trgm`). */
      extension: string;
    }
  | {
      /** The schema's name (`public`, `pg_catalog`). */
      schema: string;
    };

/**
 * An object that has an owner and a name (as of 2026-12-10). Its `arguments` are the identities of
 * what tells two of one name apart: a function's argument types in order, an operator's left and
 * right types (`null` for the side a prefix or postfix operator lacks); `null` for any other
 * kind. An operator class and an operator family say their access method, as two of one name in
 * one schema may exist for two methods; `null` for any other kind.
 */
export type NamedIdentity = {
  /** What the object is. */
  kind:
    | 'function'
    | 'operator'
    | 'operator-class'
    | 'operator-family'
    | 'collation'
    | 'relation'
    | 'text-search-configuration'
    | 'text-search-dictionary';
  /** Whose the object is. */
  owner: IdentityOwner;
  /** The object's name. */
  name: string;
  /** The identities of the argument types, in order; `null` for a kind that has none. */
  arguments: readonly (Identity | null)[] | null;
  /** The name of the access method of an operator class or an operator family; else `null`. */
  accessMethod: string | null;
};

/**
 * A type that is neither an array nor a multirange, named by its owner and its name and told from
 * another of that name by what kind of type it is (as of 2026-12-10): an enum type and a domain
 * of one name are two types, and a domain is told by the type it restricts.
 */
export type TypeIdentity = {
  /** Always `type`. */
  kind: 'type';
  /** Whose the type is. */
  owner: IdentityOwner;
  /** The type's name. */
  name: string;
  /** What kind of type it is (`typtype`). */
  typeKind: TypeKind;
  /** The type a domain restricts, with the modifier it gives it (`typtypmod`); else `null`. */
  base: DomainBase | null;
};

/** The type a domain restricts and the modifier the domain gives it (as of 2026-12-10). */
export type DomainBase = {
  /** The base type's identity; a domain over a domain carries its own base. */
  type: Identity;
  /** The base type's modifier (`typtypmod`), `-1` for none: `varchar(5)` is `5 + 4`. */
  modifier: number;
};

/**
 * An array type or a multirange type, named through the type it is made of (as of 2026-12-10): an
 * array through its element, a multirange through its range, never through its own row, as
 * PostgreSQL 15 and 16 record an extension's array types as members of the extension and 17 and 18
 * do not.
 */
export type ElementIdentity = {
  /** `array` for an array type, `multirange` for a multirange type. */
  kind: 'array' | 'multirange';
  /** The element type's identity, or the range type's. */
  of: Identity;
};

/** An enum label, named by its type and its text (as of 2026-12-10). */
export type LabelIdentity = {
  /** Always `enum-label`. */
  kind: 'enum-label';
  /** The enum type's identity. */
  type: Identity;
  /** The label's text. */
  label: string;
};

/** A schema or a role, named by its name alone, which is unique in a cluster (as of 2026-12-10). */
export type TopLevelIdentity = {
  /** What the object is. */
  kind: 'schema' | 'role';
  /** The object's name. */
  name: string;
};

/**
 * What names an object the same in two databases, though its id differs (as of 2026-12-10): plain
 * data a comparison reads as it is.
 *
 * | Form                | For                                                                  |
 * | ------------------- | -------------------------------------------------------------------- |
 * | Form                     | For                                                                                                                  |
 * | ------------------------ | -------------------------------------------------------------------------------------------------------------------- |
 * | {@link NamedIdentity}    | A function, operator, operator class, operator family, collation, relation, text search configuration or dictionary |
 * | {@link TypeIdentity}     | A type that is no array and no multirange, with its kind and, for a domain, its base                                 |
 * | {@link ElementIdentity}  | An array type or a multirange type, through what it is made of                                                       |
 * | {@link LabelIdentity}    | An enum label                                                                                                        |
 * | {@link TopLevelIdentity} | A schema or a role                                                                                                   |
 */
export type Identity =
  NamedIdentity | TypeIdentity | ElementIdentity | LabelIdentity | TopLevelIdentity;

/** An id that was named (as of 2026-12-10). */
export interface IdentityFound {
  /** What names the object outside its database. */
  identity: Identity;
}

/** An id that could not be named (as of 2026-12-10). */
export interface IdentityProblem {
  /** Why: the database does not hold the id, or it names something no identity covers. */
  problem: string;
}

/**
 * What an id was read as (as of 2026-12-10): its identity, or why it has none. An id the database
 * does not hold (dropped while the snapshot was read) is a problem, never a guess.
 */
export type IdentityResult = IdentityFound | IdentityProblem;

/** What kind of type a row of `pg_type` is, from `typtype`. */
export type TypeKind = 'base' | 'composite' | 'domain' | 'enum' | 'pseudo' | 'range' | 'multirange';

/** One attribute of a composite type, as `pg_attribute` holds it. */
export interface CompositeAttribute {
  /** The attribute's number (`attnum`), which a dropped attribute keeps. */
  number: number;
  /** The attribute's name. */
  name: string;
  /** Its type's id (`atttypid`); 0 for a dropped attribute. */
  type: number;
  /** Whether the attribute was dropped (`attisdropped`): it holds no value but keeps its place. */
  dropped: boolean;
  /** Its length in bytes (`attlen`): -1 for a variable one, -2 for a C string. A dropped attribute keeps it. */
  length: number;
  /** Its alignment in bytes (`attalign`): 1, 2, 4 or 8. A dropped attribute keeps it. */
  alignment: number;
}

/**
 * A type whose values are ids that mean nothing in another database: what the gate says of a
 * value of it that it refuses.
 */
export interface IdHolder {
  /** The type's name (`oid`, `xid`). */
  name: string;
  /** What its numbers are, in the words that follow "holds" (`object ids`). */
  holds: string;
  /**
   * Whether what a value of it stands for can be written by its name instead: the object an `oid`
   * names, through an OID alias type (`REGISTERED_TYPES`). `false` for ids no name can be written for
   * (a transaction, a command, a column number, a role inside an `aclitem`).
   */
  byName: boolean;
}

/**
 * What a constant of a type needs to be read from its bytes (as of 2026-12-10), from the type's
 * `pg_type` row: its size and alignment, what it is made of, and the attributes of a composite.
 */
export interface TypeFacts {
  /** What kind of type it is (`typtype`). */
  kind: TypeKind;
  /** The type's length in bytes (`typlen`): -1 for a variable one, -2 for a C string. */
  length: number;
  /** Whether a value is passed by value (`typbyval`). */
  byValue: boolean;
  /** The alignment of a value in bytes (`typalign`): 1, 2, 4 or 8. */
  alignment: number;
  /**
   * The element's type id when this is an array type (`typelem`, only where the element's own
   * array type is this one, which tells an array from `name` or `int2vector`); else `null`.
   */
  element: number | null;
  /** The base type's id of a domain (`typbasetype`); else `null`. */
  baseType: number | null;
  /** The subtype's id of a range type (`rngsubtype`); else `null`. */
  subtype: number | null;
  /** The range type's id of a multirange type (`rngtypid`); else `null`. */
  rangeType: number | null;
  /**
   * The attributes of a composite type in `attnum` order, the dropped ones too; else `null`.
   */
  attributes: readonly CompositeAttribute[] | null;
}

/**
 * The names of the ids a snapshot's trees, rows and constants hold, read from the database in at
 * most three statements, the first always sent (`MAX_IDENTITY_READS`, as of 2026-12-10), so a
 * comparison across two databases reads every id as what it is named. Plain data a record never
 * holds.
 */
export interface Identities {
  /**
   * What each id was read as, by catalog: an entry for every id the trees, the rows and the
   * constants hold and a statement was asked about, and a problem (`not read: …`) for one that
   * came to light after the last statement. An id absent here was never found.
   */
  names: Record<IdentityCatalog, ReadonlyMap<number, IdentityResult>>;
  /** What a constant of each type read needs, by the type's id. */
  types: ReadonlyMap<number, TypeFacts>;
}

/** The PostgreSQL server a snapshot was read from (as of 2026-12-10). */
export interface SnapshotServer {
  /** Its major version (`17`), which picks the table of nodes its stored trees are read with. */
  major: number;
  /** Its version as it names it, the first word of `server_version`: `17.12`, `18beta1`. */
  version: string;
  /**
   * Its encoding (`server_encoding`: `UTF8`, `LATIN1`), which the bytes of a text constant are
   * written in; a comparison across two databases reads a text only when both are `UTF8` (as of
   * 2026-12-11).
   */
  encoding: string;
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
  /**
   * How the server writes a number in memory (as of 2026-12-10), which a constant's bytes depend
   * on: read once, from the stored rule of a system view (`readByteOrder`).
   */
  byteOrder: ByteOrder;
  /**
   * The names of the ids the tables' stored trees, operator classes, collations and operators
   * hold, and of the ids inside their constants (as of 2026-12-10); never in the JSON record.
   */
  identities: Identities;
  /**
   * The server the snapshot was read from (as of 2026-12-10): its major picks the table of nodes
   * a comparison across two databases walks the stored trees with, and its version is what a
   * problem with a tree says the tree was stored by. Never in the JSON record.
   */
  server: SnapshotServer;
}
