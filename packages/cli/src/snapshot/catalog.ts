// The queries a snapshot is read with, set-based over PostgreSQL's catalogs, the statement that
// sets the path its portable forms are read under, and the rows they answer with as pg types them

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
 * records for it (`deptype` `e`), or else the nearest ancestor's through `pg_inherits`: a
 * partition added to an extension's table after the extension was installed has no dependency of
 * its own (as of 2026-11-12). A partition (`relispartition`) carries its one parent, the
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

// A column's type as `format_type` prints it
const PRINTED_TYPE = 'format_type(a.atttypid, a.atttypmod)';

// The schema `format_type` puts before a type outside `pg_catalog`, with its dot: an array's and a
// multirange's schema is their element's and their range's, as PostgreSQL makes them there
const TYPE_PREFIX = "quote_ident(tn.nspname) || '.'";

// The name of the extension that made the type whose oid an SQL expression gives (a scalar
// subquery, null for a type no extension made), found from PostgreSQL's dependency records: the
// type's own (`deptype` `e`), else the type it is made over (`i`), else the type that one is made
// over. Each step is fixed and keyed on the oid of the type before it, so `pg_depend` is read by
// its index and no step can loop; two steps cover an array of a multirange, the longest chain
// PostgreSQL makes (as of 2026-12-09). The lookup of a column's type in `PORTABLE_COLUMNS` and, by
// `extensionOf`, of a type a default or an expression uses
function extensionOfType(typeOid: string): string {
  return `COALESCE(
  (SELECT e.extname FROM pg_depend xd
    JOIN pg_extension e ON e.oid = xd.refobjid
    WHERE xd.classid = 'pg_type'::regclass AND xd.objid = ${typeOid}
      AND xd.refclassid = 'pg_extension'::regclass AND xd.deptype = 'e'
    LIMIT 1),
  (SELECT e.extname FROM pg_depend xi
    JOIN pg_depend xd ON xd.classid = 'pg_type'::regclass AND xd.objid = xi.refobjid
      AND xd.refclassid = 'pg_extension'::regclass AND xd.deptype = 'e'
    JOIN pg_extension e ON e.oid = xd.refobjid
    WHERE xi.classid = 'pg_type'::regclass AND xi.objid = ${typeOid}
      AND xi.refclassid = 'pg_type'::regclass AND xi.deptype = 'i'
    LIMIT 1),
  (SELECT e.extname FROM pg_depend xi
    JOIN pg_depend xj ON xj.classid = 'pg_type'::regclass AND xj.objid = xi.refobjid
      AND xj.refclassid = 'pg_type'::regclass AND xj.deptype = 'i'
    JOIN pg_depend xd ON xd.classid = 'pg_type'::regclass AND xd.objid = xj.refobjid
      AND xd.refclassid = 'pg_extension'::regclass AND xd.deptype = 'e'
    JOIN pg_extension e ON e.oid = xd.refobjid
    WHERE xi.classid = 'pg_type'::regclass AND xi.objid = ${typeOid}
      AND xi.refclassid = 'pg_type'::regclass AND xi.deptype = 'i'
    LIMIT 1))`;
}

// A column's printed type without its schema, for a type an extension made (`x.extname` set by the
// lookup above, `tn` the type's namespace): the type as printed whether or not its schema is on
// the `search_path` the query runs under; null for any other. Read by `PORTABLE_COLUMNS` alone
const TYPE_WITHOUT_SCHEMA = `CASE WHEN x.extname IS NOT NULL THEN
    CASE WHEN starts_with(${PRINTED_TYPE}, ${TYPE_PREFIX})
      THEN substr(${PRINTED_TYPE}, length(${TYPE_PREFIX}) + 1)
      ELSE ${PRINTED_TYPE} END
  END`;

