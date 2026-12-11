// The words PostgreSQL's `quote_ident` puts in double quotes although they are lower-case letters,
// digits and underscores: every keyword that is not unreserved, read from `pg_get_keywords()` on
// PostgreSQL 15, 16, 17 and 18 (as of 2026-11-30), the union of the four. A word one major reserves
// and another does not is quoted for all, which does no harm: a quoted lower-case name is the same
// name. `sql-keywords.integration.spec.ts` holds the list against each major's own

// Every keyword of PostgreSQL 15 to 18 that is reserved, or may be a column's or a function's name
// only in some places (the categories `R`, `C` and `T` of `pg_get_keywords()`), as words
const KEYWORDS = `all analyse analyze and any array as asc asymmetric authorization between bigint
  binary bit boolean both case cast char character check coalesce collate collation column
  concurrently constraint create cross current_catalog current_date current_role current_schema
  current_time current_timestamp current_user dec decimal default deferrable desc distinct do else
  end except exists extract false fetch float for foreign freeze from full grant greatest group
  grouping having ilike in initially inner inout int integer intersect interval into is isnull join
  json json_array json_arrayagg json_exists json_object json_objectagg json_query json_scalar
  json_serialize json_table json_value lateral leading least left like limit localtime
  localtimestamp merge_action national natural nchar none normalize not notnull null nullif numeric
  offset on only or order out outer overlaps overlay placing position precision primary real
  references returning right row select session_user setof similar smallint some substring
  symmetric system_user table tablesample then time timestamp to trailing treat trim true union
  unique user using values varchar variadic verbose when where window with xmlattributes xmlconcat
  xmlelement xmlexists xmlforest xmlnamespaces xmlparse xmlpi xmlroot xmlserialize xmltable`;

/** The keywords `quote_ident` quotes (see this file's overview), each as lower-case text. */
export const QUOTED_KEYWORDS: ReadonlySet<string> = new Set(KEYWORDS.split(/\s+/));
