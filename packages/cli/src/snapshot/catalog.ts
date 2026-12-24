// The queries a snapshot is read with, set-based over PostgreSQL's catalogs, and the rows they
// answer with as pg types them

// The relations a snapshot covers, as a WHERE over `pg_class c` joined to `pg_namespace n`: plain
// and partitioned tables in the schemas given. The list is the query's first parameter (`$1`, an
// array of text), matched by exact name: no LIKE and no case folding, so a name with a quote, a dot
// or a space matches itself and nothing else. A query that uses it takes that parameter. Every
// operator and type is written with `pg_catalog`, so it means the same under the display path
// (`DISPLAY_PATH`), which lists schemas a team writes to
const COVERED = `c.relkind OPERATOR(pg_catalog.=) ANY (ARRAY['r', 'p']::pg_catalog."char"[])
  AND n.nspname OPERATOR(pg_catalog.=) ANY($1::pg_catalog.text[])`;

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
  /**
   * The partition's bounds as the stored tree's text (`relpartbound`), read under the same rule
   * as `parent_bound`; null for a table that is no partition (as of 2026-12-10).
   */
  parent_bound_tree: string | null;
  /** The partition key as `pg_get_partkeydef` prints it (`RANGE (ts)`); null for a plain table. */
  partition_key: string | null;
  /** `partstrat`, one letter: `l`, `r` or `h`; null for a table that is not partitioned. */
  partition_strategy: string | null;
  /**
   * `partattrs` as pg types an array of `smallint`: the key's attribute numbers, 0 for an
   * expression; null for a table that is not partitioned.
   */
  partition_columns: number[] | null;
  /** `partclass` as pg types an array of `oid`; null for a table that is not partitioned. */
  partition_classes: number[] | null;
  /** `partcollation` as pg types an array of `oid`; null for a table that is not partitioned. */
  partition_collations: number[] | null;
  /**
   * `partexprs` as the stored tree's text; null for a key of columns only and for a table that is
   * not partitioned.
   */
  partition_expressions: string | null;
}

/**
 * Every covered table (those of the schemas given, `$1`: an array of text, as for every query
 * below but {@link SCHEMAS}), in the order a snapshot lists them: byte order, as no locale decides
 * it.
 * Each carries the extension that created it, found in one pass by the dependency PostgreSQL
 * records for it (`deptype` `e`), or else the nearest ancestor's through the partitions' links in
 * `pg_inherits`: a partition added to an extension's table after the extension was installed has
 * no dependency of its own (as of 2026-11-12). A table that only `INHERITS` from an extension's
 * table is no partition, so it is the team's own and carries none. A partition (`relispartition`) carries its one parent, the
 * partitioned table `pg_inherits` names, unless its `DETACH PARTITION ... CONCURRENTLY` is half
 * done (`inhdetachpending`): queries on the parent already skip it, so it counts as detached
 * (as of 2026-11-13), and its bounds as `pg_get_expr` prints them and as the stored tree's text
 * (`relpartbound`, as of 2026-12-10). An `INHERITS` child is no partition and has none. A
 * partitioned table carries its key as `pg_partitioned_table` stores it: how it is split, the
 * attribute numbers, operator classes and collations of its key columns, and the expressions'
 * tree (`partexprs`, as of 2026-12-10); the id vectors are read as arrays of numbers. The caller
 * pins `search_path` and the print settings, as for {@link COLUMNS}, and decides which are left
 * out.
 */
