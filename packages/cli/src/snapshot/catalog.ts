// The six queries a snapshot is read with, set-based over PostgreSQL's catalogs, and the rows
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
  /** The `oid` of the partitioned table this one is a partition of, a number to pg; else null. */
  parent_oid: number | null;
  /** The schema of that partitioned table; null for a table that is no partition. */
  parent_namespace: string | null;
  /** The name of that partitioned table; null for a table that is no partition. */
  parent_name: string | null;
  /**
   * The partition's bounds as `pg_get_expr` prints them (`FOR VALUES FROM (1) TO (10)`,
   * `DEFAULT`); null for a table that is no partition.
   */
  parent_bound: string | null;
}

/**
 * Every covered table, in the order a snapshot lists them: byte order, as no locale decides it.
 * Each carries the extension that created it, found in one pass by the dependency PostgreSQL
 * records for it (`deptype` `e`), or else the nearest ancestor's through `pg_inherits`: a
 * partition added to an extension's table after the extension was installed has no dependency of
 * its own (as of 2026-11-12). A partition (`relispartition`) carries its one parent, the
 * partitioned table `pg_inherits` names, unless its `DETACH PARTITION ... CONCURRENTLY` is half
 * done (`inhdetachpending`): queries on the parent already skip it, so it counts as detached
 * (as of 2026-11-13), and its bounds as `pg_get_expr` prints them. An `INHERITS` child is no
 * partition and has none. The caller pins `search_path` and the print settings, as for
 * {@link COLUMNS}, and decides which are left out.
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
    LIMIT 1) AS extension,
  pc.oid AS parent_oid, pn.nspname AS parent_namespace, pc.relname AS parent_name,
  CASE WHEN pc.oid IS NOT NULL THEN pg_get_expr(c.relpartbound, c.oid) END AS parent_bound
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_inherits pi ON c.relispartition AND pi.inhrelid = c.oid AND NOT pi.inhdetachpending
LEFT JOIN pg_class pc ON pc.oid = pi.inhparent
LEFT JOIN pg_namespace pn ON pn.oid = pc.relnamespace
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
  /** `attnotnull`; true too for a NOT NULL added NOT VALID (as of 2026-11-25). */
  not_null: boolean;
  /**
   * Whether the column's NOT NULL constraint row (`pg_constraint`, `contype` `n`) is validated
   * (`convalidated`); true when there is no such row: always before PostgreSQL 18, and for a
   * column that is not NOT NULL.
   */
  not_null_validated: boolean;
  /** The default expression; null for none and for a generated column. */
  default: string | null;
  /** `always` or `by default` for an identity column; null for any other. */
  identity: string | null;
  /**
   * The expression of a stored or virtual generated column; null for any other (as of
   * 2026-11-25).
   */
  generated: string | null;
  /**
   * `attgenerated` as a word: `stored` (`s`) or `virtual` (`v`, PostgreSQL 18 and later); null for
   * a column that is not generated.
   */
  generated_kind: string | null;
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
  /**
   * The stored form of a stored or virtual generated column's expression; null for any other (as
   * of 2026-11-25).
   */
  generated_stored: string | null;
}

// The stored form of an expression column (`pg_node_tree`): the expression tree as text, which
// names columns by attnum, types and sequences by oid, without its `:location` fields, the
// position in the SQL that set it, which differs for the same expression set again
function stored(column: string): string {
  return `regexp_replace(${column}::text, ':location -?[0-9]+', '', 'g')`;
}

// A column's default or generation expression, stored
const STORED = stored('d.adbin');

/**
 * Every live column of every covered table, by table and column number. A column's default and
 * its generation expression both sit in `pg_attrdef`, told apart by `attgenerated`, each printed
 * and in its stored form, for a stored and a virtual generated column alike (`attgenerated` `s`
 * and `v`, the second from PostgreSQL 18; it never matches before, as of 2026-11-25), with the
 * kind named beside it; its collation is named only where it isn't its type's own,
 * schema-qualified outside `pg_catalog`, and its type, modifier and collation are also given by
 * oid, which a comparison within one database uses. Whether its NOT NULL is validated comes from
 * its NOT NULL constraint row, which PostgreSQL 18 keeps in `pg_constraint` (`contype` `n`, a
 * subquery that finds none on 15 to 17, where it answers true); the row is never a constraint of
 * the snapshot ({@link CONSTRAINTS} leaves it out). Types and
 * defaults are written by `format_type` and `pg_get_expr` by the session's `search_path`, so the
 * caller pins it (`readSnapshotIn`).
 */
