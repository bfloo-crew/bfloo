// The eight queries a snapshot is read with, set-based over PostgreSQL's catalogs, and the rows
// they answer with as pg types them

// The relations a snapshot covers, as a WHERE over `pg_class c` joined to `pg_namespace n`: plain
// and partitioned tables in the schemas given. The list is the query's first parameter (`$1`, an
// array of text), matched by exact name: no LIKE and no case folding, so a name with a quote, a dot
// or a space matches itself and nothing else. A query that uses it takes that parameter
const COVERED = `c.relkind IN ('r', 'p')
  AND n.nspname = ANY($1::text[])`;

/** One schema as {@link SCHEMAS} answers. */
export interface SchemaRow {
  /** The schema's name. */
  name: string;
}

/**
 * Every schema the database has that PostgreSQL does not own and that is not bfloo's own, empty
 * ones included, in byte order (as of 2026-11-28). It takes two parameters: `$1`, the names left
 * out, an array of text, and `$2`, the prefix left out, text (`OWN_SCHEMAS`). Every name is
 * schema-qualified (`pg_catalog.`), so the answer is the same under any `search_path`, the
 * snapshot's pinned one or a session's own.
 */
export const SCHEMAS = `SELECT n.nspname AS name
FROM pg_catalog.pg_namespace n
WHERE n.nspname <> ALL($1::text[])
  AND NOT pg_catalog.starts_with(n.nspname, $2::text)
ORDER BY n.nspname COLLATE "C"`;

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
  /** The partition key as `pg_get_partkeydef` prints it (`RANGE (ts)`); null for a plain table. */
  partition_key: string | null;
}

/**
 * Every covered table (those of the schemas given, `$1`: an array of text, as for every query
 * below but {@link SCHEMAS}), in the order a snapshot lists them: byte order, as no locale decides
 * it.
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
  CASE WHEN pc.oid IS NOT NULL THEN pg_get_expr(c.relpartbound, c.oid) END AS parent_bound,
  CASE WHEN c.relkind = 'p' THEN pg_get_partkeydef(c.oid) END AS partition_key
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
  /**
   * The name of the extension that made the column's type, or the type an array or a multirange
   * is made over; null for a type no extension made.
   */
  type_extension: string | null;
  /**
   * `type` without its schema (`citext[]` for `extensions.citext[]`), for a type an extension
   * made; null for any other.
   */
  type_without_schema: string | null;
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

// A column's type as `format_type` prints it
const PRINTED_TYPE = 'format_type(a.atttypid, a.atttypmod)';

// The schema `format_type` puts before a type outside `pg_catalog`, with its dot: an array's and a
// multirange's schema is their element's and their range's, as PostgreSQL makes them there
const TYPE_PREFIX = "quote_ident(tn.nspname) || '.'";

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
 *
 * A type an extension made carries the extension's name and the type printed without its schema,
 * which a comparison across two databases uses, as the extension may sit in another schema in
 * each. The extension is found by the dependency PostgreSQL records for the type (`deptype` `e`),
 * or else for the type it is made over (`deptype` `i`): PostgreSQL 15 and 16 record an
 * extension's array and multirange types as no member of the extension (17 and 18 do), so the
 * lookup follows the type each is made over, an array of a multirange two steps (as of
 * 2026-12-09). A domain over an extension's type is a type of its own, made by a person, and
 * carries none. Each lookup names the type's oid, so it reads `pg_depend` by its index, once per
 * column rather than whole.
 */
