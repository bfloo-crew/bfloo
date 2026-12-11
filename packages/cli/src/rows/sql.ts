// The SQL of a count: the one statement that reads a table for all the questions about its NULLs
// and rows, the one statement that groups a table by a unique key to count its duplicates (as of
// 2026-12-11), and the query a person copies to see the rows found. Pure. The only values in any
// of them are the names of a table, its columns, a type and a collation, written as PostgreSQL's
// SQL takes them: nothing a person typed reaches them (as of 2026-12-11)

import type { TableName } from '../diff/types.ts';
import { qualified, quoteIdent } from '../lib/sql-names.ts';
import { QUERY_ROW_LIMIT, TABLE_ROWS_COLUMN } from './constants.ts';
import type {
  AllQuestion,
  GroupedKey,
  GroupedQuestion,
  NullQuestion,
  ReadyQuestion
} from './types.ts';

/**
 * Names the column of a table's scan that answers a question: `table_rows`
 * (`TABLE_ROWS_COLUMN`) for a question that counts every row, and `q` and the question's finding
 * for one that counts NULLs (`q3` for the finding at place 3), so an answer is found by the
 * question alone, whatever else the scan holds.
 *
 * @param question - A question about the table that was scanned.
 * @returns The name of the column that holds its answer.
 */
export function answerColumn(question: NullQuestion | AllQuestion): string {
  return question.counted === 'all' ? TABLE_ROWS_COLUMN : `q${question.finding}`;
}

// The test of a column's value that `NOT NULL` refuses, and that a unique key leaves out of its
// duplicates: the value itself is NULL. `IS NULL` is not it, as on a column of a composite type it
// is also true of a value whose fields are all NULL (`ROW(NULL, NULL)`), which `NOT NULL` lets
// through and a unique key compares as any other (as of 2026-12-11, on PostgreSQL 15 to 18)
function nullTest(column: string): string {
  return `${quoteIdent(column)} IS NOT DISTINCT FROM NULL`;
}

/**
 * Writes the one statement that reads a table for all the questions about its NULLs and rows: its
 * rows (`table_rows`) and, for each question that counts NULLs, the rows that hold NULL in its
 * column, in one pass over the table, as in `SELECT count(*) AS table_rows, count(*) FILTER (WHERE
 * shipped IS NOT DISTINCT FROM NULL) AS q0 FROM public.orders`.
 *
 * A question that counts every row adds nothing: `table_rows` is its answer. The statement is one
 * `SELECT` that reads the table and nothing else, and every name in it is written as `quoteIdent`
 * and `qualified` write it, so a name that needs quotes has them.
 *
 * @param table - The table to scan, by the names the target has.
 * @param questions - The questions about that table, in the order their answers are wanted; each
 * has its own column in the answer (`answerColumn`).
 * @returns The statement, without a closing `;`.
 */
export function tableScanSql(
  table: TableName,
  questions: readonly (NullQuestion | AllQuestion)[]
): string {
  // 1. The rows of the table, which every question reads, then each count of NULLs
  const columns = [`count(*) AS ${TABLE_ROWS_COLUMN}`];
  for (const question of questions) {
    if (question.counted === 'null') {
      const filter = `count(*) FILTER (WHERE ${nullTest(question.column)})`;
      columns.push(`${filter} AS ${answerColumn(question)}`);
    }
  }

  // 2. The scan
  return `SELECT ${columns.join(', ')} FROM ${qualified(table)}`;
}

// A key column as the count groups it: cast to its operator class's input type, so the grouping
// compares by that class's equality, and under its collation, which decides which texts are one
// value (`email::text COLLATE public.ci`)
function groupedKey({ column, inputType, collation }: GroupedKey): string {
  const cast = inputType === null ? '' : `::${inputType}`;
  const collated = collation === null ? '' : ` COLLATE ${collation}`;
  return `${quoteIdent(column)}${cast}${collated}`;
}

// Whether a row's key holds a NULL in any column, which makes the row no duplicate of any other
// under a key that counts NULLs as distinct
function nullKey(question: GroupedQuestion): string {
  return question.grouped.map(({ column }) => nullTest(column)).join(' OR ');
}