export const TABLES = `SELECT c.oid, n.nspname AS namespace, c.relname AS name, c.relkind,
  (WITH RECURSIVE line(oid, depth) AS (
      SELECT c.oid, 0
      UNION
      SELECT i.inhparent, line.depth + 1 FROM line
      JOIN pg_class lc ON lc.oid = line.oid AND lc.relispartition
      JOIN pg_inherits i ON i.inhrelid = line.oid
    )
    SELECT e.extname FROM line
    JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = line.oid
      AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
    JOIN pg_extension e ON e.oid = d.refobjid
    ORDER BY line.depth
    LIMIT 1) AS extension,
  pc.oid AS parent_oid, pn.nspname AS parent_namespace, pc.relname AS parent_name,
  CASE WHEN pc.oid IS NOT NULL THEN pg_get_expr(c.relpartbound, c.oid) END AS parent_bound,
  CASE WHEN pc.oid IS NOT NULL THEN c.relpartbound::text END AS parent_bound_tree,
  CASE WHEN c.relkind = 'p' THEN pg_get_partkeydef(c.oid) END AS partition_key,
  pt.partstrat::text AS partition_strategy,
  string_to_array(pt.partattrs::text, ' ')::int2[] AS partition_columns,
  string_to_array(pt.partclass::text, ' ')::oid[] AS partition_classes,
  string_to_array(pt.partcollation::text, ' ')::oid[] AS partition_collations,
  pt.partexprs::text AS partition_expressions
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_inherits pi ON c.relispartition AND pi.inhrelid = c.oid AND NOT pi.inhdetachpending
LEFT JOIN pg_class pc ON pc.oid = pi.inhparent
LEFT JOIN pg_namespace pn ON pn.oid = pc.relnamespace
LEFT JOIN pg_partitioned_table pt ON pt.partrelid = c.oid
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
   * The chain of types under the column's domain, each printed by `format_type` of the domain's
   * `typbasetype` and `typtypmod` and joined by ` over ` (`public.d1 over integer` for a domain
   * over a domain over integer), for a column of a domain or of an array of one; null for any other
   * column (as of 2026-12-19).
   */
  type_over: string | null;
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
  /**
   * The default's stored tree as PostgreSQL writes it (`pg_attrdef.adbin` as text, locations
   * included: the snapshot reads it, as of 2026-12-10); null for none and for a generated column.
   */
  default_tree: string | null;
  /**
   * The stored tree of a stored or virtual generated column's expression, as for `default_tree`;
   * null for any other (as of 2026-11-25).
   */
  generated_tree: string | null;
}

/**
 * Every live column of every covered table, by table and column number. A column's default and
 * its generation expression both sit in `pg_attrdef`, told apart by `attgenerated`, each printed
 * and as the stored tree's text (the snapshot parses it, as of 2026-12-10), for a stored and a
 * virtual generated column alike (`attgenerated` `s`
 * and `v`, the second from PostgreSQL 18; it never matches before, as of 2026-11-25), with the
 * kind named beside it; its collation is named only where it isn't its type's own,
 * schema-qualified outside `pg_catalog`, and its type, modifier and collation are also given by
 * oid, which a comparison within one database uses. A column of a domain, or of an array of one,
 * also gets the chain of the types under the domain (`type_over`, a recursive subquery that walks
 * down while the type is a domain, as of 2026-12-19). Whether its NOT NULL is validated comes from
 * its NOT NULL constraint row, which PostgreSQL 18 keeps in `pg_constraint` (`contype` `n`, a
 * subquery that finds none on 15 to 17, where it answers true); the row is never a constraint of
 * the snapshot ({@link CONSTRAINTS} leaves it out). Types and
 * defaults are written by `format_type` and `pg_get_expr` by the session's `search_path`, so the
 * caller pins it (`readSnapshotIn`).
 */
export const COLUMNS = `SELECT a.attrelid AS table_oid, a.attnum, a.attname AS name,
  format_type(a.atttypid, a.atttypmod) AS type,
  (WITH RECURSIVE chain(typid, depth) AS (
    SELECT dt.oid, 1 FROM pg_catalog.pg_type dt
    WHERE dt.typtype = 'd' AND dt.oid = CASE
      WHEN t.typtype = 'd' THEN t.oid
      WHEN t.typcategory = 'A' AND t.typelem <> 0 THEN t.typelem END
    UNION ALL
    SELECT bt.oid, chain.depth + 1 FROM chain
    JOIN pg_catalog.pg_type dt ON dt.oid = chain.typid
    JOIN pg_catalog.pg_type bt ON bt.oid = dt.typbasetype AND bt.typtype = 'd'
  )
  SELECT string_agg(pg_catalog.format_type(dt.typbasetype, dt.typtypmod), ' over ' ORDER BY chain.depth)
  FROM chain JOIN pg_catalog.pg_type dt ON dt.oid = chain.typid) AS type_over,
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
  CASE WHEN a.attgenerated = '' THEN d.adbin::text END AS default_tree,
  CASE WHEN a.attgenerated IN ('s', 'v') THEN d.adbin::text END AS generated_tree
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
  /**
   * A check's stored tree as PostgreSQL writes it (`conbin` as text, locations included: the
   * snapshot reads it, as of 2026-12-10); null for any other constraint.
   */
  check_tree: string | null;
  /**
   * `conpfeqop` as pg types an array of `oid`: the equality operators of a foreign key between its
   * referenced and its referencing column, one for each column; null for any other constraint
   * (as of 2026-12-10).
   */
  primary_foreign_equality: number[] | null;
  /** `conppeqop` as pg types an array of `oid`; null for any other constraint. */
  primary_equality: number[] | null;
  /** `conffeqop` as pg types an array of `oid`; null for any other constraint. */
  foreign_equality: number[] | null;
  /**
   * `conexclop` as pg types an array of `oid`: an exclusion constraint's operators, and those of
   * a key `WITHOUT OVERLAPS` on PostgreSQL 18; null for any other constraint.
   */
  exclusion: number[] | null;
  /**
   * A check's expression as `pg_get_expr(conbin, conrelid, true)` prints it under the pinned path
   * (as of 2026-12-12), such as `price > 0::numeric`, `public.positive(v)` or, for a reference to
   * the table's whole row, `w.* IS NOT NULL`; null for any other constraint.
   */
  check_printed: string | null;
  /**
   * A foreign key's equality operators (`conpfeqop`, "PK = FK") by the types on each side (as of
   * 2026-12-12): a `jsonb` array pg parses, one object `{ referenced, referencing, operator }` for
   * each key column in key order, each side `format_type` of the operator's `oprleft` (the
   * referenced column's) or `oprright` (the referencing column's), or null for a pseudo-type
   * (`anyenum`, `anyarray`, ...: the operator takes the column's own type, so a count casts
   * nothing) and for an operator `pg_operator` has no row for, and the operator itself as
   * `{ schema, name }` (null for an operator with no row). Null for any other constraint. Typed
   * `unknown`: it is narrowed at run time, by `printedEqualityOf`.
   */
  equality_types: unknown;
  /** Whether a check is NO INHERIT (`connoinherit`); false for any other constraint. */
  no_inherit: boolean;
  /**
   * `conindid` of a primary key, unique or exclusion constraint, a number to pg: the index that
   * backs it. Null for any other constraint, whose `conindid` is 0 or, for a foreign key, the
   * referenced table's index.
   */
  backing_index_oid: number | null;
  /**
   * The names of the columns `confkey` lists, in the key's order, read through the referenced
   * table's own columns (as of 2026-12-10); null for a constraint that is not a foreign key.
   */
  ref_column_names: string[] | null;
  /**
   * The names of the columns `conkey` lists, in the key's order, from the same row as `columns`:
   * a column's name, for the 0 an exclusion constraint's expression has the expression as the
   * backing index prints it, and for the 0 a check's reference to the whole row has the table's
   * name and `.*`, quoted where needed, as `pg_get_expr` prints that reference (`t.*`, as of
   * 2026-12-12); null where `columns` is.
   */
  column_names: (string | null)[] | null;
  /**
   * The names of the columns `confdelsetcols` lists, in its order, from the same row as
   * `on_delete_columns`; null where that is. A null item would be a column PostgreSQL has no
   * row for, which `namesOf` refuses.
   */
  on_delete_column_names: (string | null)[] | null;
  /**
   * The backing index's access method (`pg_am.amname`); null where `backing_index_oid` is. The
   * `backing_` columns below are the backing index's own rows (as of 2026-12-10), each null
   * exactly where it is.
   */
  backing_method: string | null;
  /** The backing index's `INCLUDE` columns of `indkey`, as {@link IndexRow.includes}. */
  backing_includes: number[] | null;
  /** The backing index's expressions as the stored tree's text (`indexprs`); null for none. */
  backing_expressions_tree: string | null;
  /** The backing index's `WHERE` condition as the stored tree's text (`indpred`); null for none. */
  backing_predicate_tree: string | null;
  /** The backing index's `indclass`, as {@link IndexRow.operator_classes}. */
  backing_operator_classes: number[] | null;
  /** The backing index's `indcollation`, as {@link IndexRow.key_collations}. */
  backing_collations: number[] | null;
  /** The backing index's `indoption`, as {@link IndexRow.key_options}. */
  backing_key_options: number[] | null;
  /** The backing index's operator class options, as {@link IndexRow.class_options}. */
  backing_class_options: string[][] | null;
  /** The backing index's `indnullsnotdistinct`. */
  backing_nulls_not_distinct: boolean | null;
  /** The backing index's storage options, as {@link IndexRow.options}. */
  backing_options: string[] | null;
  /** The backing index's key columns as printed, as {@link IndexRow.printed_keys}. */
  backing_printed_keys: (string | null)[] | null;
  /** The backing index's condition as printed, as {@link IndexRow.printed_predicate}. */
  backing_printed_predicate: string | null;
  /**
   * `conperiod`: whether the constraint is over a period, a foreign key with `PERIOD` or a key
   * `WITHOUT OVERLAPS` (PostgreSQL 18 and later); false on 15 to 17, where the column does not
   * exist (as of 2026-12-10).
   */
  period: boolean;
}

// Whether a constraint is enforced. `pg_constraint.conenforced` exists only from PostgreSQL 18
// (as of 2026-11-25), so naming it would fail the whole query with "undefined column" on 15 to 17;
// the row read as JSON has the key only where the column exists, and a missing key is true there,
// where every constraint is enforced. One query text so serves every supported major
const ENFORCED = `COALESCE((to_jsonb(k) ->> 'conenforced')::boolean, true)`;

// Whether a constraint is over a period. `pg_constraint.conperiod` exists only from PostgreSQL 18
// (as of 2026-12-10), so it is read as `ENFORCED` is, from the row as JSON; a missing key is false
// there, where no constraint is over a period
const PERIOD = `COALESCE((to_jsonb(k) ->> 'conperiod')::boolean, false)`;

