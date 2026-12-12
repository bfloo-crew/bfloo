// The SQL of a count: the one statement that reads a table for all the questions about its NULLs
// and rows, the one statement that groups a table by a unique key to count its duplicates (as of
// 2026-12-11), the one statement that counts the rows that break a check (as of 2026-12-12), and
// the query a person copies to see the rows found. Pure. The values in them are names (a table, its
// columns, a type and a collation, written as PostgreSQL's SQL takes them) and, for a key over an
// expression or with a condition, and for a check, the prints the replay made of them
// (`pg_get_indexdef`, `pg_get_expr`, as of 2026-12-11): SQL text that comes from the migrations the
// replay ran and the snapshot kept, which a read of the target resolves under the path they were
// printed under. Nothing a person typed reaches them

import type { TableName } from '../diff/types.ts';
import { qualified, quoteIdent } from '../lib/sql-names.ts';
import {
  CHECK_COUNT_COLUMN,
  CLOSE_PINNED_READ,
  OPEN_PINNED_READ,
  PIN_SEARCH_PATH,
  QUERY_ROW_LIMIT,
  TABLE_ROWS_COLUMN
} from './constants.ts';
import { isCheckQuestion, isDropQuestion } from './question-guards.ts';
import type {
  GroupedKey,
  GroupedQuestion,
  KeySource,
  ReadyCheckQuestion,
  ReadyQuestion,
  ScanQuestion
} from './types.ts';

/**
 * Names the column of a table's scan that answers a question: `table_rows`
 * (`TABLE_ROWS_COLUMN`) for a question that counts every row, and `q` and the question's finding
 * for one that counts NULLs or the rows that hold a value (`q3` for the finding at place 3), so an
 * answer is found by the question alone, whatever else the scan holds.
 *
 * @param question - A question about the table that was scanned.
 * @returns The name of the column that holds its answer.
 */
export function answerColumn(question: ScanQuestion): string {
  return question.counted === 'all' ? TABLE_ROWS_COLUMN : `q${question.finding}`;
}

// The test of a column's value that `NOT NULL` refuses, and that a unique key leaves out of its
// duplicates: the value itself is NULL. `IS NULL` is not it, as on a column of a composite type it
// is also true of a value whose fields are all NULL (`ROW(NULL, NULL)`), which `NOT NULL` lets
// through and a unique key compares as any other (as of 2026-12-11, on PostgreSQL 15 to 18)
function nullTest(column: string): string {
  return `${quoteIdent(column)} IS NOT DISTINCT FROM NULL`;
}

// The test of a column's value that a row holds a value in it, which dropping the column loses: the
// opposite of `nullTest`, so a composite whose fields are all NULL (`ROW(NULL, NULL)`) is a value,
// as the column holds it (as of 2026-12-12, on PostgreSQL 15 to 18)
function valueTest(column: string): string {
  return `${quoteIdent(column)} IS DISTINCT FROM NULL`;
}

/**
 * Writes the one statement that reads a table for all the questions about its NULLs, values and
 * rows: its rows (`table_rows`) and, for each question that counts NULLs, the rows that hold NULL
 * in its column, and for each that counts values (as of 2026-12-12), the rows that hold a value in
 * it, in one pass over the table, as in `SELECT count(*) AS table_rows, count(*) FILTER (WHERE
 * shipped IS NOT DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE nickname IS DISTINCT FROM NULL)
 * AS q1 FROM public.orders`.
 *
 * A question that counts every row adds nothing: `table_rows` is its answer. The statement is one
 * `SELECT` that reads the table and nothing else, and every name in it is written as `quoteIdent`
 * and `qualified` write it, so a name that needs quotes has them.
 *
 * @param table - The table to scan, by the names the target has.
 * @param questions - The questions about that table, in the order their answers are wanted; each
 * has its own column in the answer (`answerColumn`).
 * @param only - Whether to read the table's own rows only, `FROM ONLY public.orders`, which the
 * rows of a partition or an inheritance child are not (as of 2026-12-11): a leaf of a table that
 * has a foreign descendant, which is read table by table so no foreign table is, or (as of
 * 2026-12-12) a plain table with inheritance children whose own rows a drop deletes. Through the
 * table, partitions and children included, when `false`.
 * @returns The statement, without a closing `;`.
 */