/**
 * Writes the one statement that counts the duplicates of a unique key in its table (as of
 * 2026-12-11): the table grouped by the key's columns, each as its index compares it (cast to its
 * operator class's input type and under its collation), and by whether the row's key holds a NULL,
 * unless the key counts NULLs as equal; then one row of three counts over the groups:
 *
 * | Column       | Holds                                                                                          |
 * | ------------ | ---------------------------------------------------------------------------------------------- |
 * | `table_rows` | every row of the table                                                                         |
 * | `values`     | the groups of more than one row whose key holds no NULL (any group under `NULLS NOT DISTINCT`) |
 * | `count`      | the rows of those groups                                                                       |
 *
 * `count` and `table_rows` are sums, which the server gives as `numeric`. A key that holds a NULL
 * in any column is never a duplicate unless the key says `NULLS NOT DISTINCT`, as a unique index
 * judges it. Every name is written as `quoteIdent` and `qualified` write it; the type and the
 * collation as the target printed them (`sameOnTargetOf`).
 *
 * @param question - The question, with its key columns as the target groups them.
 * @returns The statement, without a closing `;`.
 */
export function duplicateScanSql(question: GroupedQuestion): string {
  // 1. The groups: the rows of each value of the key, and whether that value holds a NULL
  const keys = question.grouped.map(groupedKey);
  const nulls = question.nullsNotDistinct ? [] : [`(${nullKey(question)})`];
  const groups =
    `SELECT count(*) AS n${nulls.map((test) => `, ${test} AS null_key`).join('')}` +
    ` FROM ${qualified(question.table)} GROUP BY ${[...keys, ...nulls].join(', ')}`;

  // 2. The counts over the groups: a group of more than one row is a value held by several,
  // unless its key holds a NULL that the key counts as distinct
  const shared = question.nullsNotDistinct ? 'n > 1' : 'n > 1 AND NOT null_key';
  return (
    `SELECT coalesce(sum(n), 0) AS ${TABLE_ROWS_COLUMN},` +
    ` count(*) FILTER (WHERE ${shared}) AS "values",` +
    ` coalesce(sum(n) FILTER (WHERE ${shared}), 0) AS count` +
    ` FROM (${groups}) AS bfloo_groups`
  );
}

// The query that lists the rows sharing a value of a key, grouped together: each row with the
// number of rows of its value, the rows of a value held once and, unless the key counts NULLs as
// equal, those whose key holds a NULL left out
function duplicatesQuery(question: GroupedQuestion): string {
  const keys = question.grouped.map(groupedKey).join(', ');
  const where = question.nullsNotDistinct
    ? ''
    : ` WHERE ${question.grouped.map(({ column }) => `${quoteIdent(column)} IS DISTINCT FROM NULL`).join(' AND ')}`;
  return (
    `SELECT * FROM (SELECT *, count(*) OVER (PARTITION BY ${keys}) AS bfloo_shared` +
    ` FROM ${qualified(question.table)}${where}) shared` +
    ` WHERE bfloo_shared > 1 ORDER BY ${keys} LIMIT ${QUERY_ROW_LIMIT};`
  );
}

/**
 * Writes the query that lists the rows a question counted, for a person to run on the target with
 * their own access, under the target's names, listing at most `QUERY_ROW_LIMIT` rows. The Bfloo
 * CLI never runs it, and shows no row.
 *
 * | Question     | The query                                                                        |
 * | ------------ | -------------------------------------------------------------------------------- |
 * | `null`       | `SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;` |
 * | `all`        | `SELECT * FROM public.orders LIMIT 100;`                                         |
 * | `duplicate`  | the rows that share a value, grouped together (below)                            |
 *
 * For duplicates: `SELECT * FROM (SELECT *, count(*) OVER (PARTITION BY email::text COLLATE
 * public.ci) AS bfloo_shared FROM public.customers WHERE email IS DISTINCT FROM NULL) shared WHERE
 * bfloo_shared > 1 ORDER BY email::text COLLATE public.ci LIMIT 100;`, the key as the count groups
 * it, and no `WHERE` inside under `NULLS NOT DISTINCT` (as of 2026-12-11).
 *
 * @param question - The question whose rows are to be listed.
 * @returns The statement, ending with `;`.
 */
export function rowsQuery(question: ReadyQuestion): string {
  if (question.counted === 'duplicate') return duplicatesQuery(question);
  const where = question.counted === 'null' ? ` WHERE ${nullTest(question.column)}` : '';
  return `SELECT * FROM ${qualified(question.table)}${where} LIMIT ${QUERY_ROW_LIMIT};`;
}