/**
 * Every live column of every covered table, by table and column number. A column's default and
 * its generation expression both sit in `pg_attrdef`, told apart by `attgenerated`, each printed
 * and as the stored tree's text (the snapshot parses it, as of 2026-12-10), for a stored and a
 * virtual generated column alike (`attgenerated` `s`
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

// The name of the extension an object of a class is a member of (`pg_depend`, `deptype` `e`), for
// the oid an SQL expression gives; a type follows the lookup of `extensionOfType`. A scalar
// subquery keyed on the object's class and oid, so `pg_depend` is read by its index; null for an
// object no extension made
function extensionOf(classRegclass: string, objectOid: string): string {
  if (classRegclass === 'pg_type') return extensionOfType(objectOid);
  return `(SELECT e.extname FROM pg_depend xd
    JOIN pg_extension e ON e.oid = xd.refobjid
    WHERE xd.classid = '${classRegclass}'::regclass AND xd.objid = ${objectOid}
      AND xd.refclassid = 'pg_extension'::regclass AND xd.deptype = 'e'
    LIMIT 1)`;
}

// What `uses` names for each class a default, a generation expression, a constraint or an index
// may depend on, as one row each of `kind`, `ext` (the extension the object is a member of, or
// null), `schema` and `bare` (the name without its schema), under the portable path. Every branch
// is held by the class of the dependency row (`dp.refclassid`) and keyed on the object's oid, so
// `pg_depend` and the catalog of the class are read by their indexes, and the branches of the
// other classes read nothing. A whole relation (`refobjsubid` 0: a sequence, the table or view a
// `regclass` literal names) is named by its schema alone, `relation public`: the relation's name is
// left out, so the entry stays the same when a sequence keeps its old name after its table is
// renamed, while a relation moved to another schema changes it; a relation an extension owns is
// named by the extension and the relation's name. An index is named through its table
// (`pg_index.indrelid`, as of 2026-12-10), for the extension lookup and for the name: an index of a
// table an extension owns is no member of the extension itself, so by its own oid a foreign key to
// such a table would read `relation extensions` in one database and `relation public` in another;
// named through its table it reads `extension postgis relation spatial_ref_sys` in both, while any
// other index keeps its schema, which is its table's. `pg_identify_object` names a class bfloo has
// no branch for, schema in its identity, except for an object an extension is a member of (found by
// its dependency record of any class, `deptype` `e`), which is named by the extension, the kind and
// the name, schema left out
const PORTABLE_USED = `SELECT 'function' AS kind, ${extensionOf('pg_proc', 'p.oid')} AS ext,
    pn.nspname AS schema,
    quote_ident(p.proname) || '(' || oidvectortypes(p.proargtypes) || ')' AS bare
  FROM pg_proc p JOIN pg_namespace pn ON pn.oid = p.pronamespace
  WHERE dp.refclassid = 'pg_proc'::regclass AND p.oid = dp.refobjid
  UNION ALL
  SELECT 'operator', ${extensionOf('pg_operator', 'o.oid')}, pn.nspname,
    o.oprname || '('
      || CASE WHEN o.oprleft = 0 THEN 'NONE' ELSE format_type(o.oprleft, NULL) END || ', '
      || CASE WHEN o.oprright = 0 THEN 'NONE' ELSE format_type(o.oprright, NULL) END || ')'
  FROM pg_operator o JOIN pg_namespace pn ON pn.oid = o.oprnamespace
  WHERE dp.refclassid = 'pg_operator'::regclass AND o.oid = dp.refobjid
  UNION ALL
  SELECT 'type', ${extensionOf('pg_type', 'y.oid')}, pn.nspname, quote_ident(y.typname)
  FROM pg_type y JOIN pg_namespace pn ON pn.oid = y.typnamespace
  WHERE dp.refclassid = 'pg_type'::regclass AND y.oid = dp.refobjid
  UNION ALL
  SELECT 'operator class', ${extensionOf('pg_opclass', 'oc.oid')}, pn.nspname,
    quote_ident(oc.opcname) || ' USING ' || am.amname
  FROM pg_opclass oc JOIN pg_namespace pn ON pn.oid = oc.opcnamespace
  JOIN pg_am am ON am.oid = oc.opcmethod
  WHERE dp.refclassid = 'pg_opclass'::regclass AND oc.oid = dp.refobjid
  UNION ALL
  SELECT 'operator family', ${extensionOf('pg_opfamily', 'fam.oid')}, pn.nspname,
    quote_ident(fam.opfname) || ' USING ' || am.amname
  FROM pg_opfamily fam JOIN pg_namespace pn ON pn.oid = fam.opfnamespace
  JOIN pg_am am ON am.oid = fam.opfmethod
  WHERE dp.refclassid = 'pg_opfamily'::regclass AND fam.oid = dp.refobjid
  UNION ALL
  SELECT 'collation', ${extensionOf('pg_collation', 'k.oid')}, pn.nspname, quote_ident(k.collname)
  FROM pg_collation k JOIN pg_namespace pn ON pn.oid = k.collnamespace
  WHERE dp.refclassid = 'pg_collation'::regclass AND k.oid = dp.refobjid
  UNION ALL
  SELECT 'relation', rx.extname, NULL,
    CASE WHEN rx.extname IS NOT NULL THEN quote_ident(t.relname) ELSE quote_ident(pn.nspname) END
  FROM pg_class r
  LEFT JOIN pg_index ix ON ix.indexrelid = r.oid
  JOIN pg_class t ON t.oid = COALESCE(ix.indrelid, r.oid)
  JOIN pg_namespace pn ON pn.oid = t.relnamespace
  LEFT JOIN LATERAL (SELECT ${extensionOf('pg_class', 't.oid')} AS extname) rx ON true
  WHERE dp.refclassid = 'pg_class'::regclass AND dp.refobjsubid = 0 AND r.oid = dp.refobjid
  UNION ALL
  SELECT io.type, fx.extname, NULL,
    CASE WHEN fx.extname IS NOT NULL THEN io.name ELSE io.identity END
  FROM pg_identify_object(dp.refclassid, dp.refobjid, dp.refobjsubid) io
  LEFT JOIN LATERAL (SELECT e.extname FROM pg_depend xd
    JOIN pg_extension e ON e.oid = xd.refobjid
    WHERE xd.classid = dp.refclassid AND xd.objid = dp.refobjid
      AND xd.refclassid = 'pg_extension'::regclass AND xd.deptype = 'e'
    LIMIT 1) fx ON io.name IS NOT NULL
  WHERE dp.refclassid NOT IN ('pg_proc'::regclass, 'pg_operator'::regclass, 'pg_type'::regclass,
    'pg_opclass'::regclass, 'pg_opfamily'::regclass, 'pg_collation'::regclass,
    'pg_class'::regclass)`;

// The `uses` of one object, a `SELECT` of one column `uses`: the text array that names each
// object the dependency rows depend on (`PORTABLE_USED`), by the extension that made it, else by
// its schema. `dependencies` is a query of `refclassid`, `refobjid` and `refobjsubid` that the
// caller keys on the oid of the object it names, so `pg_depend` is read by its index, and it may
// use the columns of the caller's own tables. Every dependency is filtered and named here alone,
// so a column's `uses`, a constraint's and an index's are written alike: the namespaces are left
// out, and so are the table's own columns (a `pg_class` row with a column number), which the
// comparison reads as the columns themselves
function usesOf(dependencies: string): string {
  return `SELECT array_agg(
    CASE WHEN w.ext IS NOT NULL
      THEN 'extension ' || quote_ident(w.ext) || ' ' || w.kind || ' ' || w.bare
      WHEN w.schema IS NOT NULL THEN w.kind || ' ' || quote_ident(w.schema) || '.' || w.bare
      ELSE w.kind || ' ' || w.bare END) AS uses
  FROM (${dependencies}) AS dp(refclassid, refobjid, refobjsubid)
  CROSS JOIN LATERAL (${PORTABLE_USED}) AS w(kind, ext, schema, bare)
  WHERE dp.refclassid <> 'pg_namespace'::regclass
    AND NOT (dp.refclassid = 'pg_class'::regclass AND dp.refobjsubid > 0)`;
}

/**
 * The statement that sets the portable path for the transaction: `pg_catalog`, then each schema
 * given in the order given, then each schema that holds an extension and is neither `pg_catalog`
 * nor given, in byte order of name, then `pg_temp` last (as of 2026-12-09). It takes one
 * parameter, `$1`, the schemas given, an array of text (the schemas read, so bfloo's own namespace
 * is on the path only where the caller gave it). Each database builds its own path from its own
 * catalog, so the extension's schema is on it whichever schema that is; and a name is quoted as
 * PostgreSQL reads it (`quote_ident`). {@link PORTABLE_COLUMNS}, {@link PORTABLE_CONSTRAINTS} and
 * {@link PORTABLE_INDEXES} are read under it, so an object of an extension and an object of a
 * schema compared print without their schema, which is what makes two databases that keep an
 * extension in different schemas print alike. It is written with `pg_catalog` names alone, as it
 * runs under the pinned path of the read.
 */