// The options of each key column's operator class of an index (as of 2026-12-10), such as
// `siglen=64` of `gist_trgm_ops`: PostgreSQL keeps them in the `attoptions` of the index's own
// `pg_attribute` rows and nowhere else. A scalar subquery of one `jsonb` value, an array with one
// entry for each key column in order, each an array of the column's options sorted in byte order
// and empty for a column that has none. `indexOid` and `keyCount` are SQL expressions of the
// caller's: the index's oid and its number of key columns
function keyClassOptions(indexOid: string, keyCount: string): string {
  return `(SELECT COALESCE(jsonb_agg(
      COALESCE((SELECT jsonb_agg(o ORDER BY o COLLATE "C") FROM unnest(ia.attoptions) AS o),
        '[]'::jsonb) ORDER BY ia.attnum), '[]'::jsonb)
    FROM pg_attribute ia WHERE ia.attrelid = ${indexOid} AND ia.attnum BETWEEN 1 AND ${keyCount})`;
}

// Each key column of an index as PostgreSQL prints it alone (as of 2026-12-11): an array of `text`
// with one entry for each key column in order, an expression's `pg_get_indexdef(index, n, true)`,
// and NULL for a plain column (its `indkey` entry is not 0), whose print would only be its name.
// Printed under the path the caller pinned, so an object outside `pg_catalog` has its schema.
// `index` is the SQL alias of the caller's `pg_index` row
function printedKeys(index: string): string {
  return `ARRAY(SELECT CASE WHEN (string_to_array(${index}.indkey::text, ' ')::int2[])[k] = 0
      THEN pg_get_indexdef(${index}.indexrelid, k, true) END
    FROM generate_series(1, ${index}.indnkeyatts) AS k ORDER BY k)`;
}

// The input types and the name of a foreign key's equality operators (as of 2026-12-12), as one
// `jsonb` array with an object `{referenced, referencing, operator}` for each key column in key
// order, NULL for a constraint that is not a foreign key. A side is `format_type` of `oprleft` (the
// referenced column's) or `oprright` (the referencing one's) under the path the caller pinned, so a
// type outside `pg_catalog` has its schema; and NULL for a pseudo-type (`typtype = 'p'`), which a
// cast cannot name, and for an operator with no row (a `LEFT JOIN` keeps the position). The operator
// is `{schema, name}` of its row (`nspname` of `oprnamespace`, `oprname`), unquoted, and NULL for
// an operator with no row. `k` is the SQL alias of the caller's `pg_constraint` row
const EQUALITY_TYPES = `CASE WHEN k.contype = 'f' THEN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'referenced', CASE WHEN lt.typtype <> 'p' THEN format_type(o.oprleft, NULL) END,
      'referencing', CASE WHEN rt.typtype <> 'p' THEN format_type(o.oprright, NULL) END,
      'operator', CASE WHEN o.oid IS NOT NULL
        THEN jsonb_build_object('schema', opn.nspname, 'name', o.oprname) END
    ) ORDER BY e.position), '[]'::jsonb)
    FROM unnest(k.conpfeqop) WITH ORDINALITY AS e(operator, position)
    LEFT JOIN pg_operator o ON o.oid = e.operator
    LEFT JOIN pg_namespace opn ON opn.oid = o.oprnamespace
    LEFT JOIN pg_type lt ON lt.oid = o.oprleft
    LEFT JOIN pg_type rt ON rt.oid = o.oprright) END`;

// The names of an index's key columns (`key` true) or of its `INCLUDE` columns (`key` false), as an
// array of `text` in `indkey`'s order: a plain column's `attname` from the index's table, and a key
// expression, whose `indkey` entry is 0, as `pg_get_indexdef(index, n, true)` prints it under the
// pinned path. Empty, never NULL, for an index with no such columns. `index` is the SQL alias of
// the caller's `pg_index` row
function indexedNames(index: string, key: boolean): string {
  return `COALESCE((SELECT array_agg(CASE WHEN u.attnum = 0
        THEN pg_get_indexdef(${index}.indexrelid, u.position::int, true)
        ELSE ta.attname::text END ORDER BY u.position)
      FROM unnest(string_to_array(${index}.indkey::text, ' ')::int2[]) WITH ORDINALITY AS u(attnum, position)
      LEFT JOIN pg_attribute ta ON ta.attrelid = ${index}.indrelid AND ta.attnum = u.attnum
      WHERE u.position ${key ? '<=' : '>'} ${index}.indnkeyatts), ARRAY[]::text[])`;
}

// The constraints a snapshot reads, as the `WHERE` of a query over `pg_constraint k` and its table
// `c` in `n`: those of the covered tables of the five kinds kept, and either no clone of a
// parent's (`conparentid` unset) or only the clones (`clones` true). Written with `pg_catalog`
// operators and types, as `COVERED` is
function readConstraints(clones: boolean): string {
  return `WHERE ${COVERED}
  AND k.contype OPERATOR(pg_catalog.=) ANY (ARRAY['p', 'u', 'f', 'c', 'x']::pg_catalog."char"[])
  AND k.conparentid OPERATOR(pg_catalog.${clones ? '<>' : '='}) 0::pg_catalog.oid`;
}

// The `WHERE` of the constraints a table has of its own
const READ_CONSTRAINTS = readConstraints(false);

/**
 * Every constraint of every covered table (primary key, unique, foreign key, check and exclusion;
 * NOT NULL is not kept in `pg_constraint` by PostgreSQL 15 to 17; 18 keeps it there, and the query
 * leaves it out, as a property of its column ({@link COLUMNS} reads its validity), as of
 * 2026-11-25), by table and then name in byte order, each printed by `pg_get_constraintdef` and
 * also by what is stored: its columns, the foreign key's table, columns and actions, a check's
 * expression as the stored tree's text and whether it is NO INHERIT, and the four lists of
 * operators the constraint keeps (`conpfeqop`, `conppeqop`, `conffeqop`, `conexclop`, as of
 * 2026-12-10), and whether it is over a period (`conperiod`, read where the major has it). A
 * foreign key's referenced columns are also read by name, as are the columns of `conkey` and
 * `confdelsetcols`, and a primary key, unique and exclusion constraint's backing index by what it
 * stores (its access method, expressions, condition, operator classes, collations, key options,
 * operator class options and storage options, `INCLUDE` columns and `NULLS NOT DISTINCT`) and by
 * its keys and condition as printed (as of 2026-12-11), as an index of its own is read
 * ({@link INDEXES}). A check's expression is also read as printed (`pg_get_expr`), and a foreign
 * key's equality operators by their schema and name and the types on each side of them
 * (`format_type` of `oprleft` and `oprright`, as of 2026-12-12).
 * The per-partition clones PostgreSQL makes of a constraint a person wrote (`conparentid` set) are
 * left out (as of 2026-11-12): a partition's copy of its parent's primary key, unique key or
 * foreign key, and the foreign key a referencing table gets for each partition of the table it
 * points at. So adding a partition adds no constraint. {@link CLONED_CONSTRAINTS} reads those the
 * same way, apart. What a partition or an `INHERITS` child receives without a clone, such as a
 * check (`conislocal` false), is included: a partition is a table of its own. The caller pins
 * `search_path`, as for {@link COLUMNS}.
 */
export const CONSTRAINTS = constraintsQuery(READ_CONSTRAINTS);

