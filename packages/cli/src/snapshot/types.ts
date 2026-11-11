// The shape of a snapshot: a database's structure as PostgreSQL holds it, with the ids that tell a
// rename from a drop. Plain data only (numbers, strings, booleans, null and arrays), as a snapshot
// goes into a review record

/** Whether a table is a plain one (`relkind` `r`) or a partitioned one (`p`). */
export type TableKind = 'table' | 'partitioned';

/** How a column is an identity column, from `attidentity`; `null` for a column that is not one. */
export type IdentityKind = 'always' | 'by default';

/** One column of a table, as PostgreSQL holds it. */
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

/** A database's tables and columns at one moment. */
export interface Snapshot {
  /** The tables, ordered by namespace and then name. */
  tables: SnapshotTable[];
}