export const PORTABLE_PATH = `SELECT set_config('search_path',
  'pg_catalog'
  || COALESCE((
    SELECT ', ' || string_agg(quote_ident(g.name), ', ' ORDER BY g.position)
    FROM unnest($1::text[]) WITH ORDINALITY AS g(name, position)
  ), '')
  || COALESCE((
    SELECT ', ' || string_agg(quote_ident(n.nspname), ', ' ORDER BY n.nspname COLLATE "C")
    FROM pg_namespace n
    WHERE n.oid IN (SELECT extnamespace FROM pg_extension)
      AND n.nspname <> 'pg_catalog' AND n.nspname <> ALL($1::text[])
  ), '')
  || ', pg_temp', true)`;

/** One column as {@link PORTABLE_COLUMNS} answers. */
export interface PortableColumnRow {
  /** The `oid` of the column's table, a number to pg. */
  table_oid: number;
  /** The column's name. */
  name: string;
  /**
   * The name of the extension that made the column's type, or the type an array or a multirange
   * is made over; null for a type no extension made.
   */
  type_extension: string | null;
  /**
   * The printed type without its schema (`citext[]` for `extensions.citext[]`), for a type an
   * extension made; null for any other.
   */
  type_without_schema: string | null;
  /** The default printed under the portable path; null for none and for a generated column. */
  default: string | null;
  /** The generation expression printed under the portable path; null for any other column. */
  generated: string | null;
  /** The objects the default or the generation expression depends on, named; empty for none. */
  uses: string[];
}

