// The SQL of a count: the one statement that reads a table for all the questions about it, and the
// query a person copies to see the rows found. Pure. The only values in either are the names of a
// table and a column, written as PostgreSQL's SQL takes them: nothing a person typed reaches them
// (as of 2026-12-10)

import type { TableName } from '../diff/types.ts';
import { qualified, quoteIdent } from '../review/sql-names.ts';
import { QUERY_ROW_LIMIT, TABLE_ROWS_COLUMN } from './constants.ts';
import type { RowQuestion } from './types.ts';

/**
 * Names the column of a table's scan that answers a question: `table_rows`
 * (`TABLE_ROWS_COLUMN`) for a question that counts every row, and `q` and the question's finding
 * for one that counts NULLs (`q3` for the finding at place 3), so an answer is found by the
 * question alone, whatever else the scan holds.
 *
 * @param question - A question about the table that was scanned.
 * @returns The name of the column that holds its answer.
 */
export function answerColumn(question: RowQuestion): string {
  return question.counted === 'all' ? TABLE_ROWS_COLUMN : `q${question.finding}`;
}

// The test of a column's value that `NOT NULL` refuses: the value itself is NULL. `IS NULL` is not
// it, as on a column of a composite type it is also true of a value whose fields are all NULL
// (`ROW(NULL, NULL)`), which `NOT NULL` lets through (as of 2026-12-10, on PostgreSQL 15 to 18)
function nullTest(column: string): string {
  return `${quoteIdent(column)} IS NOT DISTINCT FROM NULL`;
}

/**
 * Writes the one statement that reads a table for all the questions about it: its rows
 * (`table_rows`) and, for each question that counts NULLs, the rows that hold NULL in its column,
 * in one pass over the table, as in `SELECT count(*) AS table_rows, count(*) FILTER (WHERE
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
export function tableScanSql(table: TableName, questions: readonly RowQuestion[]): string {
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

/**
 * Writes the query that lists the rows a question counted, for a person to run on the target with
 * their own access: `SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT
 * 100;`, or without the `WHERE` for a question that counts every row. It reads the target's names, as the target has
 * them, and lists at most `QUERY_ROW_LIMIT` rows. The Bfloo CLI never runs it, and shows no row.
 *
 * @param question - The question whose rows are to be listed.
 * @returns The statement, ending with `;`.
 */
export function rowsQuery(question: RowQuestion): string {
  const where = question.counted === 'null' ? ` WHERE ${nullTest(question.column)}` : '';
  return `SELECT * FROM ${qualified(question.table)}${where} LIMIT ${QUERY_ROW_LIMIT};`;
}
