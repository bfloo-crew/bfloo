// What a finding's `rows` holds, made from a question and what was learnt of it: a count, or the
// reason there is none. Pure (as of 2026-12-10)

import type { FindingRows, NotCountedReason } from '../review/types.ts';
import { rowsQuery } from './sql.ts';
import type { ReadyQuestion, RowQuestion } from './types.ts';

/**
 * Makes the `rows` of a finding whose rows were counted: the number the question asked for, the
 * rows the table held, the values held by more than one row for a count of duplicates, and the
 * query that lists the rows when there are any. The query is the question's own under the
 * target's names (`rowsQuery`, at most `QUERY_ROW_LIMIT` rows), so it is there only when `count` is
 * above 0: a person has no rows to look at otherwise.
 *
 * @param question - What was asked, ready to be counted.
 * @param counts - What the scan answered: `count` is the rows the question counts (those that hold
 * NULL, every row, or those that share a value of a key), `tableRows` the rows the table held in
 * the same read, and `values` the values held by more than one row (as of 2026-12-11).
 * @param counts.count - The rows counted.
 * @param counts.tableRows - The rows the table held.
 * @param counts.values - The values held by more than one row for a count of duplicates; `null`
 * for any other count, which groups no rows.
 * @returns The finding's `rows`, with no reason (`notCounted: null`).
 */
export function countedRows(
  question: ReadyQuestion,
  counts: { count: number; tableRows: number; values: number | null }
): FindingRows {
  return {
    counted: question.counted,
    count: counts.count,
    tableRows: counts.tableRows,
    values: counts.values,
    nameInTarget: question.nameInTarget,
    query: counts.count > 0 ? rowsQuery(question) : null,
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