export function tableScanSql(
  table: TableName,
  questions: readonly ScanQuestion[],
  only: boolean
): string {
  // 1. The rows of the table, which every question reads, then each count of NULLs and of values
  const columns = [`count(*) AS ${TABLE_ROWS_COLUMN}`];
  for (const question of questions) {
    if (question.counted === 'null' || question.counted === 'value') {
      const test = question.counted === 'null' ? nullTest : valueTest;
      const filter = `count(*) FILTER (WHERE ${test(question.column)})`;
      columns.push(`${filter} AS ${answerColumn(question)}`);
    }
  }

  // 2. The scan
  return `SELECT ${columns.join(', ')} FROM ${fromOf(table, only)}`;
}

// What follows `FROM`: the table, qualified and quoted, with `ONLY` before it for the rows the table
// itself holds, none of its partitions' or its inheritance children's (as of 2026-12-11)
function fromOf(table: TableName, only: boolean): string {
  return only ? `ONLY ${qualified(table)}` : qualified(table);
}

// A key place as SQL: a column quoted, or an expression as the replay printed it, in parentheses
function placeSql(source: KeySource): string {
  return source.kind === 'column' ? quoteIdent(source.column) : `(${source.expression})`;
}

// A key place as the count groups it: cast to its operator class's input type, so the grouping
// compares by that class's equality, and under its collation, which decides which texts are one
// value (`email::text COLLATE public.ci`, `(lower(email))::text COLLATE public.ci`)
function groupedKey({ source, inputType, collation }: GroupedKey): string {
  const cast = inputType === null ? '' : `::${inputType}`;
  const collated = collation === null ? '' : ` COLLATE ${collation}`;
  return `${placeSql(source)}${cast}${collated}`;
}

// The keys of a question as the count groups them. With a condition each is `CASE WHEN (<condition>)
// THEN <key> END`, so no key is evaluated on a row the index does not take, as the index never
// evaluates it there (a key's expression may fail on such a row), and a row the condition leaves
// out has a NULL key
function keysOf(question: GroupedQuestion): string[] {
  const keys = question.grouped.map(groupedKey);
  const { predicate } = question;
  return predicate === null ? keys : keys.map((key) => `CASE WHEN (${predicate}) THEN ${key} END`);
}

// The test that each key of a question holds a NULL (`distinct` false) or none (`distinct` true), one
// for each key. A plain column with no condition is tested as it is; any other key, as it is
// grouped (`(<key as grouped>) IS NOT DISTINCT FROM NULL`, the CASE form with a condition)
function nullTests(question: GroupedQuestion, distinct: boolean): string[] {
  const keys = keysOf(question);
  return question.grouped.map(({ source }, at) => {
    const test = distinct ? 'IS DISTINCT FROM NULL' : 'IS NOT DISTINCT FROM NULL';
    const tested =
      source.kind === 'column' && question.predicate === null
        ? quoteIdent(source.column)
        : `(${keys[at]})`;
    return `${tested} ${test}`;
  });
}