/**
 * Every clone PostgreSQL keeps on a covered table for another table's constraint (`conparentid`
 * set, of the kinds {@link CONSTRAINTS} reads), as that query reads a constraint, by table and
 * then name in byte order (as of 2026-12-24): a partition's copy of its parent's primary key,
 * unique key or foreign key, and the foreign key a referencing table gets for each partition of
 * the table it points at. Read whole, so a copy that becomes the table's own as a partition is
 * detached is told from an addition or a removal, and a change or a removal of it after the
 * detach is told as one of any constraint. The caller pins `search_path`, as for {@link COLUMNS}.
 */
export const CLONED_CONSTRAINTS = constraintsQuery(readConstraints(true));

// The query of {@link CONSTRAINTS}, over the constraints the `WHERE` given picks
function constraintsQuery(where: string): string {
  return `SELECT k.conrelid AS table_oid, k.oid, k.conname AS name, k.contype,
  pg_get_constraintdef(k.oid) AS definition, k.conkey AS columns,
  k.condeferrable AS deferrable, k.condeferred AS deferred, k.convalidated AS validated,
  ${ENFORCED} AS enforced, k.confrelid AS ref_oid, fn.nspname AS ref_namespace, fc.relname AS ref_name,
  k.confkey AS ref_columns, NULLIF(k.confupdtype, ' ') AS on_update,
  NULLIF(k.confdeltype, ' ') AS on_delete, k.confdelsetcols AS on_delete_columns,
  NULLIF(k.confmatchtype, ' ') AS match_type,
  CASE WHEN k.contype = 'c' THEN k.conbin::text END AS check_tree,
  k.conpfeqop AS primary_foreign_equality, k.conppeqop AS primary_equality,
  k.conffeqop AS foreign_equality, k.conexclop AS exclusion,
  CASE WHEN k.contype = 'c' THEN pg_get_expr(k.conbin, k.conrelid, true) END AS check_printed,
  ${EQUALITY_TYPES} AS equality_types,
  (k.contype = 'c' AND k.connoinherit) AS no_inherit,
  CASE WHEN k.contype IN ('p', 'u', 'x') THEN k.conindid END AS backing_index_oid,
  (SELECT array_agg(ra.attname::text ORDER BY rk.position)
    FROM unnest(k.confkey) WITH ORDINALITY AS rk(attnum, position)
    JOIN pg_attribute ra ON ra.attrelid = k.confrelid AND ra.attnum = rk.attnum
  ) AS ref_column_names,
  (SELECT array_agg(CASE WHEN ck.attnum = 0 AND k.contype = 'c' THEN format('%I.*', c.relname)
      WHEN ck.attnum = 0 THEN pg_get_indexdef(k.conindid, ck.position::int, true)
      ELSE ca.attname::text END ORDER BY ck.position)
    FROM unnest(k.conkey) WITH ORDINALITY AS ck(attnum, position)
    LEFT JOIN pg_attribute ca ON ca.attrelid = k.conrelid AND ca.attnum = ck.attnum
  ) AS column_names,
  (SELECT array_agg(da.attname::text ORDER BY dk.position)
    FROM unnest(k.confdelsetcols) WITH ORDINALITY AS dk(attnum, position)
    LEFT JOIN pg_attribute da ON da.attrelid = k.conrelid AND da.attnum = dk.attnum
  ) AS on_delete_column_names,
  bam.amname AS backing_method,
  (string_to_array(bi.indkey::text, ' ')::int2[])[bi.indnkeyatts + 1:bi.indnatts] AS backing_includes,
  bi.indexprs::text AS backing_expressions_tree, bi.indpred::text AS backing_predicate_tree,
  string_to_array(bi.indclass::text, ' ')::oid[] AS backing_operator_classes,
  string_to_array(bi.indcollation::text, ' ')::oid[] AS backing_collations,
  string_to_array(bi.indoption::text, ' ')::int2[] AS backing_key_options,
  CASE WHEN bi.indexrelid IS NOT NULL
    THEN ${keyClassOptions('bi.indexrelid', 'bi.indnkeyatts')} END AS backing_class_options,
  bi.indnullsnotdistinct AS backing_nulls_not_distinct,
  (SELECT array_agg(o ORDER BY o COLLATE "C") FROM unnest(bc.reloptions) AS o) AS backing_options,
  CASE WHEN bi.indexrelid IS NOT NULL THEN ${printedKeys('bi')} END AS backing_printed_keys,
  pg_get_expr(bi.indpred, bi.indrelid, true) AS backing_printed_predicate,
  ${PERIOD} AS period
FROM pg_constraint k
JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_class fc ON fc.oid = k.confrelid
LEFT JOIN pg_namespace fn ON fn.oid = fc.relnamespace
LEFT JOIN pg_index bi ON bi.indexrelid = k.conindid AND k.contype IN ('p', 'u', 'x')
LEFT JOIN pg_class bc ON bc.oid = bi.indexrelid
LEFT JOIN pg_am bam ON bam.oid = bc.relam
${where}
ORDER BY k.conrelid, k.conname COLLATE "C"`;
}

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
  /**
   * The names of the key columns, in key order, from the same row as `columns`: a plain column's
   * name, an expression as `pg_get_indexdef(indexrelid, n, true)` prints it.
   */
  key_names: (string | null)[];
  /** The names of the `INCLUDE` columns, in order, from the same row as `includes`; empty for none. */
  include_names: (string | null)[];
  /**
   * The key's expressions as the stored tree's text (`indexprs`, locations included: the snapshot
   * reads it, as of 2026-12-10); null for an index over columns only.
   */
  expressions_tree: string | null;
  /** The `WHERE` condition as the stored tree's text (`indpred`); null for none. */
  predicate_tree: string | null;
  /**
   * `indclass` as pg types an array of `oid`: the operator class of each key column (as of
   * 2026-12-10).
   */
  operator_classes: number[];
  /** `indcollation` as pg types an array of `oid`: the collation of each key column. */
  key_collations: number[];
  /** `indoption` as pg types an array of `smallint`: the flag bits of each key column. */
  key_options: number[];
  /**
   * The options of each key column's operator class (the `attoptions` of the index's own
   * `pg_attribute` rows), as `jsonb` pg parses into arrays: one array for each key column, each
   * sorted in byte order and empty for a column whose operator class has none (as of 2026-12-10).
   */
  class_options: string[][];
  /** `indnullsnotdistinct`. */
  nulls_not_distinct: boolean;
  /** `indisvalid`. */
  valid: boolean;
  /** The index's storage options (`pg_class.reloptions`) sorted in byte order; null for none. */
  options: string[] | null;
  /**
   * Each key column as `pg_get_indexdef(indexrelid, n, true)` prints it under the pinned path, one
   * entry for each key column in order, null for a plain column (as of 2026-12-11).
   */
  printed_keys: (string | null)[];
  /** The `WHERE` condition as `pg_get_expr(indpred, indrelid, true)` prints it; null for none. */
  printed_predicate: string | null;
}

// The attnums `indkey` lists, as a one-based array: the first `indnkeyatts` are the key, the rest
// the `INCLUDE` columns
const INDEX_ATTNUMS = `string_to_array(i.indkey::text, ' ')::int2[]`;

