// The shape of a snapshot: a database's structure as PostgreSQL holds it, with the ids that tell a
// rename from a drop, and the tables it leaves out. Plain data only (numbers, strings, booleans,
// null and arrays), as a snapshot goes into a review record

/** Whether a table is a plain one (`relkind` `r`) or a partitioned one (`p`). */
export type TableKind = 'table' | 'partitioned';

/** How a column is an identity column, from `attidentity`; `null` for a column that is not one. */
export type IdentityKind = 'always' | 'by default';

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
  /** Whether the column refuses null (`attnotnull`). */
  notNull: boolean;
  /** The default as `pg_get_expr` writes it; `null` for none, and for a generated column. */
  default: string | null;
  /** How it is an identity column; `null` for a column that is not one. */
  identity: IdentityKind | null;
  /** The expression a stored generated column is computed from, as `pg_get_expr` writes it. */
  generated: string | null;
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
   * The generated column's expression as PostgreSQL stores it, in the form of `defaultStored`;
   * `null` for a column that is not generated. Compares only within one database.
   */
  generatedStored: string | null;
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
  /** Its columns in `attnum` order, dropped and system columns left out. */
  columns: SnapshotColumn[];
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
  /** The tool, as a person knows it (`Prisma`, `Rails`). */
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
  /** The tool that keeps the table, as a person knows it. */
  tool: string;
  /** The table's name. */
  name: string;
}

/**
 * A database's tables and columns at one moment, without what every comparison leaves out (as of
 * 2026-11-12): bfloo's own namespace, the tables extensions created and the migration tools'
 * bookkeeping tables (`BOOKKEEPING_TABLES`).
 */
export interface Snapshot {
  /** The tables, ordered by namespace and then name. */
  tables: SnapshotTable[];
  /** The tables left out and why, ordered by namespace and then name; none is also in `tables`. */
  leftOut: SnapshotLeftOut[];
}