export const COLUMNS = `SELECT a.attrelid AS table_oid, a.attnum, a.attname AS name,
  format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null,
  COALESCE((
    SELECT bool_and(nn.convalidated) FROM pg_constraint nn
    WHERE nn.conrelid = a.attrelid AND nn.contype = 'n' AND nn.conkey = ARRAY[a.attnum]
  ), true) AS not_null_validated,
  CASE WHEN a.attgenerated = '' THEN pg_get_expr(d.adbin, d.adrelid) END AS default,
  CASE a.attidentity WHEN 'a' THEN 'always' WHEN 'd' THEN 'by default' END AS identity,
  CASE WHEN a.attgenerated IN ('s', 'v') THEN pg_get_expr(d.adbin, d.adrelid) END AS generated,
  CASE a.attgenerated WHEN 's' THEN 'stored' WHEN 'v' THEN 'virtual' END AS generated_kind,
  CASE WHEN a.attcollation <> t.typcollation THEN
    CASE WHEN kn.nspname = 'pg_catalog' THEN quote_ident(k.collname)
      ELSE quote_ident(kn.nspname) || '.' || quote_ident(k.collname) END
  END AS collation,
  a.atttypid AS type_oid, a.atttypmod AS type_modifier, a.attcollation AS collation_oid,
  CASE WHEN a.attgenerated = '' THEN ${STORED} END AS default_stored,
  CASE WHEN a.attgenerated IN ('s', 'v') THEN ${STORED} END AS generated_stored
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

/** One constraint as {@link CONSTRAINTS} answers. */
export interface ConstraintRow {
  /** The `oid` of the constraint's table, a number to pg. */
  table_oid: number;
  /** The constraint's `oid`, a number to pg. */
  oid: number;
  /** The constraint's name. */
  name: string;
  /** `contype`, one letter: `p`, `u`, `f`, `c` or `x`. */
  contype: string;
  /** `pg_get_constraintdef`. */
  definition: string;
  /** `conkey` as pg types an array of `smallint`; null for none. */
  columns: number[] | null;
  /** `condeferrable`. */
  deferrable: boolean;
  /** `condeferred`. */
  deferred: boolean;
  /** `convalidated`; false for a NOT VALID constraint and for a NOT ENFORCED one. */
  validated: boolean;
  /**
   * `conenforced`: whether PostgreSQL checks rows against it; false for a NOT ENFORCED constraint
   * (PostgreSQL 18 and later), true on 15 to 17, where the column does not exist.
   */
  enforced: boolean;
  /** `confrelid`, a number to pg; 0 for a constraint that is not a foreign key. */
  ref_oid: number;
  /** The referenced table's schema; null for a constraint that is not a foreign key. */
  ref_namespace: string | null;
  /** The referenced table's name; null for a constraint that is not a foreign key. */
  ref_name: string | null;
  /** `confkey`; null for a constraint that is not a foreign key. */
  ref_columns: number[] | null;
  /** `confupdtype`, one letter; null for a constraint that is not a foreign key. */
  on_update: string | null;
  /** `confdeltype`, one letter; null for a constraint that is not a foreign key. */
  on_delete: string | null;
  /**
   * `confdelsetcols` as pg types an array of `smallint`: the columns of `ON DELETE SET NULL (...)`
   * or `SET DEFAULT (...)`; null when the action names none.
   */
  on_delete_columns: number[] | null;
  /** `confmatchtype`, one letter; null for a constraint that is not a foreign key. */
  match_type: string | null;
  /** A check's stored form; null for any other constraint. */
  check_stored: string | null;
  /** Whether a check is NO INHERIT (`connoinherit`); false for any other constraint. */
  no_inherit: boolean;
  /**
   * `conindid` of a primary key, unique or exclusion constraint, a number to pg: the index that
   * backs it. Null for any other constraint, whose `conindid` is 0 or, for a foreign key, the
   * referenced table's index.
   */
  backing_index_oid: number | null;
}

// Whether a constraint is enforced. `pg_constraint.conenforced` exists only from PostgreSQL 18
// (as of 2026-11-25), so naming it would fail the whole query with "undefined column" on 15 to 17;
// the row read as JSON has the key only where the column exists, and a missing key is true there,
// where every constraint is enforced. One query text so serves every supported major
const ENFORCED = `COALESCE((to_jsonb(k) ->> 'conenforced')::boolean, true)`;

/**
 * Every constraint of every covered table (primary key, unique, foreign key, check and exclusion;
 * NOT NULL is not kept in `pg_constraint` by PostgreSQL 15 to 17; 18 keeps it there, and the query
 * leaves it out, as a property of its column ({@link COLUMNS} reads its validity), as of
 * 2026-11-25), by table and then name in byte order, each printed by `pg_get_constraintdef` and
 * also by what is stored: its columns, the foreign key's table, columns and actions, and a check's
 * expression and whether it is NO INHERIT.
 * The per-partition clones PostgreSQL makes of a constraint a person wrote (`conparentid` set) are
 * left out (as of 2026-11-12): a partition's copy of its parent's primary key, unique key or
 * foreign key, and the foreign key a referencing table gets for each partition of the table it
 * points at. So adding a partition adds no constraint. {@link CLONES} reads their oids and names
 * apart. What a partition or an `INHERITS` child receives without a clone, such as a check
 * (`conislocal` false), is included: a partition is a table of its own. The caller pins
 * `search_path`, as for {@link COLUMNS}.
 */
export const CONSTRAINTS = `SELECT k.conrelid AS table_oid, k.oid, k.conname AS name, k.contype,
  pg_get_constraintdef(k.oid) AS definition, k.conkey AS columns,
  k.condeferrable AS deferrable, k.condeferred AS deferred, k.convalidated AS validated,
  ${ENFORCED} AS enforced, k.confrelid AS ref_oid, fn.nspname AS ref_namespace, fc.relname AS ref_name,
  k.confkey AS ref_columns, NULLIF(k.confupdtype, ' ') AS on_update,
  NULLIF(k.confdeltype, ' ') AS on_delete, k.confdelsetcols AS on_delete_columns,
  NULLIF(k.confmatchtype, ' ') AS match_type,
  CASE WHEN k.contype = 'c' THEN ${stored('k.conbin')} END AS check_stored,
  (k.contype = 'c' AND k.connoinherit) AS no_inherit,
  CASE WHEN k.contype IN ('p', 'u', 'x') THEN k.conindid END AS backing_index_oid