// The indexes a snapshot reads, as the `FROM` and `WHERE` of a query over `pg_index i`, its class
// `ic`, its access method `am` and its table `c` in `n`: those of the covered tables that no
// primary key, unique or exclusion constraint backs (`pg_constraint.conindid`; a foreign key's is
// the referenced table's unique index, which stays) and that are no partition's copy of its
// parent's (`relispartition`), or, with `clones` true, only those that are such a copy. Written with
// `pg_catalog` tables, operators and types, as `COVERED` is
function readIndexes(clones: boolean): string {
  return `FROM pg_catalog.pg_index i
JOIN pg_catalog.pg_class ic ON ic.oid OPERATOR(pg_catalog.=) i.indexrelid
JOIN pg_catalog.pg_am am ON am.oid OPERATOR(pg_catalog.=) ic.relam
JOIN pg_catalog.pg_class c ON c.oid OPERATOR(pg_catalog.=) i.indrelid
JOIN pg_catalog.pg_namespace n ON n.oid OPERATOR(pg_catalog.=) c.relnamespace
WHERE ${COVERED}
  AND ${clones ? '' : 'NOT '}ic.relispartition
  AND NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint k
    WHERE k.conindid OPERATOR(pg_catalog.=) i.indexrelid
      AND k.contype OPERATOR(pg_catalog.=) ANY (ARRAY['p', 'u', 'x']::pg_catalog."char"[])
  )`;
}

// The `FROM` and `WHERE` of the indexes a table has of its own
const READ_INDEXES = readIndexes(false);

/**
 * Every index of every covered table that no constraint backs, by table and then name in byte
 * order, each printed by `pg_get_indexdef` and also by what is stored: its method, uniqueness,
 * key columns (0 for an expression), `INCLUDE` columns, the names of both, expressions and `WHERE`
 * condition (as the stored trees' text), the operator class, collation and options of each key
 * column (`indclass`, `indcollation`, `indoption`, and the options of each operator class, as of
 * 2026-12-10), `NULLS NOT DISTINCT`, validity and storage options (`WITH (...)`); and each key
 * expression and the condition printed alone (as of 2026-12-11), as a later run sends them to
 * another database. An index that backs a primary key, a unique or an exclusion constraint
 * (`pg_constraint.conindid`) is left out, as the constraint tells it; a foreign key's `conindid` is
 * the referenced table's unique index, which stays. The copy of a partitioned table's index on
 * each partition (`relispartition`, also in `pg_inherits`) is left out, so the index is read once,
 * on the table that declares it, and adding a partition adds no index (as of 2026-11-12);
 * {@link CLONED_INDEXES} reads those copies the same way, apart. The caller pins `search_path`, as
 * for {@link COLUMNS}.
 */
export const INDEXES = indexesQuery(READ_INDEXES);

/**
 * Every copy of a parent's index that PostgreSQL keeps on a covered partition (`relispartition`)
 * and that no primary key, unique or exclusion constraint backs, as {@link INDEXES} reads an
 * index, by table and then name in byte order (as of 2026-12-24). A backing index is told by its
 * constraint, a clone's too ({@link CLONED_CONSTRAINTS}). Read whole, so a copy that becomes the
 * table's own as a partition is detached is told from an addition or a removal, and a change or a
 * removal of it after the detach is told as one of any index. The caller pins `search_path`, as
 * for {@link COLUMNS}.
 */
export const CLONED_INDEXES = indexesQuery(readIndexes(true));

// The query of {@link INDEXES}, over the indexes the `FROM` and `WHERE` given pick
function indexesQuery(from: string): string {
  return `SELECT i.indrelid AS table_oid, ic.oid, ic.relname AS name,
  pg_get_indexdef(i.indexrelid) AS definition, am.amname AS method, i.indisunique AS is_unique,
  (${INDEX_ATTNUMS})[1:i.indnkeyatts] AS columns,
  (${INDEX_ATTNUMS})[i.indnkeyatts + 1:i.indnatts] AS includes,
  ${indexedNames('i', true)} AS key_names, ${indexedNames('i', false)} AS include_names,
  i.indexprs::text AS expressions_tree, i.indpred::text AS predicate_tree,
  string_to_array(i.indclass::text, ' ')::oid[] AS operator_classes,
  string_to_array(i.indcollation::text, ' ')::oid[] AS key_collations,
  string_to_array(i.indoption::text, ' ')::int2[] AS key_options,
  ${keyClassOptions('i.indexrelid', 'i.indnkeyatts')} AS class_options,
  i.indnullsnotdistinct AS nulls_not_distinct, i.indisvalid AS valid,
  (SELECT array_agg(o ORDER BY o COLLATE "C") FROM unnest(ic.reloptions) AS o) AS options,
  ${printedKeys('i')} AS printed_keys,
  pg_get_expr(i.indpred, i.indrelid, true) AS printed_predicate
${from}
ORDER BY i.indrelid, ic.relname COLLATE "C"`;
}

/**
 * Sets the `search_path` of the display print (as of 2026-12-11): `pg_catalog`, then the schemas
 * that hold an extension (`pg_extension.extnamespace`), then the covered schemas not already
 * listed, and `pg_temp` last, each by `quote_ident`, the extensions' and then the covered ones in
 * byte order, for the transaction. Under it PostgreSQL writes an object of an extension, and a
 * person's own object in a covered schema, without its schema: a person's `public.norm(text)` is
 * `norm(text)` on both sides of a comparison whichever schema an extension was put in, so the
 * path never makes it differ. It is written with `pg_catalog` names alone, as it runs under the
 * pinned path of the read.
 *
 * Parameter `$1`: the covered schemas, as the other statements of the read are given them
 * (`text[]`).
 */
export const DISPLAY_PATH = `SELECT set_config('search_path',
  'pg_catalog'
  || COALESCE((
    SELECT ', ' || string_agg(quote_ident(listed.name), ', ' ORDER BY listed.rank, listed.name COLLATE "C")
    FROM (
      SELECT name, min(rank) AS rank
      FROM (
        SELECT n.nspname::text AS name, 1 AS rank
        FROM pg_namespace n
        WHERE n.oid IN (SELECT extnamespace FROM pg_extension)
        UNION ALL
        SELECT covered.name, 2 AS rank FROM unnest($1::text[]) AS covered(name)
      ) AS named
      WHERE name <> 'pg_catalog'
      GROUP BY name
    ) AS listed
  ), '')
  || ', pg_temp', true)`;

/** One definition as {@link DISPLAY} answers. */
export interface DisplayRow {
  /** The `oid` of the definition's table, a number to pg. */
  table_oid: number;
  /**
   * What the definition is of: `default` or `generated` (a column's, by its name), `constraint`
   * or `index` (by its name), `key` (a partitioned table's) or `bound` (a partition's), the last
   * two with no name.
   */
  kind: string;
  /** The name of the column, constraint or index; empty for a key and a bound. */
  name: string;
  /** The definition as PostgreSQL prints it under the path {@link DISPLAY_PATH} set. */
  text: string | null;
}

/**
 * Every definition of every covered table that a comparison across two databases may show a
 * person (as of 2026-12-10), printed by the same functions as the printed fields of the other
 * queries but under the path {@link DISPLAY_PATH} sets, which the caller runs first and puts back
 * after: a column's default and generation expression (`pg_get_expr`), each constraint
 * (`pg_get_constraintdef`) and each index (`pg_get_indexdef`) that {@link CONSTRAINTS} and
 * {@link INDEXES} read (both are selected by one fragment each), a partitioned table's key
 * (`pg_get_partkeydef`) and a partition's bounds (`pg_get_expr` of `relpartbound`, the partition
 * counted only while its `DETACH PARTITION ... CONCURRENTLY` is not half done). One statement
 * whatever the number of tables. It runs under a path that lists schemas a team writes to, so
 * every table, function, operator and type in it is written with `pg_catalog`, and what runs is
 * PostgreSQL's own and nothing else (as of 2026-12-23).
 */