/**
 * Writes the one statement that counts the duplicates of a unique key in its table (as of
 * 2026-12-11): the search path pinned for the read's transaction (`PIN_SEARCH_PATH`), so a print
 * resolves as it did in the replay; then the table grouped by the key's places, each as its index
 * compares it (cast to its operator class's input type and under its collation; an expression as
 * `(<print>)`), and by whether the row's key holds a NULL, unless the key counts NULLs as equal;
 * then one row of three counts over the groups:
 *
 * | Column       | Holds                                                                                          |
 * | ------------ | ---------------------------------------------------------------------------------------------- |
 * | `table_rows` | every row of the table, those a condition leaves out too                                       |
 * | `values`     | the groups of more than one row whose key holds no NULL (any group under `NULLS NOT DISTINCT`) |
 * | `count`      | the rows of those groups                                                                       |
 *
 * `count` and `table_rows` are sums, which the server gives as `numeric`. A key that holds a NULL
 * in any place is never a duplicate unless the key says `NULLS NOT DISTINCT`, as a unique index
 * judges it. The NULL test of an expression is `(<key as grouped>) IS NOT DISTINCT FROM NULL`.
 *
 * **A partial key** (a condition): each key is `CASE WHEN (<condition>) THEN <key> END`, so no key
 * is evaluated on a row the index does not take (it never evaluates it there, and an expression may
 * fail on such a row), and the groups also carry `(<condition>) IS TRUE AS in_index`; a group is
 * shared only when `in_index` and `n > 1` (and no NULL key unless `NULLS NOT DISTINCT`).
 *
 * **The rows it reads** are those the key covers (as of 2026-12-11): `FROM ONLY <table>` for a plain
 * table (`ownRowsOnly`), as a unique key on it never covers the rows of the tables that inherit
 * from it, and `FROM <table>` for a partitioned one, whose key covers every partition.
 *
 * Every name is written as `quoteIdent` and `qualified` write it; the type and the collation as
 * the target printed them (`sameOnTargetOf`); a print as the replay made it.
 *
 * @param question - The question, with its key places as the target groups them.
 * @returns The statements, the last without a closing `;`.
 */
export function duplicateScanSql(question: GroupedQuestion): string {
  // 1. The groups: the rows of each value of the key, whether the index takes them (a condition),
  // and whether that value holds a NULL
  const keys = keysOf(question);
  const { predicate } = question;
  const inIndex = predicate === null ? [] : [`(${predicate}) IS TRUE`];
  const nulls = question.nullsNotDistinct ? [] : [`(${nullTests(question, false).join(' OR ')})`];
  const selected = [
    'count(*) AS n',
    ...inIndex.map((test) => `${test} AS in_index`),
    ...nulls.map((test) => `${test} AS null_key`)
  ];
  const groups =
    `SELECT ${selected.join(', ')}` +
    ` FROM ${fromOf(question.table, question.ownRowsOnly)}` +
    ` GROUP BY ${[...keys, ...inIndex, ...nulls].join(', ')}`;

  // 2. The counts over the groups: a group of more than one row is a value held by several, if the
  // index takes it and, unless the key counts NULLs as equal, its key holds no NULL
  const shared = [
    'n > 1',
    ...(predicate === null ? [] : ['in_index']),
    ...(question.nullsNotDistinct ? [] : ['NOT null_key'])
  ].join(' AND ');
  return (
    `${PIN_SEARCH_PATH}\n` +
    `SELECT coalesce(sum(n), 0) AS ${TABLE_ROWS_COLUMN},` +
    ` count(*) FILTER (WHERE ${shared}) AS "values",` +
    ` coalesce(sum(n) FILTER (WHERE ${shared}), 0) AS count` +
    ` FROM (${groups}) AS bfloo_groups`
  );
}

