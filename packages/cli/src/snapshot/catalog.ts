// The two queries a snapshot is read with, set-based over PostgreSQL's catalogs, and the rows
// they answer with as pg types them

// The relations a snapshot covers, as a WHERE over `pg_class c` joined to `pg_namespace n`: plain
// and partitioned tables, outside PostgreSQL's own schemas. The `pg_` prefix is reserved to it
// (`pg_catalog`, `pg_toast`, `pg_temp_N`, `pg_toast_temp_N`), so no user schema is left out by it.
// The LIKE escapes with `!`, not a backslash, which `standard_conforming_strings` would change
const COVERED = `c.relkind IN ('r', 'p')
  AND n.nspname <> 'information_schema'
  AND n.nspname NOT LIKE 'pg!_%' ESCAPE '!'`;

/** One table as {@link TABLES} answers. */
export interface TableRow {
  /** The table's `oid`, a number to pg. */
  oid: number;
  /** The schema's name. */
  namespace: string;
  /** The table's name. */
  name: string;
  /** `relkind`, one letter: `r` or `p`. */
  relkind: string;
  /** The name of the extension that created the table; null for a table none created. */
  extension: string | null;
}

/**
 * Every covered table, in the order a snapshot lists them: byte order, as no locale decides it.
 * Each carries the extension that created it, found in one pass by the dependency PostgreSQL
 * records for it (`deptype` `e`), or else the nearest ancestor's through `pg_inherits`: a
 * partition added to an extension's table after the extension was installed has no dependency of
 * its own (as of 2026-11-12). The caller decides which are left out.
 */
export const TABLES = `SELECT c.oid, n.nspname AS namespace, c.relname AS name, c.relkind,
  (WITH RECURSIVE line(oid, depth) AS (
      SELECT c.oid, 0
      UNION
      SELECT i.inhparent, line.depth + 1 FROM pg_inherits i JOIN line ON i.inhrelid = line.oid
    )
    SELECT e.extname FROM line
    JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = line.oid
      AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
    JOIN pg_extension e ON e.oid = d.refobjid
    ORDER BY line.depth
    LIMIT 1) AS extension
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE ${COVERED}
ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C"`;

/** One column as {@link COLUMNS} answers. */
export interface ColumnRow {
  /** The `oid` of the column's table, a number to pg. */
  table_oid: number;
  /** `attnum`, a number to pg. */
  attnum: number;
  /** The column's name. */
  name: string;
  /** `format_type` of its type and modifier. */
  type: string;
  /** `attnotnull`. */
  not_null: boolean;
  /** The default expression; null for none and for a generated column. */
  default: string | null;
  /** `always` or `by default` for an identity column; null for any other. */
  identity: string | null;
  /** The expression of a stored generated column; null for any other. */
  generated: string | null;
  /**
   * The collation's name where it isn't its type's own, schema-qualified outside `pg_catalog`;
   * null otherwise.
   */
  collation: string | null;
  /** `atttypid`, a number to pg. */
  type_oid: number;
  /** `atttypmod`, a number to pg. */
  type_modifier: number;
  /** `attcollation`, a number to pg. */
  collation_oid: number;
  /** The default's stored form; null for none and for a generated column. */
  default_stored: string | null;
  /** The stored form of a stored generated column's expression; null for any other. */
  generated_stored: string | null;
}

// The stored form of a column's default or generation expression: the expression tree as text,
// which names columns by attnum, types and sequences by oid, without its `:location` fields, the
// position in the SQL that set it, which differs for the same expression set again
const STORED = `regexp_replace(d.adbin::text, ':location -?[0-9]+', '', 'g')`;

/**
 * Every live column of every covered table, by table and column number. A column's default and
 * its generation expression both sit in `pg_attrdef`, told apart by `attgenerated`, each printed
 * and in its stored form; its collation is named only where it isn't its type's own,
 * schema-qualified outside `pg_catalog`, and its type, modifier and collation are also given by
 * oid, which a comparison within one database uses. Types and
 * defaults are written by `format_type` and `pg_get_expr` by the session's `search_path`, so the
 * caller pins it (`readSnapshotIn`).
 */
export const COLUMNS = `SELECT a.attrelid AS table_oid, a.attnum, a.attname AS name,
  format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null,
  CASE WHEN a.attgenerated = '' THEN pg_get_expr(d.adbin, d.adrelid) END AS default,
  CASE a.attidentity WHEN 'a' THEN 'always' WHEN 'd' THEN 'by default' END AS identity,
  CASE WHEN a.attgenerated = 's' THEN pg_get_expr(d.adbin, d.adrelid) END AS generated,
  CASE WHEN a.attcollation <> t.typcollation THEN
    CASE WHEN kn.nspname = 'pg_catalog' THEN quote_ident(k.collname)
      ELSE quote_ident(kn.nspname) || '.' || quote_ident(k.collname) END
  END AS collation,
  a.atttypid AS type_oid, a.atttypmod AS type_modifier, a.attcollation AS collation_oid,
  CASE WHEN a.attgenerated = '' THEN ${STORED} END AS default_stored,
  CASE WHEN a.attgenerated = 's' THEN ${STORED} END AS generated_stored
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_type t ON t.oid = a.atttypid
LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
LEFT JOIN pg_collation k ON k.oid = a.attcollation
LEFT JOIN pg_namespace kn ON kn.oid = k.collnamespace
WHERE ${COVERED}
  AND a.attnum > 0
  AND NOT a.attisdropped
ORDER BY a.attrelid, a.attnum`;