export const DISPLAY = `SELECT table_oid, kind, name, text FROM (
  SELECT a.attrelid AS table_oid,
    CASE WHEN a.attgenerated OPERATOR(pg_catalog.=) ''::pg_catalog."char"
      THEN 'default' ELSE 'generated' END AS kind,
    a.attname::pg_catalog.text AS name, pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS text
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid OPERATOR(pg_catalog.=) a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid OPERATOR(pg_catalog.=) c.relnamespace
  JOIN pg_catalog.pg_attrdef d ON d.adrelid OPERATOR(pg_catalog.=) a.attrelid
    AND d.adnum OPERATOR(pg_catalog.=) a.attnum
  WHERE ${COVERED} AND a.attnum OPERATOR(pg_catalog.>) 0::pg_catalog.int2 AND NOT a.attisdropped
  UNION ALL
  SELECT k.conrelid, 'constraint', k.conname::pg_catalog.text, pg_catalog.pg_get_constraintdef(k.oid)
  FROM pg_catalog.pg_constraint k
  JOIN pg_catalog.pg_class c ON c.oid OPERATOR(pg_catalog.=) k.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid OPERATOR(pg_catalog.=) c.relnamespace
  ${READ_CONSTRAINTS}
  UNION ALL
  SELECT i.indrelid, 'index', ic.relname::pg_catalog.text, pg_catalog.pg_get_indexdef(i.indexrelid)
  ${READ_INDEXES}
  UNION ALL
  SELECT c.oid, 'key', '', pg_catalog.pg_get_partkeydef(c.oid)
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid OPERATOR(pg_catalog.=) c.relnamespace
  WHERE ${COVERED} AND c.relkind OPERATOR(pg_catalog.=) 'p'::pg_catalog."char"
  UNION ALL
  SELECT c.oid, 'bound', '', pg_catalog.pg_get_expr(c.relpartbound, c.oid)
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid OPERATOR(pg_catalog.=) c.relnamespace
  JOIN pg_catalog.pg_inherits pi ON pi.inhrelid OPERATOR(pg_catalog.=) c.oid
    AND NOT pi.inhdetachpending
  WHERE ${COVERED} AND c.relispartition
) AS printed`;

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

/** The one row {@link BYTE_ORDER} answers with. */
export interface ByteOrderRow {
  /** The stored rule of the view `pg_roles` as text (`pg_rewrite.ev_action`). */
  tree: string;
}

/**
 * The stored rule of the system view `pg_catalog.pg_roles` (as of 2026-12-10), which holds the
 * text constant `'********'::text` (the view's `rolpassword`): a constant the server itself wrote
 * into its catalog, whose bytes tell how it writes a number in memory (`readByteOrder`). One row;
 * every name is schema-qualified, so the answer is the same under any `search_path`.
 */
export const BYTE_ORDER = `SELECT r.ev_action::pg_catalog.text AS tree
FROM pg_catalog.pg_rewrite r
WHERE r.ev_class = 'pg_catalog.pg_roles'::pg_catalog.regclass`;

/** One id of one catalog as {@link IDENTITIES} answers, with what the catalog says of it. */
export interface IdentityRow {
  /**
   * The catalog the row is from, in the words of `IdentityCatalog`: `type`, `function`,
   * `operator`, `operator-class`, `operator-family`, `collation`, `relation`, `schema`, `role`,
   * `enum-label`, `text-search-configuration` or `text-search-dictionary`.
   */
  catalog: string;
  /** The object's `oid`, a number to pg. */
  oid: number;
  /**
   * The name of the extension the object is a member of (`pg_depend`, `deptype` `e`, on the
   * object's own row); null for an object no extension made, and always null for a schema, a
   * role and an enum label.
   */
  extension: string | null;
  /** The name of the object's schema; null for a schema, a role and an enum label. */
  namespace: string | null;
  /**
   * The object's name (`typname`, `proname`, `oprname`, `opcname`, `opfname`, `collname`,
   * `relname`, `nspname`, `rolname`, `cfgname` or `dictname`); an enum label's text.
   */
  name: string;
  /** The name of the access method of an operator class or an operator family; null for any other. */
  access_method: string | null;
  /**
   * The ids of the types that tell the object apart, as pg types an array of `oid`: a function's
   * argument types in order, an operator's left and right (0 for a side it lacks), an enum
   * label's one, its enum type; null for any other.
   */
  argument_types: number[] | null;
  /**
   * `typtype`, one letter, for a type: `b`, `c`, `d`, `e`, `p`, `r` or `m`; null for any other
   * row. The columns of a type are null for any other.
   */
  type_kind: string | null;
  /** `typlen`, a number to pg. */
  type_length: number | null;
  /** `typbyval`. */
  type_by_value: boolean | null;
  /** `typalign`, one letter: `c`, `s`, `i` or `d`. */
  type_alignment: string | null;
  /**
   * `typelem` for a type that is the array type of that element (the element's own `typarray` is
   * this type); null for any other, `name` and `int2vector` too.
   */
  type_element: number | null;
  /** `typbasetype` of a domain; null for any other type. */
  type_base: number | null;
  /**
   * `typtypmod` of a domain, the modifier it gives its base type (-1 for none); null for any other
   * type. A type's identity holds it with `type_base`, so a domain over `varchar(5)` is not one
   * over `varchar(6)`.
   */
  type_base_modifier: number | null;
  /** `rngsubtype` of a range type; null for any other type. */
  type_subtype: number | null;
  /** `rngtypid` of a multirange type, the range it is made over; null for any other type. */
  type_range: number | null;
  /**
   * The attributes of a composite type as JSON, an array of `{ number, name, type, dropped,
   * length, alignment }` in `attnum` order, the dropped ones too (`alignment` is the letter of
   * `attalign`), an empty array for a composite that has none; null for any other type.
   */
  type_attributes: unknown;
}

/**
 * What the database names the ids it is given, in one statement (as of 2026-12-10). It takes
 * twelve parameters, each an array of `oid`, the ids of one catalog: `$1` types, `$2` functions,
 * `$3` operators, `$4` operator classes, `$5` operator families, `$6` collations, `$7` relations,
 * `$8` schemas, `$9` roles, `$10` enum labels, `$11` text search configurations and `$12` text
 * search dictionaries. One row for each id found, none for one the database lacks.
 *
 * What it answers for each catalog:
 *
 * | Catalog                                        | The row says                                            |
 * | ---------------------------------------------- | ------------------------------------------------------- |
 * | type                                           | schema, name, extension, and the facts of the type      |
 * | function                                       | schema, name, extension, the argument types             |
 * | operator                                       | schema, name, extension, the left and right types       |
 * | operator class, operator family                | schema, name, extension, the access method              |
 * | collation, relation, text search configuration and dictionary | schema, name, extension                    |
 * | schema, role                                   | the name                                                |
 * | enum label                                     | the label, and its enum type                            |
 *
 * A type's facts are its kind (`typtype`) and, for a domain, its base type and the modifier it
 * gives it: the kind and the base are part of the type's identity, as its name is, so two types of
 * one name are told apart by them across two databases (`identities.ts`).
 *
 * It follows the ids it is asked about to the types they are made of (`reached`): the argument
 * types of a function, the sides of an operator, the enum type of a label, and, from a type, its
 * array's element, a domain's base type, a range's subtype, a multirange's range and a composite's
 * attributes, so one statement names a function with its arguments and gives a constant's types
 * whole. Every label of every enum type reached comes too, as a constant of an enum holds the
 * `oid` of its label. An object's extension is the one it is a member of itself; a type's
 * array and multirange are named through their element and range, not through this. Every name is
 * schema-qualified, so the answer is the same under any `search_path`.
 */