/**
 * Writes the one statement that counts the rows that break a check (as of 2026-12-12): the search
 * path pinned for the read's transaction (`PIN_SEARCH_PATH`), so the print resolves as it did in
 * the replay, then one row of two counts over the table, read under the check's alias:
 *
 * | Column       | Holds                                                  |
 * | ------------ | ------------------------------------------------------ |
 * | `table_rows` | every row of the table read                            |
 * | `count`      | those whose expression is false (`(<print>) IS FALSE`) |
 *
 * A check passes NULL, as PostgreSQL's does: only a row whose expression is false breaks it.
 * `SELECT count(*) AS table_rows, count(*) FILTER (WHERE (price > 0::numeric) IS FALSE) AS count
 * FROM public.products AS products`. The table is read `AS` the name the print has for it (a
 * reference to the whole row is the table's own name, `w.* IS NOT NULL`), whatever the target
 * calls the table or the leaf of it that is read. `count` and `table_rows` are `bigint`, which the
 * server gives as text.
 *
 * Every name is written as `quoteIdent` and `qualified` write it; the print as the replay made it.
 *
 * @param table - The table to read, by the names the target has: the check's table, or one of its
 * leaves.
 * @param only - Whether to read the table's own rows only, `FROM ONLY public.products`: a `NO
 * INHERIT` check, or a leaf of a table counted leaf by leaf. Through the table, partitions and
 * children included, when `false`.
 * @param check - The check: its print and the name the table is read under.
 * @param check.expression - The check's expression as the replay printed it.
 * @param check.alias - The head's name of the table the check is on.
 * @returns The statements, the last without a closing `;`.
 */
export function checkScanSql(
  table: TableName,
  only: boolean,
  check: { expression: string; alias: string }
): string {
  return (
    `${PIN_SEARCH_PATH}\n` +
    `SELECT count(*) AS ${TABLE_ROWS_COLUMN},` +
    ` count(*) FILTER (WHERE (${check.expression}) IS FALSE) AS ${CHECK_COUNT_COLUMN}` +
    ` FROM ${fromOf(table, only)} AS ${quoteIdent(check.alias)}`
  );
}

// The query that lists the rows that break a check, which the statement fails on: the table read
// as the scan reads it, under the check's alias, `FROM ONLY` it for a `NO INHERIT` check. A
// read-only transaction under the path the print was made under, as a duplicates' query is, which
// a person's own path could change
function checkQuery(question: ReadyCheckQuestion): string {
  const from = fromOf(question.table, question.reading === 'only');
  return (
    `${OPEN_PINNED_READ}\n` +
    `SELECT * FROM ${from} AS ${quoteIdent(question.alias)}` +
    ` WHERE (${question.expression}) IS FALSE LIMIT ${QUERY_ROW_LIMIT};\n` +
    CLOSE_PINNED_READ
  );
}