export const COLUMNS = `SELECT a.attrelid AS table_oid, a.attnum, a.attname AS name,
  ${PRINTED_TYPE} AS type, x.extname AS type_extension,
  CASE WHEN x.extname IS NOT NULL THEN
    CASE WHEN starts_with(${PRINTED_TYPE}, ${TYPE_PREFIX})
      THEN substr(${PRINTED_TYPE}, length(${TYPE_PREFIX}) + 1)
      ELSE ${PRINTED_TYPE} END
  END AS type_without_schema,
  a.attnotnull AS not_null,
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
JOIN pg_namespace tn ON tn.oid = t.typnamespace
LEFT JOIN LATERAL (SELECT COALESCE(
  -- The extension of the type itself, else of the type it is made over, else of the type that
  -- is made over (nearest first). Each step is fixed and keyed on the oid of the type before it,
  -- so pg_depend is read by its index and no step can loop; two steps cover an array of a
  -- multirange, the longest chain PostgreSQL makes (as of 2026-12-09)
  (SELECT e.extname FROM pg_depend xd
    JOIN pg_extension e ON e.oid = xd.refobjid
    WHERE xd.classid = 'pg_type'::regclass AND xd.objid = t.oid
      AND xd.refclassid = 'pg_extension'::regclass AND xd.deptype = 'e'
    LIMIT 1),
  (SELECT e.extname FROM pg_depend xi
    JOIN pg_depend xd ON xd.classid = 'pg_type'::regclass AND xd.objid = xi.refobjid
      AND xd.refclassid = 'pg_extension'::regclass AND xd.deptype = 'e'
    JOIN pg_extension e ON e.oid = xd.refobjid
    WHERE xi.classid = 'pg_type'::regclass AND xi.objid = t.oid
      AND xi.refclassid = 'pg_type'::regclass AND xi.deptype = 'i'
    LIMIT 1),
  (SELECT e.extname FROM pg_depend xi
    JOIN pg_depend xj ON xj.classid = 'pg_type'::regclass AND xj.objid = xi.refobjid
      AND xj.refclassid = 'pg_type'::regclass AND xj.deptype = 'i'
    JOIN pg_depend xd ON xd.classid = 'pg_type'::regclass AND xd.objid = xj.refobjid
      AND xd.refclassid = 'pg_extension'::regclass AND xd.deptype = 'e'
    JOIN pg_extension e ON e.oid = xd.refobjid
    WHERE xi.classid = 'pg_type'::regclass AND xi.objid = t.oid
      AND xi.refclassid = 'pg_type'::regclass AND xi.deptype = 'i'
    LIMIT 1)
) AS extname) x ON true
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
 * Every enum type in the schemas given (`$1`, an array of text, matched by exact name), one row per
 * label, by schema and name in byte order and then by the label's place (`enumsortorder`). A type
 * an extension made (the dependency PostgreSQL records for it, `deptype` `e`) is left out; one with
 * no label keeps a row of its own. The caller decides whether bfloo's own namespace is left out
 * (as of 2026-11-12).
 */
export const ENUMS = `SELECT t.oid, t.typarray AS array_oid, n.nspname AS namespace, t.typname AS name,
  e.oid AS label_oid, e.enumlabel AS label
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
LEFT JOIN pg_enum e ON e.enumtypid = t.oid
WHERE t.typtype = 'e'
  AND n.nspname = ANY($1::text[])
  AND NOT EXISTS (
    SELECT 1 FROM pg_depend d
    WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid
      AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
  )