FROM pg_constraint k
JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_class fc ON fc.oid = k.confrelid
LEFT JOIN pg_namespace fn ON fn.oid = fc.relnamespace
WHERE ${COVERED}
  AND k.contype IN ('p', 'u', 'f', 'c', 'x')
  AND k.conparentid = 0
ORDER BY k.conrelid, k.conname COLLATE "C"`;

/** One index as {@link INDEXES} answers. */
export interface IndexRow {
  /** The `oid` of the index's table, a number to pg. */
  table_oid: number;
  /** The index's `oid`, a number to pg. */
  oid: number;
  /** The index's name. */
  name: string;
  /** `pg_get_indexdef`. */
  definition: string;
  /** The access method's name (`pg_am.amname`). */
  method: string;
  /** `indisunique`. */
  is_unique: boolean;
  /** The key columns of `indkey` as pg types an array of `smallint`; 0 for an expression. */
  columns: number[];
  /** The `INCLUDE` columns of `indkey` as pg types an array of `smallint`; empty for none. */
  includes: number[];
  /** The stored form of the key's expressions; null for an index over columns only. */
  expressions_stored: string | null;
  /** The stored form of the `WHERE` condition; null for none. */
  predicate_stored: string | null;
  /** `indnullsnotdistinct`. */
  nulls_not_distinct: boolean;
  /** `indisvalid`. */
  valid: boolean;
  /** The index's storage options (`pg_class.reloptions`) sorted in byte order; null for none. */
  options: string[] | null;
}

// The attnums `indkey` lists, as a one-based array: the first `indnkeyatts` are the key, the rest
// the `INCLUDE` columns
const INDEX_ATTNUMS = `string_to_array(i.indkey::text, ' ')::int2[]`;

/**
 * Every index of every covered table that no constraint backs, by table and then name in byte
 * order, each printed by `pg_get_indexdef` and also by what is stored: its method, uniqueness,
 * key columns (0 for an expression), `INCLUDE` columns, expressions, `WHERE` condition, `NULLS NOT
 * DISTINCT`, validity and storage options (`WITH (...)`). An index that backs a primary key, a
 * unique or an exclusion constraint (`pg_constraint.conindid`) is left out, as the constraint
 * tells it; a foreign key's `conindid` is the referenced table's unique index, which stays. The
 * copy of a partitioned table's index on each partition (`relispartition`, also in `pg_inherits`)
 * is left out, so the index is read once, on the table that declares it, and adding a partition
 * adds no index (as of 2026-11-12); {@link CLONES} reads those copies' oids and names apart. The
 * caller pins `search_path`, as for {@link COLUMNS}.
 */
export const INDEXES = `SELECT i.indrelid AS table_oid, ic.oid, ic.relname AS name,
  pg_get_indexdef(i.indexrelid) AS definition, am.amname AS method, i.indisunique AS is_unique,
  (${INDEX_ATTNUMS})[1:i.indnkeyatts] AS columns,
  (${INDEX_ATTNUMS})[i.indnkeyatts + 1:i.indnatts] AS includes,
  ${stored('i.indexprs')} AS expressions_stored, ${stored('i.indpred')} AS predicate_stored,
  i.indnullsnotdistinct AS nulls_not_distinct, i.indisvalid AS valid,
  (SELECT array_agg(o ORDER BY o COLLATE "C") FROM unnest(ic.reloptions) AS o) AS options