// The query that lists the rows sharing a value of a key, grouped together: each row with the
// number of rows of its value, the rows of a value held once and, unless the key counts NULLs as
// equal, those whose key holds a NULL left out. With a condition only the rows it takes are listed
// (`WHERE (<condition>) IS TRUE`), the NULL test written on each key as it is grouped (the CASE
// form), so the copy never evaluates a key on a row the condition leaves out either, as the
// `AND` of a `WHERE` has no order of evaluation. Every query runs in a read-only transaction under
// the path the prints were made under, which a person's own path could change: a plain key carries
// `::<type>` and `COLLATE` names that their path can capture too (a `public.text` with the path
// `public, pg_catalog`). It reads the rows the key covers, as the scan does (`duplicateScanSql`:
// `FROM ONLY` a plain table, as of 2026-12-11)
function duplicatesQuery(question: GroupedQuestion): string {
  const keys = keysOf(question).join(', ');
  const { predicate } = question;
  const conditions = [
    ...(predicate === null ? [] : [`(${predicate}) IS TRUE`]),
    ...(question.nullsNotDistinct ? [] : nullTests(question, true))
  ];
  const where = conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`;
  return (
    `${OPEN_PINNED_READ}\n` +
    `SELECT * FROM (SELECT *, count(*) OVER (PARTITION BY ${keys}) AS bfloo_shared` +
    ` FROM ${fromOf(question.table, question.ownRowsOnly)}${where}) shared` +
    ` WHERE bfloo_shared > 1 ORDER BY ${keys} LIMIT ${QUERY_ROW_LIMIT};\n` +
    CLOSE_PINNED_READ
  );
}

/**
 * Writes the query that lists the rows a question counted, for a person to run on the target with
 * their own access, under the target's names, listing at most `QUERY_ROW_LIMIT` rows. The Bfloo
 * CLI never runs it, and shows no row.
 *
 * | Question                 | The query                                                                          |
 * | ------------------------ | ---------------------------------------------------------------------------------- |
 * | `null`                   | `SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;`   |
 * | `all`                    | `SELECT * FROM public.orders LIMIT 100;`                                           |
 * | `value`                  | `SELECT * FROM ONLY public.orders WHERE nickname IS DISTINCT FROM NULL LIMIT 100;` |
 * | `all` of a dropped table | `SELECT * FROM ONLY public.audit_log LIMIT 100;`                                   |
 * | `duplicate`              | the rows that share a value, grouped together (below)                              |
 * | `failing_check`          | the rows whose expression is false, under the check's alias (below)                |
 *
 * The queries of what a drop loses (as of 2026-12-12) list the rows the drop deletes: `FROM ONLY`
 * for a plain table (`reading` `own`), whose children are other tables, and through the table for
 * a partitioned one (`reading` `partitions`), which holds no row itself and whose partitions are
 * all dropped with it (`SELECT * FROM public.events LIMIT 100;`, with the column's `WHERE` for a
 * column).
 *
 * For a check (as of 2026-12-12): `SELECT * FROM public.products AS products WHERE (price >
 * 0::numeric) IS FALSE LIMIT 100;` in the same read-only transaction under the pinned path, `FROM
 * ONLY` the table for a `NO INHERIT` check (`reading` `only`), through it otherwise. The alias is
 * the head's name of the table, which a whole-row reference in the print is (`w.* IS NOT NULL`).
 * A check counted over the local tables of a table with a foreign descendant has no query
 * (`countedRows`).
 *
 * For duplicates: `SELECT * FROM (SELECT *, count(*) OVER (PARTITION BY email::text COLLATE
 * public.ci) AS bfloo_shared FROM public.customers WHERE email IS DISTINCT FROM NULL) shared WHERE
 * bfloo_shared > 1 ORDER BY email::text COLLATE public.ci LIMIT 100;`, the key as the count groups
 * it, and no `WHERE` inside under `NULLS NOT DISTINCT` (as of 2026-12-11). A key with a condition
 * lists the rows it takes (`WHERE (<condition>) IS TRUE AND (CASE WHEN (<condition>) THEN <key>
 * END) IS DISTINCT FROM NULL`). The query is always three lines in a read-only transaction:
 * `BEGIN READ ONLY;` with `SET LOCAL search_path = pg_catalog, pg_temp;`, the `SELECT`, then
 * `COMMIT;`, so the prints resolve for a person as they did in the replay (with their own path a
 * `public.lower(text)` could stand in for `lower(email)`, and a `public.text` for the key's
 * `::text`), the path ends with the transaction, and the query writes nothing. It lists the rows
 * the key covers: `FROM ONLY public.customers` for a plain table (`ownRowsOnly`, as of
 * 2026-12-11). The query of a count of NULLs or of every row reads through the table, so a count
 * made leaf by leaf because the table has a foreign partition or child has none (`countedRows`
 * leaves it out): through the table it would reach the foreign table and list rows the statement
 * never checks.
 *
 * @param question - The question whose rows are to be listed.
 * @returns The query, its last statement ending with `;`.
 */
export function rowsQuery(question: ReadyQuestion): string {
  // 1. A key's duplicates are grouped together, and a check's rows are those whose expression is
  // false
  if (question.counted === 'duplicate') return duplicatesQuery(question);
  if (isCheckQuestion(question)) return checkQuery(question);

  // 2. The rows a drop deletes: a plain table's own, a partitioned table's through the table
  const only = isDropQuestion(question) && question.reading.kind === 'own';
  const tests = { null: nullTest, value: valueTest };
  const where =
    question.counted === 'null' || question.counted === 'value'
      ? ` WHERE ${tests[question.counted](question.column)}`
      : '';
  return `SELECT * FROM ${fromOf(question.table, only)}${where} LIMIT ${QUERY_ROW_LIMIT};`;
}