/**
 * Every live column of every covered table, in the order of {@link COLUMNS}, with its forms for a
 * comparison across two databases (as of 2026-12-09): the extension that made its type, found from
 * the type's dependency records (`deptype` `e`, or `i` for the type an array or a multirange is
 * made over: PostgreSQL 15 and 16 record those as no member of the extension, 17 and 18 do, and
 * an array of a multirange takes two steps), and the type without its schema, the default and the
 * generation expression printed, and what they depend on. A domain over an extension's type is a
 * type of its own, made by a person, and carries no extension. The caller sets the portable path
 * first ({@link PORTABLE_PATH}), so the printed forms leave out the schema of an extension and of
 * the schemas compared, as the extension may sit in another schema in each database.
 *
 * The text alone would pass a person's own function or type moved to another schema, which is
 * drift: `uses` tells them apart. It lists the objects the column's `pg_attrdef` row depends on
 * (`pg_depend`, read by `classid` and `objid`), except the table's own columns (`pg_class` rows
 * with a column number) and namespaces. An object of an extension is named by the extension, the
 * kind and the name, `extension "uuid-ossp" function uuid_generate_v4()`; any other by its kind
 * and its schema, `function public.norm(text)`. A function is named by its argument types alone,
 * so a renamed parameter is no change. A whole relation, a sequence a `nextval` default names or
 * the table a `regclass` literal names, is named by its schema alone, `relation public`: its name
 * is left out, so the entry stays the same when a sequence keeps its old name after its table is
 * renamed, while a relation moved to another schema changes it; one an extension owns is named by
 * the extension and its name. An object PostgreSQL pins when it makes the cluster has no
 * dependency record and is never listed; a listed object of `pg_catalog` (a text search
 * configuration such as `english`) names the same in both databases. The names are printed under
 * the portable path, and each lookup is keyed on an oid, so no scan of `pg_depend` is made.
 */