export const IDENTITIES = `WITH RECURSIVE
asked_functions AS (
  SELECT p.oid, p.proargtypes FROM pg_catalog.pg_proc p WHERE p.oid = ANY($2::pg_catalog.oid[])
),
asked_operators AS (
  SELECT o.oid, o.oprleft, o.oprright FROM pg_catalog.pg_operator o
  WHERE o.oid = ANY($3::pg_catalog.oid[])
),
asked_labels AS (
  SELECT e.enumtypid FROM pg_catalog.pg_enum e WHERE e.oid = ANY($10::pg_catalog.oid[])
),
edges(src, dst) AS (
  SELECT t.oid, t.typelem FROM pg_catalog.pg_type t
  JOIN pg_catalog.pg_type el ON el.oid = t.typelem AND el.typarray = t.oid
  UNION ALL
  SELECT t.oid, t.typbasetype FROM pg_catalog.pg_type t WHERE t.typtype = 'd'
  UNION ALL
  SELECT r.rngtypid, r.rngsubtype FROM pg_catalog.pg_range r
  UNION ALL
  SELECT r.rngmultitypid, r.rngtypid FROM pg_catalog.pg_range r
  UNION ALL
  SELECT t.oid, a.atttypid FROM pg_catalog.pg_type t
  JOIN pg_catalog.pg_attribute a ON a.attrelid = t.typrelid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE t.typtype = 'c'
),
reached(oid) AS (
  SELECT s.oid FROM (
    SELECT u.oid FROM unnest($1::pg_catalog.oid[]) AS u(oid)
    UNION SELECT u.oid FROM asked_functions f
      CROSS JOIN LATERAL unnest(f.proargtypes::pg_catalog.oid[]) AS u(oid)
    UNION SELECT o.oprleft FROM asked_operators o
    UNION SELECT o.oprright FROM asked_operators o
    UNION SELECT l.enumtypid FROM asked_labels l
  ) s WHERE s.oid <> 0
  UNION
  SELECT e.dst FROM reached r JOIN edges e ON e.src = r.oid WHERE e.dst <> 0
)
SELECT 'type' AS catalog, t.oid, x.extname AS extension, n.nspname AS namespace,
  t.typname::pg_catalog.text AS name, NULL::pg_catalog.text AS access_method,
  NULL::pg_catalog.oid[] AS argument_types, t.typtype::pg_catalog.text AS type_kind,
  t.typlen::pg_catalog.int4 AS type_length, t.typbyval AS type_by_value,
  t.typalign::pg_catalog.text AS type_alignment,
  (SELECT el.oid FROM pg_catalog.pg_type el
    WHERE el.oid = t.typelem AND el.typarray = t.oid) AS type_element,
  CASE WHEN t.typtype = 'd' THEN t.typbasetype END AS type_base,
  CASE WHEN t.typtype = 'd' THEN t.typtypmod END AS type_base_modifier,
  (SELECT r.rngsubtype FROM pg_catalog.pg_range r WHERE r.rngtypid = t.oid) AS type_subtype,
  (SELECT r.rngtypid FROM pg_catalog.pg_range r WHERE r.rngmultitypid = t.oid) AS type_range,
  CASE WHEN t.typtype = 'c' THEN COALESCE((
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('number', a.attnum,
      'name', a.attname, 'type', a.atttypid::pg_catalog.int8, 'dropped', a.attisdropped, 'length', a.attlen,
      'alignment', a.attalign) ORDER BY a.attnum)
    FROM pg_catalog.pg_attribute a WHERE a.attrelid = t.typrelid AND a.attnum > 0
  ), '[]'::pg_catalog.jsonb) END AS type_attributes
FROM reached r
JOIN pg_catalog.pg_type t ON t.oid = r.oid
JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_type'::pg_catalog.regclass AND d.objid = t.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
UNION ALL
SELECT 'function', p.oid, x.extname, n.nspname, p.proname::pg_catalog.text, NULL,
  f.proargtypes::pg_catalog.oid[], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM asked_functions f
JOIN pg_catalog.pg_proc p ON p.oid = f.oid
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.objid = p.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
UNION ALL
SELECT 'operator', o.oid, x.extname, n.nspname, o.oprname::pg_catalog.text, NULL,
  ARRAY[a.oprleft, a.oprright], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM asked_operators a
JOIN pg_catalog.pg_operator o ON o.oid = a.oid
JOIN pg_catalog.pg_namespace n ON n.oid = o.oprnamespace
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_operator'::pg_catalog.regclass AND d.objid = o.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
UNION ALL
SELECT 'operator-class', c.oid, x.extname, n.nspname, c.opcname::pg_catalog.text, am.amname::pg_catalog.text,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_opclass c
JOIN pg_catalog.pg_namespace n ON n.oid = c.opcnamespace
JOIN pg_catalog.pg_am am ON am.oid = c.opcmethod
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_opclass'::pg_catalog.regclass AND d.objid = c.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
WHERE c.oid = ANY($4::pg_catalog.oid[])
UNION ALL
SELECT 'operator-family', f.oid, x.extname, n.nspname, f.opfname::pg_catalog.text, am.amname::pg_catalog.text,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_opfamily f
JOIN pg_catalog.pg_namespace n ON n.oid = f.opfnamespace
JOIN pg_catalog.pg_am am ON am.oid = f.opfmethod
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_opfamily'::pg_catalog.regclass AND d.objid = f.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
WHERE f.oid = ANY($5::pg_catalog.oid[])
UNION ALL
SELECT 'collation', k.oid, x.extname, n.nspname, k.collname::pg_catalog.text, NULL,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_collation k
JOIN pg_catalog.pg_namespace n ON n.oid = k.collnamespace
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_collation'::pg_catalog.regclass AND d.objid = k.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
WHERE k.oid = ANY($6::pg_catalog.oid[])
UNION ALL
SELECT 'relation', c.oid, x.extname, n.nspname, c.relname::pg_catalog.text, NULL,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.objid = c.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
WHERE c.oid = ANY($7::pg_catalog.oid[])
UNION ALL
SELECT 'schema', n.oid, NULL, NULL, n.nspname::pg_catalog.text, NULL,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_namespace n WHERE n.oid = ANY($8::pg_catalog.oid[])
UNION ALL
SELECT 'role', r.oid, NULL, NULL, r.rolname::pg_catalog.text, NULL,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_roles r WHERE r.oid = ANY($9::pg_catalog.oid[])
UNION ALL
SELECT 'enum-label', e.oid, NULL, NULL, e.enumlabel::pg_catalog.text, NULL,
  ARRAY[e.enumtypid], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_enum e
WHERE e.oid = ANY($10::pg_catalog.oid[]) OR e.enumtypid IN (SELECT oid FROM reached)
UNION ALL
SELECT 'text-search-configuration', c.oid, x.extname, n.nspname, c.cfgname::pg_catalog.text, NULL,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_ts_config c
JOIN pg_catalog.pg_namespace n ON n.oid = c.cfgnamespace
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_ts_config'::pg_catalog.regclass AND d.objid = c.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
WHERE c.oid = ANY($11::pg_catalog.oid[])
UNION ALL
SELECT 'text-search-dictionary', c.oid, x.extname, n.nspname, c.dictname::pg_catalog.text, NULL,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_ts_dict c
JOIN pg_catalog.pg_namespace n ON n.oid = c.dictnamespace
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_ts_dict'::pg_catalog.regclass AND d.objid = c.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
WHERE c.oid = ANY($12::pg_catalog.oid[])`;

