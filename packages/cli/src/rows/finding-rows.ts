// What a finding's `rows` holds, made from a question and what was learnt of it: a count, or the
// reason there is none. Pure (as of 2026-12-10)

import type { FindingRows, NotCountedReason } from '../review/types.ts';
import { rowsQuery } from './sql.ts';
import type { LabelQuestion, ReadyQuestion, RowQuestion } from './types.ts';

/**
 * Makes the `rows` of a finding whose rows were counted: the number the question asked for, the
 * rows the table held, the values held by more than one row for a count of duplicates, and the
 * query that lists the rows when there are any. The query is the question's own under the
 * target's names (`rowsQuery`, at most `QUERY_ROW_LIMIT` rows), so it is there only when `count` is
 * above 0: a person has no rows to look at otherwise. It is never there for a count made table by
 * table because the question's table has a foreign partition or child (as of 2026-12-11): the
 * query reads through the table, so it would reach the foreign table and list rows the statement
 * never checks, and a query over the local tables alone cannot be written as one (the children may
 * have other columns, and the partitions other column orders). A count of what a drop loses
 * (as of 2026-12-12) has the query of the rows the drop deletes: a plain table's own, `FROM ONLY`,
 * and a partitioned table's through it when no foreign partition is below it (`rowsQuery`).
 *
 * @param question - What was asked, ready to be counted.
 * @param counts - What the scan answered: `count` is the rows the question counts (those that hold
 * NULL, every row, those that hold a value in a column the change drops, or those that share a
 * value of a key), `tableRows` the rows the table held in the same read, and `values` the values
 * held by more than one row (as of 2026-12-11).
 * @param counts.count - The rows counted.
 * @param counts.tableRows - The rows the table held.
 * @param counts.values - The values held by more than one row for a count of duplicates; `null`
 * for any other count, which groups no rows.
 * @param counts.changed - For a count of the rows a narrower type does not fit (as of 2026-12-20),
 * the rows it changes without failing on them, which is 0 for a pair that changes none; `null`
 * for any other count (every caller says it, so a count never forgets it). The query lists the
 * rows that fail when `count` is above 0, else the rows changed, and there is none when both are 0.
 * @param query - Whether the finding may have a query to copy; `false` for a count made table by
 * table over the local tables of a table with a foreign partition or child, or of a table with no
 * local table at all. Every caller says it (as of 2026-12-12): a count that forgot it would have a
 * query that lists rows the count never read.
 * @returns The finding's `rows`, with no reason (`notCounted: null`) and no `sequenceValue`: a
 * sequence is read apart from the scans (`readSequences`), and `countIn` puts the value that does
 * not fit on the answer of a count that was made (as of 2026-12-20).
 */
export function countedRows(
  question: ReadyQuestion,
  counts: { count: number; tableRows: number; values: number | null; changed: number | null },
  query: boolean
): FindingRows {
  const { changed } = counts;
  const listed = counts.count > 0 || (changed ?? 0) > 0;
  return {
    counted: question.counted,
    count: counts.count,
    changed,
    sequenceValue: null,
    tableRows: counts.tableRows,
    values: counts.values,
    nameInTarget: question.nameInTarget,
    query: query && listed ? rowsQuery(question, counts.count > 0) : null,
    notCounted: null
  };
}

/**
 * Makes the `rows` of a finding about an enum label whose rows were counted (as of 2026-12-18): the
 * rows that hold the label, each once, over the tables read, the rows those tables held, and the
 * statements that list the rows when there are any. The query is made by the caller
 * (`labelRowsQuery`), as it lists each table's rows apart.
 *
 * @param question - What was asked.
 * @param counts - What the scans answered.
 * @param counts.count - The rows that hold the label.
 * @param counts.tableRows - The rows the tables read held.
 * @param query - The statements that list the rows; `null` when `count` is 0.
 * @returns The finding's `rows`, with no reason (`notCounted: null`) and no `values`.
 */
export function countedLabelRows(
  question: LabelQuestion,
  counts: { count: number; tableRows: number },
  query: string | null
): FindingRows {
  return {
    counted: question.counted,
    count: counts.count,
    changed: null,
    sequenceValue: null,
    tableRows: counts.tableRows,
    values: null,
    nameInTarget: question.nameInTarget,
    query,
    notCounted: null
  };
}

/**
 * Makes the `rows` of a finding that has no number: what was asked, and why it was not counted.
 * `counted` and `nameInTarget` are the question's, as they say what the count would have been of,
 * and the names it would have read.
 *
 * @param question - What was asked.
 * @param reason - Why there is no number.
 * @returns The finding's `rows`: no count, no table size and no query.
 */
export function notCountedRows(question: RowQuestion, reason: NotCountedReason): FindingRows {
  return {
    counted: question.counted,
    count: null,
    changed: null,
    sequenceValue: null,
    tableRows: null,
    values: null,
    nameInTarget: question.nameInTarget,
    query: null,
    notCounted: reason
  };
}

/**
 * Gives every question the same reason: a run that counts nothing, as one that finds the target
 * drifted, or could open no second connection to watch its counts.
 *
 * @param questions - What was asked, by `questionsOf`.
 * @param reason - Why none was counted.
 * @returns Each question's `rows` (`notCountedRows`), by the question's finding, in the questions'
 * order.
 */
export function allNotCounted(
  questions: readonly RowQuestion[],
  reason: NotCountedReason
): Map<number, FindingRows> {
  return new Map(questions.map((question) => [question.finding, notCountedRows(question, reason)]));
}