export const PORTABLE_COLUMNS = `SELECT a.attrelid AS table_oid, a.attname AS name,
  x.extname AS type_extension, ${TYPE_WITHOUT_SCHEMA} AS type_without_schema,
  CASE WHEN a.attgenerated = '' THEN pg_get_expr(d.adbin, d.adrelid) END AS default,
  CASE WHEN a.attgenerated IN ('s', 'v') THEN pg_get_expr(d.adbin, d.adrelid) END AS generated,
  COALESCE(u.uses, ARRAY[]::text[]) AS uses
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_type t ON t.oid = a.atttypid
JOIN pg_namespace tn ON tn.oid = t.typnamespace
LEFT JOIN LATERAL (SELECT ${extensionOfType('t.oid')} AS extname) x ON true
LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
LEFT JOIN LATERAL (${usesOf(`SELECT dd.refclassid, dd.refobjid, dd.refobjsubid FROM pg_depend dd
    WHERE dd.classid = 'pg_attrdef'::regclass AND dd.objid = d.oid`)}) u ON true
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

// The constraints a snapshot reads, as the `WHERE` of a query over `pg_constraint k` and its table
// `c` in `n`: those of the covered tables of the five kinds kept, and no clone of a parent's
// (`conparentid`). `CONSTRAINTS` and `PORTABLE_CONSTRAINTS` both take it whole, so they cannot
// select different constraints
const READ_CONSTRAINTS = `WHERE ${COVERED}
  AND k.contype IN ('p', 'u', 'f', 'c', 'x')
  AND k.conparentid = 0`;

/**
 * Every constraint of every covered table (primary key, unique, foreign key, check and exclusion;
 * NOT NULL is not kept in `pg_constraint` by PostgreSQL 15 to 17; 18 keeps it there, and the query
 * leaves it out, as a property of its column ({@link COLUMNS} reads its validity), as of
 * 2026-11-25), by table and then name in byte order, each printed by `pg_get_constraintdef` and
 * also by what is stored: its columns, the foreign key's table, columns and actions, a check's
 * expression as the stored tree's text and whether it is NO INHERIT, and the four lists of
 * operators the constraint keeps (`conpfeqop`, `conppeqop`, `conffeqop`, `conexclop`, as of
 * 2026-12-10).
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
  CASE WHEN k.contype = 'c' THEN k.conbin::text END AS check_tree,
  k.conpfeqop AS primary_foreign_equality, k.conppeqop AS primary_equality,
  k.conffeqop AS foreign_equality, k.conexclop AS exclusion,
  (k.contype = 'c' AND k.connoinherit) AS no_inherit,
  CASE WHEN k.contype IN ('p', 'u', 'x') THEN k.conindid END AS backing_index_oid
FROM pg_constraint k
JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_class fc ON fc.oid = k.confrelid
LEFT JOIN pg_namespace fn ON fn.oid = fc.relnamespace
${READ_CONSTRAINTS}
ORDER BY k.conrelid, k.conname COLLATE "C"`;

/** One constraint as {@link PORTABLE_CONSTRAINTS} answers. */
export interface PortableConstraintRow {
  /** The `oid` of the constraint's table, a number to pg. */
  table_oid: number;
  /** The constraint's name. */
  name: string;
  /** `pg_get_constraintdef` printed under the portable path. */
  definition: string;
  /** The objects the constraint depends on, named; empty for none. */
  uses: string[];
}

/**
 * Every constraint {@link CONSTRAINTS} reads, the same rows in the same order (both are selected
 * by one fragment), with its forms for a comparison across two databases (as of 2026-12-10): its
 * definition printed under the portable path, which the caller sets first ({@link PORTABLE_PATH}),
 * so an extension's objects and the objects of the schemas compared come without their schema, and
 * what it depends on. As for {@link PORTABLE_COLUMNS}, the text alone would pass a person's own
 * function, type, operator class or collation moved to another schema; `uses` tells them apart,
 * named by the same rules. The dependencies are read from three places, each keyed on an oid, and
 * the constraint's own table (its `pg_class` row as a whole, which a check on no column depends
 * on) is left out of all three, as the table's own columns are:
 *
 * 1. The constraint's own records (`pg_depend`, `classid` `pg_constraint`): a check's functions,
 * operators and types, and a foreign key's equality operator and the index of the key it
 * references, which as a whole relation is named by its schema alone, `relation public`, or, for
 * an index of a table an extension owns, by the extension and the table.
 * 2. For a primary key, a unique and an exclusion constraint, the records of the index that backs
 * it (`conindid`, `classid` `pg_class`): the operator classes and the collation of a person's,
 * which PostgreSQL records on the index alone. Its record back to the constraint is left out,
 * as it is no use of an object, and so are its records of kinds `P` and `S`, which link the
 * index of a partition to its parent's index: a partition link is no use of an object either. A
 * foreign key's `conindid` is the referenced table's index, which the key does not own, so none
 * of its records is read.
 * 3. Each operator of `conexclop`, which PostgreSQL records nowhere else: the `pg_depend` rows of
 * an exclusion hold its operator classes, not its operators. An exclusion constraint has them,
 * and so, from PostgreSQL 18, has a primary key or a unique constraint `WITHOUT OVERLAPS`; the
 * column is null for any other constraint, which `unnest` turns into no row.
 */