FROM pg_index i
JOIN pg_class ic ON ic.oid = i.indexrelid
JOIN pg_am am ON am.oid = ic.relam
JOIN pg_class c ON c.oid = i.indrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE ${COVERED}
  AND NOT ic.relispartition
  AND NOT EXISTS (
    SELECT 1 FROM pg_constraint k
    WHERE k.conindid = i.indexrelid AND k.contype IN ('p', 'u', 'x')
  )
ORDER BY i.indrelid, ic.relname COLLATE "C"`;

/** One clone as {@link CLONES} answers. */
export interface CloneRow {
  /** The `oid` of the clone's table, a number to pg. */
  table_oid: number;
  /** What the clone is a copy of: `constraint` or `index`. */
  kind: string;
  /** The clone's `oid`, a number to pg. */
  oid: number;
  /** The clone's name. */
  name: string;
}

/**
 * Every clone PostgreSQL keeps on a covered table for another table's constraint or index, by
 * table and then name in byte order: a constraint with `conparentid` set (of the kinds
 * {@link CONSTRAINTS} reads: a partition's copy of its parent's primary key, unique key or
 * foreign key, and the foreign key a referencing table gets for each partition of the table it
 * points at), and an index with `relispartition` that no primary key, unique or exclusion
 * constraint backs, the same test as {@link INDEXES} (a backing index is told by its constraint,
 * a clone's too). Only the oid and the name are read: no definition is printed for a clone, which
 * a person did not write. {@link CONSTRAINTS} and {@link INDEXES} leave these out, so a copy that
 * becomes a table's own, or the other way, as a partition is detached or attached, can be told
 * from an addition or a removal (as of 2026-11-13).
 */
export const CLONES = `SELECT table_oid, kind, oid, name FROM (
  SELECT k.conrelid AS table_oid, 'constraint' AS kind, k.oid, k.conname AS name
  FROM pg_constraint k
  JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE ${COVERED}
    AND k.contype IN ('p', 'u', 'f', 'c', 'x')
    AND k.conparentid <> 0
  UNION ALL
  SELECT i.indrelid, 'index', ic.oid, ic.relname
  FROM pg_index i
  JOIN pg_class ic ON ic.oid = i.indexrelid
  JOIN pg_class c ON c.oid = i.indrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE ${COVERED}
    AND ic.relispartition
    AND NOT EXISTS (
      SELECT 1 FROM pg_constraint k
      WHERE k.conindid = i.indexrelid AND k.contype IN ('p', 'u', 'x')
    )
) AS clones
ORDER BY table_oid, name COLLATE "C"`;

/** One label of an enum type as {@link ENUMS} answers; a type with no label has one row. */
export interface EnumRow {
  /** The type's `oid`, a number to pg. */
  oid: number;
  /** The `oid` of the type's array type (`typarray`), a number to pg. */
  array_oid: number;
  /** The schema's name. */
  namespace: string;
  /** The type's name. */
  name: string;
  /** The label's `oid`, a number to pg; null for a type with no label. */
  label_oid: number | null;
  /** The label's text; null for a type with no label. */
  label: string | null;
}

/**
 * Every enum type outside PostgreSQL's own schemas, one row per label, by schema and name in byte
 * order and then by the label's place (`enumsortorder`). A type an extension made (the dependency
 * PostgreSQL records for it, `deptype` `e`) is left out; one with no label keeps a row of its own.
 * The caller decides whether bfloo's own namespace is left out (as of 2026-11-12).
 */
export const ENUMS = `SELECT t.oid, t.typarray AS array_oid, n.nspname AS namespace, t.typname AS name,
  e.oid AS label_oid, e.enumlabel AS label
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
LEFT JOIN pg_enum e ON e.enumtypid = t.oid
WHERE t.typtype = 'e'
  AND n.nspname <> 'information_schema'
  AND n.nspname NOT LIKE 'pg!_%' ESCAPE '!'
  AND NOT EXISTS (
    SELECT 1 FROM pg_depend d
    WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid
      AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
  )
ORDER BY n.nspname COLLATE "C", t.typname COLLATE "C", e.enumsortorder`;