/** One object as {@link PRINTED_REFERENCES} answers. */
export interface PrintedReferenceRow {
  /** The catalog the row is from: `function`, `operator`, `type` or `collation`. */
  catalog: string;
  /** The object's `oid`, a number to pg. */
  oid: number;
  /** The name of the schema it lives in (`pg_namespace.nspname`). */
  schema: string;
  /** Its own name (`proname`, `oprname`, `typname` or `collname`). */
  name: string;
  /** Its name with its schema and, for a function or an operator, its argument types. */
  signature: string;
  /**
   * The signature of every function or operator of the same schema and name, itself included, in
   * no set order; null for a type and a collation.
   */
  candidates: string[] | null;
}

// An object's schema (`pn`, the alias of its `pg_namespace` row) and its name, each by
// `quote_ident`, joined by a dot: a type's and a collation's signature, and the start of a
// function's. `name` is the SQL of the name's column
function qualifiedName(name: string): string {
  return `pg_catalog.quote_ident(pn.nspname) || '.' || pg_catalog.quote_ident(${name})`;
}

/**
 * Writes the SQL of a function's signature as `PrintedReference.signature` holds it: its schema
 * and name (`qualifiedName`), and its argument types (`proargtypes`, the ones a call is matched
 * against: a function's input arguments, and a procedure's `OUT` ones too) by `format_type`,
 * joined by a comma. The SQL reads the schema from a `pg_namespace` row aliased `pn` that the
 * query it is put in must join to the function's `pronamespace`; the target check of a count reuses
 * it, so a signature is computed on the target as the snapshot computes it (as of 2026-12-11).
 *
 * @param proc - The SQL alias of a `pg_proc` row.
 * @returns The SQL of the signature, a `text` expression.
 */
export function functionSignature(proc: string): string {
  return `${qualifiedName(`${proc}.proname`)} || '(' ||
    pg_catalog.array_to_string(ARRAY(SELECT pg_catalog.format_type(a.type, NULL)
      FROM pg_catalog.unnest(${proc}.proargtypes::pg_catalog.oid[]) WITH ORDINALITY AS a(type, at)
      ORDER BY a.at), ',') || ')'`;
}

/**
 * Writes the SQL of an operator's signature as `PrintedReference.signature` holds it: its schema by
 * `quote_ident`, its name as it is (an operator's is never quoted), and its left and right types
 * by `format_type`, `NONE` for the side it lacks. As {@link functionSignature}, it reads the schema
 * from a `pg_namespace` row aliased `pn` that the query joins to the operator's `oprnamespace`
 * (as of 2026-12-11).
 *
 * @param operator - The SQL alias of a `pg_operator` row.
 * @returns The SQL of the signature, a `text` expression.
 */
export function operatorSignature(operator: string): string {
  return `pg_catalog.quote_ident(pn.nspname) || '.' || ${operator}.oprname::pg_catalog.text || '(' ||
    CASE WHEN ${operator}.oprleft = 0 THEN 'NONE' ELSE pg_catalog.format_type(${operator}.oprleft, NULL) END || ',' ||
    CASE WHEN ${operator}.oprright = 0 THEN 'NONE' ELSE pg_catalog.format_type(${operator}.oprright, NULL) END || ')'`;
}

/**
 * What the objects an index's printed keys and condition, a check's printed expression and a
 * foreign key's equality operators refer to are named (as of 2026-12-12), in one statement: four
 * parameters, each an array of `oid`, `$1` functions, `$2` operators, `$3` types and `$4`
 * collations. One row for each id found, none for one the database lacks.
 *
 * | Catalog   | `signature`                                 | `candidates`                                       |
 * | --------- | ------------------------------------------- | -------------------------------------------------- |
 * | function  | `schema.name(argument types)`               | every function of its schema and name, all kinds   |
 * | operator  | `schema.name(left type,right type)`         | every operator of its schema and name              |
 * | type      | `schema.name`, an array's `schema.name[]`   | null                                               |
 * | collation | `schema.name`                               | null                                               |
 *
 * The schema is the one the object lives in, also for an object an extension owns. An argument's
 * type is printed by `format_type`, which writes one outside `pg_catalog` with its schema under the
 * path the snapshot pins: the caller runs it under that path (`PINNED_SEARCH_PATH`), never the
 * display path, so the signatures read as the printed keys do. An array type has a name of its own
 * (`_mood`) that no print shows, so its signature is the way a print writes it: `public.mood[]`.
 */
export const PRINTED_REFERENCES = `SELECT 'function' AS catalog, p.oid, pn.nspname::pg_catalog.text AS schema,
  p.proname::pg_catalog.text AS name, ${functionSignature('p')} AS signature,
  ARRAY(SELECT ${functionSignature('c')} FROM pg_catalog.pg_proc c
    WHERE c.pronamespace = p.pronamespace AND c.proname = p.proname) AS candidates
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace pn ON pn.oid = p.pronamespace
WHERE p.oid = ANY($1::pg_catalog.oid[])
UNION ALL
SELECT 'operator', o.oid, pn.nspname::pg_catalog.text, o.oprname::pg_catalog.text,
  ${operatorSignature('o')},
  ARRAY(SELECT ${operatorSignature('c')} FROM pg_catalog.pg_operator c
    WHERE c.oprnamespace = o.oprnamespace AND c.oprname = o.oprname)
FROM pg_catalog.pg_operator o
JOIN pg_catalog.pg_namespace pn ON pn.oid = o.oprnamespace
WHERE o.oid = ANY($2::pg_catalog.oid[])
UNION ALL
SELECT 'type', t.oid, tn.nspname::pg_catalog.text, t.typname::pg_catalog.text,
  ${qualifiedName('w.typname')} || CASE WHEN w.oid = t.oid THEN '' ELSE '[]' END, NULL
FROM pg_catalog.pg_type t
JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
LEFT JOIN pg_catalog.pg_type e ON e.oid = t.typelem AND e.typarray = t.oid
JOIN pg_catalog.pg_type w ON w.oid = COALESCE(e.oid, t.oid)
JOIN pg_catalog.pg_namespace pn ON pn.oid = w.typnamespace
WHERE t.oid = ANY($3::pg_catalog.oid[])
UNION ALL
SELECT 'collation', k.oid, pn.nspname::pg_catalog.text, k.collname::pg_catalog.text,
  ${qualifiedName('k.collname')}, NULL
FROM pg_catalog.pg_collation k
JOIN pg_catalog.pg_namespace pn ON pn.oid = k.collnamespace
WHERE k.oid = ANY($4::pg_catalog.oid[])`;
