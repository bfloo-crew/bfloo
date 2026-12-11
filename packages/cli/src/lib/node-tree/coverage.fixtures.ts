// Test only: the SQL that makes every node a stored expression can hold, for each PostgreSQL major,
// and the query that reads every stored tree back (coverage.integration.spec.ts)

import type { PostgresMajor } from '@bfloo/test-harness';

// The tables of every major: a default, a generated column, a check, an expression index and a
// partial one, and each kind of partition and partition key, written so that between them the
// stored trees hold each node of PostgreSQL 15's table
const BASE = `
  create type coord as (x int, y int);
  create domain positive as int check (value > 0);
  create table parent_t (id int);
  create table child_t (extra int) inherits (parent_t);

  -- Defaults: a constant, a function, a named argument, a function with no parentheses, an XML
  -- expression, a row, an array and a cast to a domain
  create table defaults (
    d_const text default 'x',
    d_function text default lower('A'),
    d_named interval default make_interval(secs => 1.5),
    d_date date default current_date,
    d_xml xml default xmlelement(name e),
    d_row coord default row(1, 2),
    d_array int[] default array[1, 2],
    d_domain positive default 5,
    d_case text default case 1 when 1 then 'a' else 'b' end
  );

  -- Checks: one for each other node
  create table checks (
    a int,
    b int,
    name varchar(20),
    tags int[],
    c coord,
    check (a + 1 > 0),
    check (a is distinct from b),
    check (nullif(a, 0) is not null),
    check (a in (1, 2, 3)),
    check (a > 0 and b > 0 or a is null),
    check (name::text <> ''),
    check (a::text <> ''),
    check (tags::bigint[] <> '{}'),
    check (name collate "C" <> 'x'),
    check (case a when 1 then true else false end),
    check ((a, b) < (1, 2)),
    check (coalesce(a, b) > 0),
    check (greatest(a, b) > 0),
    check (a > 0 is true),
    check ((c).x > 0),
    check (tags[1] > 0)
  );
  create table casts () inherits (parent_t);
  alter table casts add check ((casts::parent_t) is not null);

  -- Generated columns, expression indexes and partial ones
  create table generated (a int, g int generated always as (a * 2) stored);
  create index checks_expressions on checks (lower(name), (a + b));
  create index checks_predicate on checks (a) where b > 0;

  -- Partitions: a range with a key of an expression and each kind of bound, a list, a hash and
  -- a default
  create table by_range (id int, n int) partition by range (id, (n + 1));
  create table by_range_1 partition of by_range for values from (1, 1) to (10, maxvalue);
  create table by_range_2 partition of by_range for values from (minvalue, minvalue) to (1, 1);
  create table by_list (id int, region text) partition by list (lower(region));
  create table by_list_1 partition of by_list for values in ('a', 'b');
  create table by_list_2 partition of by_list default;
  create table by_hash (id int) partition by hash (id);
  create table by_hash_1 partition of by_hash for values with (modulus 2, remainder 0);
`;

// What PostgreSQL 16 adds: the SQL/JSON constructors and `IS JSON`
const JSON_16 = `
  create table json_16 (
    j json,
    jb jsonb,
    t text,
    d_object json default json_object('a': 1),
    d_array json default json_array(1, 2),
    check (j is json),
    check (json_object('a': j) is not null),
    check (json_array(jb) is not null),
    check (json_object('a': t format json) is not null)
  );
`;

// What PostgreSQL 17 adds: the SQL/JSON query functions
const JSON_17 = `
  create table json_17 (
    jb jsonb,
    d_value int default json_value('{"a": 1}'::jsonb, '$.a' returning int),
    check (json_exists(jb, '$.a'))
  );
`;

// What PostgreSQL 18 adds that a stored expression can hold: a virtual generated column
const VIRTUAL_18 = `
  create table virtual (a int, g int generated always as (a * 2) virtual);
`;

/** The SQL that makes every node each major can store, by the major a test's server runs. */
export const COVERAGE_SQL: Record<PostgresMajor, string> = {
  15: BASE,
  16: BASE + JSON_16,
  17: BASE + JSON_16 + JSON_17,
  18: BASE + JSON_16 + JSON_17 + VIRTUAL_18
};

/**
 * The query that reads every stored tree of the database as text, one a row in `tree`: the
 * defaults and generated columns, the checks (domains' included), the expressions and predicates
 * of indexes, the bounds of partitions and the expressions of partition keys.
 */
export const STORED_TREES_SQL = `
  select adbin::text as tree from pg_attrdef
  union all select conbin::text from pg_constraint where conbin is not null
  union all select indexprs::text from pg_index where indexprs is not null
  union all select indpred::text from pg_index where indpred is not null
  union all select relpartbound::text from pg_class where relpartbound is not null
  union all select partexprs::text from pg_partitioned_table where partexprs is not null
`;