export const PORTABLE_CONSTRAINTS = `SELECT k.conrelid AS table_oid, k.conname AS name,
  pg_get_constraintdef(k.oid) AS definition, COALESCE(u.uses, ARRAY[]::text[]) AS uses
FROM pg_constraint k
JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN LATERAL (${usesOf(`SELECT dr.refclassid, dr.refobjid, dr.refobjsubid FROM (
    SELECT dc.refclassid, dc.refobjid, dc.refobjsubid FROM pg_depend dc
      WHERE dc.classid = 'pg_constraint'::regclass AND dc.objid = k.oid
    UNION ALL
    SELECT di.refclassid, di.refobjid, di.refobjsubid FROM pg_depend di
      WHERE k.contype IN ('p', 'u', 'x')
        AND di.classid = 'pg_class'::regclass AND di.objid = k.conindid
        AND di.deptype NOT IN ('P', 'S')
        AND NOT (di.refclassid = 'pg_constraint'::regclass AND di.refobjid = k.oid)
    UNION ALL
    SELECT 'pg_operator'::regclass::oid, xo.op, 0 FROM unnest(k.conexclop) AS xo(op)
  ) AS dr(refclassid, refobjid, refobjsubid)
  WHERE NOT (dr.refclassid = 'pg_class'::regclass AND dr.refobjid = k.conrelid)`)}) u ON true
${READ_CONSTRAINTS}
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

// The indexes a snapshot reads, as the `FROM` and `WHERE` of a query over `pg_index i`, its class
// `ic`, its access method `am` and its table `c` in `n`: those of the covered tables that no
// primary key, unique or exclusion constraint backs (`pg_constraint.conindid`; a foreign key's is
// the referenced table's unique index, which stays) and that are no partition's copy of its
// parent's (`relispartition`). `INDEXES` and `PORTABLE_INDEXES` both take it whole, so they cannot
// select different indexes
const READ_INDEXES = `FROM pg_index i
JOIN pg_class ic ON ic.oid = i.indexrelid
JOIN pg_am am ON am.oid = ic.relam
JOIN pg_class c ON c.oid = i.indrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE ${COVERED}
  AND NOT ic.relispartition
  AND NOT EXISTS (
    SELECT 1 FROM pg_constraint k
    WHERE k.conindid = i.indexrelid AND k.contype IN ('p', 'u', 'x')
  )`;

/**
 * Every index of every covered table that no constraint backs, by table and then name in byte
 * order, each printed by `pg_get_indexdef` and also by what is stored: its method, uniqueness,
 * key columns (0 for an expression), `INCLUDE` columns, expressions and `WHERE` condition (as the
 * stored trees' text), the operator class, collation and options of each key column (`indclass`,
 * `indcollation`, `indoption`, as of 2026-12-10), `NULLS NOT DISTINCT`, validity and storage
 * options (`WITH (...)`). An index that backs a primary key, a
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
  i.indexprs::text AS expressions_tree, i.indpred::text AS predicate_tree,
  string_to_array(i.indclass::text, ' ')::oid[] AS operator_classes,
  string_to_array(i.indcollation::text, ' ')::oid[] AS key_collations,
  string_to_array(i.indoption::text, ' ')::int2[] AS key_options,
  i.indnullsnotdistinct AS nulls_not_distinct, i.indisvalid AS valid,
  (SELECT array_agg(o ORDER BY o COLLATE "C") FROM unnest(ic.reloptions) AS o) AS options
${READ_INDEXES}
ORDER BY i.indrelid, ic.relname COLLATE "C"`;

/** One index as {@link PORTABLE_INDEXES} answers. */
export interface PortableIndexRow {
  /** The `oid` of the index's table, a number to pg. */
  table_oid: number;
  /** The index's name. */
  name: string;
  /** `pg_get_indexdef` printed under the portable path. */
  definition: string;
  /** The objects the index depends on, named; empty for none. */
  uses: string[];
}