ORDER BY n.nspname COLLATE "C", t.typname COLLATE "C", e.enumsortorder`;

/** One reference as {@link REFERENCES} answers. */
export interface ReferenceRow {
  /** The `oid` of the referring object's table, a number to pg. */
  table_oid: number;
  /** The kind, one of the values of `REFERENCE_KINDS`. */
  kind: string;
  /** The referrer's columns, in order; empty for a referrer that is a table, check or index. */
  columns: string[];
  /** The referring constraint's or index's name; null for any other referrer. */
  referrer_name: string | null;
  /** The target's schema. */
  target_schema: string;
  /** The target's name in parts, as the tree draws it. */
  target_parts: string[];
}

/**
 * Every reference from the objects of a covered table onto an object in a schema that is not
 * covered (as of 2026-11-28), one row for each referrer, kind and target. It takes three
 * parameters: `$1`, the schemas compared (as every query above), `$2`, the names no one lists, and
 * `$3`, the prefix no one lists (`OWN_SCHEMAS`, as for {@link SCHEMAS}). The rows are PostgreSQL's
 * dependency records (`pg_depend`) of a table, its columns, their defaults and generation
 * expressions, its constraints and its indexes, of the kinds `n` (normal) and `a` (automatic);
 * `i` (internal) and `e` (extension) are never read, and a copy PostgreSQL keeps for another
 * table's constraint or index (`conparentid`, `relispartition`) is left out, as {@link CONSTRAINTS}
 * and {@link INDEXES} leave it out; so is what a partition or an `INHERITS` child received from its
 * parent, a column with its default and a check (`attislocal` and `conislocal` false), which the
 * parent already refers through. Which tables the snapshot keeps (an extension's are not) is the
 * caller's to decide, from `table_oid`. The order of the rows is the caller's: `referencesOf`
 * sorts them. Four things are not read from the dependency records as they stand:
 * - a column's type, which the walk of `walk` answers: an array through its element type, a domain
 *   of a covered schema through its base type (a domain is told before an array, as a domain of an
 *   array takes the array's category), until a type outside the covered schemas is met;
 * - a foreign key, which records two dependencies (its referenced columns and the referenced
 *   key's index) and is one row, its target the table and its `confkey` columns, a key of several
 *   columns as one part, `(a, b)`; it also records its equality operators, which are of its own
 *   kind (a key between two columns of an extension's type refers to that type's `=`);
 * - a partition's and an `INHERITS` child's parent, read from `pg_inherits`; and
 * - a typed table's type (`reloftype`), a kind of its own.
 *
 * Every other dependency is a row of kind `depends_on`, so none is dropped but one of an object
 * that has no schema (an access method or a schema itself, say), which is no reference. A target's
 * name is read from the catalogs, never from printed text: a function with its argument types as
 * `format_type` writes them under the pinned `search_path`, an operator with its two sides the same
 * way, an operator class, an operator family or a collation by its name alone (two operator classes
 * of one name for two access methods are one target), and an array type by its element type's
 * name. The caller pins `search_path`, as for {@link COLUMNS}.
 */
export const REFERENCES = `WITH RECURSIVE tbl AS (
  -- 1. The covered tables
  SELECT c.oid, c.reloftype
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE ${COVERED}
),
referrer AS (
  -- 2. The objects of those tables that PostgreSQL records dependencies for, each with what it is
  SELECT 'pg_class'::regclass AS classid, t.oid AS objid, 0::int AS objsubid, t.oid AS table_oid,
    'table' AS what, ARRAY[]::text[] AS columns, NULL::text AS name
  FROM tbl t
  UNION ALL
  SELECT 'pg_class'::regclass, a.attrelid, a.attnum::int, a.attrelid, 'column',
    ARRAY[a.attname::text], NULL
  FROM pg_attribute a
  JOIN tbl t ON t.oid = a.attrelid
  WHERE a.attnum > 0 AND NOT a.attisdropped AND (a.attislocal OR a.attinhcount = 0)
  UNION ALL
  SELECT 'pg_attrdef'::regclass, d.oid, 0, d.adrelid,
    CASE WHEN a.attgenerated = '' THEN 'default' ELSE 'generated' END,
    ARRAY[a.attname::text], NULL
  FROM pg_attrdef d
  JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
  JOIN tbl t ON t.oid = d.adrelid
  WHERE a.attislocal OR a.attinhcount = 0
  UNION ALL
  SELECT 'pg_constraint'::regclass, k.oid, 0, k.conrelid, 'constraint ' || k.contype::text,
    ARRAY[]::text[], k.conname::text
  FROM pg_constraint k
  JOIN tbl t ON t.oid = k.conrelid
  WHERE k.contype IN ('p', 'u', 'f', 'c', 'x') AND k.conparentid = 0
    AND (k.conislocal OR k.coninhcount = 0)
  UNION ALL
  SELECT 'pg_class'::regclass, i.indexrelid, 0, i.indrelid, 'index', ARRAY[]::text[],
    ic.relname::text
  FROM pg_index i
  JOIN pg_class ic ON ic.oid = i.indexrelid
  JOIN tbl t ON t.oid = i.indrelid
  WHERE NOT ic.relispartition
),
walk(table_oid, attname, typ) AS (
  -- 3. Each column's type, followed through arrays and through the domains of covered schemas; a
  -- domain is told first, as it takes its base type's category and, over an array, its element
  SELECT a.attrelid, a.attname, a.atttypid
  FROM pg_attribute a
  JOIN tbl t ON t.oid = a.attrelid
  WHERE a.attnum > 0 AND NOT a.attisdropped AND (a.attislocal OR a.attinhcount = 0)
  UNION ALL
  SELECT w.table_oid, w.attname,
    CASE WHEN ty.typtype = 'd' THEN ty.typbasetype ELSE ty.typelem END
  FROM walk w
  JOIN pg_type ty ON ty.oid = w.typ
  JOIN pg_namespace tn ON tn.oid = ty.typnamespace
  WHERE (ty.typtype <> 'd' AND ty.typcategory = 'A' AND ty.typelem <> 0)
    OR (ty.typtype = 'd' AND tn.nspname = ANY($1::text[]))
),
src AS (
  -- 4. Every reference with its target as a catalog object, before the target is named: the
  -- dependency records, the column types, the foreign keys and the parents
  SELECT r.table_oid,
    CASE
      WHEN r.what = 'column' AND d.refclassid = 'pg_collation'::regclass THEN 'collation'
      WHEN r.what = 'default' THEN 'default'
      WHEN r.what = 'generated' THEN 'generated_expression'
      WHEN r.what = 'table' AND d.refclassid = 'pg_type'::regclass AND d.refobjid = t.reloftype
        THEN 'table_type'
      WHEN r.what = 'constraint c' THEN 'check'
      WHEN r.what = 'constraint f' THEN 'foreign_key'
      WHEN r.what = 'index' THEN 'index'
      ELSE 'depends_on'
    END AS kind,
    CASE WHEN r.what = 'constraint f' THEN (
      SELECT array_agg(a.attname::text ORDER BY u.ord)
      FROM pg_constraint k
      CROSS JOIN LATERAL unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
      JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.attnum
      WHERE k.oid = r.objid
    ) ELSE r.columns END AS columns,
    r.name, d.refclassid, d.refobjid, d.refobjsubid::int AS refobjsubid, NULL::text AS extra
  FROM referrer r
  JOIN tbl t ON t.oid = r.table_oid
  JOIN pg_depend d ON d.classid = r.classid AND d.objid = r.objid AND d.objsubid = r.objsubid
  WHERE d.deptype IN ('n', 'a')
    AND d.refclassid <> 'pg_namespace'::regclass
    AND NOT (r.what = 'column' AND d.refclassid = 'pg_type'::regclass)
    AND NOT (r.what = 'table' AND d.refclassid = 'pg_class'::regclass AND EXISTS (
      SELECT 1 FROM pg_inherits h WHERE h.inhrelid = r.objid AND h.inhparent = d.refobjid
    ))
    AND NOT (r.what = 'constraint f' AND d.refclassid = 'pg_class'::regclass AND EXISTS (
      SELECT 1 FROM pg_constraint k
      WHERE k.oid = r.objid AND d.refobjid IN (k.confrelid, k.conindid)
    ))
  UNION ALL
  SELECT w.table_oid, 'column_type', ARRAY[w.attname::text], NULL,
    'pg_type'::regclass, w.typ, 0, NULL
  FROM walk w
  JOIN pg_type ty ON ty.oid = w.typ
  WHERE NOT (ty.typtype <> 'd' AND ty.typcategory = 'A' AND ty.typelem <> 0)
    AND NOT (ty.typtype = 'd' AND EXISTS (
      SELECT 1 FROM pg_namespace tn
      WHERE tn.oid = ty.typnamespace AND tn.nspname = ANY($1::text[])
    ))
  UNION ALL
  SELECT k.conrelid, 'foreign_key', (
      SELECT array_agg(a.attname::text ORDER BY u.ord)
      FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
      JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.attnum
    ), k.conname::text, 'pg_class'::regclass, k.confrelid, 0, (
      SELECT CASE WHEN count(*) = 1 THEN min(a.attname::text)
        ELSE '(' || string_agg(a.attname::text, ', ' ORDER BY u.ord) || ')' END
      FROM unnest(k.confkey) WITH ORDINALITY AS u(attnum, ord)
      JOIN pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = u.attnum
    )
  FROM pg_constraint k
  JOIN tbl t ON t.oid = k.conrelid
  WHERE k.contype = 'f' AND k.conparentid = 0
  UNION ALL
  SELECT h.inhrelid,
    CASE WHEN c.relispartition AND NOT h.inhdetachpending THEN 'partition' ELSE 'inherits' END,
    ARRAY[]::text[], NULL, 'pg_class'::regclass, h.inhparent, 0, NULL
  FROM pg_inherits h
  JOIN pg_class c ON c.oid = h.inhrelid
  JOIN tbl t ON t.oid = h.inhrelid
),
resolved AS (
  -- 5. Each distinct target named: its schema and its name in parts, from the catalog of its class
  SELECT g.refclassid, g.refobjid, g.refobjsubid,
    COALESCE(rn.nspname, tn.nspname, pn.nspname, opn.nspname, ocn.nspname, ofn.nspname, kn.nspname,
      CASE WHEN rc.oid IS NULL AND ty.oid IS NULL AND p.oid IS NULL AND op.oid IS NULL
        AND oc.oid IS NULL AND ofa.oid IS NULL AND co.oid IS NULL
        THEN (pg_identify_object(g.refclassid, g.refobjid, g.refobjsubid)).schema END) AS schema,
    CASE
      WHEN rc.oid IS NOT NULL THEN
        CASE WHEN g.refobjsubid = 0 THEN ARRAY[rc.relname::text]
          ELSE ARRAY[rc.relname::text, (
            SELECT a.attname::text FROM pg_attribute a
            WHERE a.attrelid = rc.oid AND a.attnum = g.refobjsubid
          )] END
      WHEN ty.oid IS NOT NULL THEN ARRAY[COALESCE((
        SELECT et.typname::text FROM pg_type et
        WHERE ty.typtype <> 'd' AND ty.typcategory = 'A' AND et.oid = ty.typelem
      ), ty.typname::text)]
      WHEN p.oid IS NOT NULL THEN ARRAY[p.proname || '(' || COALESCE((
        SELECT string_agg(format_type(u.t, NULL), ', ' ORDER BY u.o)
        FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY AS u(t, o)
      ), '') || ')']
      WHEN op.oid IS NOT NULL THEN ARRAY[op.oprname || '(' ||
        CASE WHEN op.oprleft = 0 THEN 'NONE' ELSE format_type(op.oprleft, NULL) END || ', ' ||
        CASE WHEN op.oprright = 0 THEN 'NONE' ELSE format_type(op.oprright, NULL) END || ')']
      WHEN oc.oid IS NOT NULL THEN ARRAY[oc.opcname::text]
      WHEN ofa.oid IS NOT NULL THEN ARRAY[ofa.opfname::text]
      WHEN co.oid IS NOT NULL THEN ARRAY[co.collname::text]
      ELSE ARRAY[COALESCE((pg_identify_object(g.refclassid, g.refobjid, g.refobjsubid)).name,
        (pg_identify_object_as_address(g.refclassid, g.refobjid, g.refobjsubid)).object_names[
          cardinality((pg_identify_object_as_address(
            g.refclassid, g.refobjid, g.refobjsubid)).object_names)])]
    END AS parts
  FROM (SELECT DISTINCT refclassid, refobjid, refobjsubid FROM src) g
  LEFT JOIN pg_class rc ON g.refclassid = 'pg_class'::regclass AND rc.oid = g.refobjid
  LEFT JOIN pg_namespace rn ON rn.oid = rc.relnamespace
  LEFT JOIN pg_type ty ON g.refclassid = 'pg_type'::regclass AND ty.oid = g.refobjid
  LEFT JOIN pg_namespace tn ON tn.oid = ty.typnamespace
  LEFT JOIN pg_proc p ON g.refclassid = 'pg_proc'::regclass AND p.oid = g.refobjid
  LEFT JOIN pg_namespace pn ON pn.oid = p.pronamespace
  LEFT JOIN pg_operator op ON g.refclassid = 'pg_operator'::regclass AND op.oid = g.refobjid
  LEFT JOIN pg_namespace opn ON opn.oid = op.oprnamespace
  LEFT JOIN pg_opclass oc ON g.refclassid = 'pg_opclass'::regclass AND oc.oid = g.refobjid
  LEFT JOIN pg_namespace ocn ON ocn.oid = oc.opcnamespace
  LEFT JOIN pg_opfamily ofa ON g.refclassid = 'pg_opfamily'::regclass AND ofa.oid = g.refobjid
  LEFT JOIN pg_namespace ofn ON ofn.oid = ofa.opfnamespace
  LEFT JOIN pg_collation co ON g.refclassid = 'pg_collation'::regclass AND co.oid = g.refobjid
  LEFT JOIN pg_namespace kn ON kn.oid = co.collnamespace
)
-- 6. Those whose target is in a schema that is not covered and that PostgreSQL and bfloo do not own
SELECT DISTINCT s.table_oid, s.kind, s.columns, s.name AS referrer_name,
  r.schema AS target_schema,
  CASE WHEN s.extra IS NULL THEN r.parts ELSE r.parts || s.extra END AS target_parts
FROM src s
JOIN resolved r ON r.refclassid = s.refclassid AND r.refobjid = s.refobjid
  AND r.refobjsubid = s.refobjsubid
WHERE r.schema IS NOT NULL
  AND r.schema <> ALL($1::text[])
  AND r.schema <> ALL($2::text[])
  AND NOT starts_with(r.schema, $3::text)`;