/**
 * Every index {@link INDEXES} reads, the same rows in the same order (both are selected by one
 * fragment), with its forms for a comparison across two databases (as of 2026-12-10): its
 * definition printed under the portable path, which the caller sets first ({@link PORTABLE_PATH}),
 * so an extension's objects and the objects of the schemas compared come without their schema, and
 * what it depends on. As for {@link PORTABLE_COLUMNS}, the text alone would pass a person's own
 * function, operator class or collation moved to another schema; `uses` tells them apart, named
 * by the same rules. They are the index's own dependency records (`pg_depend`, `classid`
 * `pg_class`, keyed on the index's oid): the operator classes of its keys, an extension's default
 * one too (`citext_ops`); a collation that is not the column's default; the functions, operators
 * and types of its expressions and of its `WHERE` condition. The index's columns (a record with a
 * column number) are left out, as the table's own columns are, and so is its table as a whole,
 * which an index over an expression depends on and which says nothing of what the index uses.
 */
export const PORTABLE_INDEXES = `SELECT i.indrelid AS table_oid, ic.relname AS name,
  pg_get_indexdef(i.indexrelid) AS definition,
  COALESCE((${usesOf(`SELECT dd.refclassid, dd.refobjid, dd.refobjsubid FROM pg_depend dd
    WHERE dd.classid = 'pg_class'::regclass AND dd.objid = i.indexrelid
      AND NOT (dd.refclassid = 'pg_class'::regclass AND dd.refobjid = i.indrelid)`)}),
    ARRAY[]::text[]) AS uses
${READ_INDEXES}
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
  /** `rngsubtype` of a range type; null for any other type. */
  type_subtype: number | null;
  /** `rngtypid` of a multirange type, the range it is made over; null for any other type. */
  type_range: number | null;
  /**
   * The attributes of a composite type as JSON, an array of `{ number, name, type, dropped,
   * length, alignment }` in `attnum` order, the dropped ones too (`alignment` is the letter of
   * `attalign`); null for any other type.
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
  (SELECT r.rngsubtype FROM pg_catalog.pg_range r WHERE r.rngtypid = t.oid) AS type_subtype,
  (SELECT r.rngtypid FROM pg_catalog.pg_range r WHERE r.rngmultitypid = t.oid) AS type_range,
  CASE WHEN t.typtype = 'c' THEN (
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('number', a.attnum,
      'name', a.attname, 'type', a.atttypid::pg_catalog.int8, 'dropped', a.attisdropped, 'length', a.attlen,
      'alignment', a.attalign) ORDER BY a.attnum)
    FROM pg_catalog.pg_attribute a WHERE a.attrelid = t.typrelid AND a.attnum > 0
  ) END AS type_attributes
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
  f.proargtypes::pg_catalog.oid[], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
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
  ARRAY[a.oprleft, a.oprright], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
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
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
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
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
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
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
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
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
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
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_namespace n WHERE n.oid = ANY($8::pg_catalog.oid[])
UNION ALL
SELECT 'role', r.oid, NULL, NULL, r.rolname::pg_catalog.text, NULL,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_roles r WHERE r.oid = ANY($9::pg_catalog.oid[])
UNION ALL
SELECT 'enum-label', e.oid, NULL, NULL, e.enumlabel::pg_catalog.text, NULL,
  ARRAY[e.enumtypid], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_enum e
WHERE e.oid = ANY($10::pg_catalog.oid[]) OR e.enumtypid IN (SELECT oid FROM reached)
UNION ALL
SELECT 'text-search-configuration', c.oid, x.extname, n.nspname, c.cfgname::pg_catalog.text, NULL,
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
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
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM pg_catalog.pg_ts_dict c
JOIN pg_catalog.pg_namespace n ON n.oid = c.dictnamespace
LEFT JOIN LATERAL (SELECT e.extname FROM pg_catalog.pg_depend d
  JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
  WHERE d.classid = 'pg_catalog.pg_ts_dict'::pg_catalog.regclass AND d.objid = c.oid
    AND d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.deptype = 'e'
  LIMIT 1) x ON true
WHERE c.oid = ANY($12::pg_catalog.oid[])`;
