// What one question came to, and how a scan's row becomes it: the finding's `rows`, with the words
// and the leaf of a count that was not made, and the sums over a partitioned table's partitions
// (as of 2026-12-12), and the rows a check or a foreign key refuses, whose scan answers by the
// count of its own column (as of 2026-12-12), and the rows a narrower type would change without
// failing, read from the column beside the one of the rows that fail (as of 2026-12-20). Pure:
// nothing here connects. Split out of the count,
// whose scans and whose sums over leaves (`leaf-sum.ts`) both make answers

import type { Words } from '@bfloo/words';

import type { FindingRows } from '../review/types.ts';
import { COUNT_COLUMN, TABLE_ROWS_COLUMN } from './constants.ts';
import { countedRows, notCountedRows } from './finding-rows.ts';
import { canChange } from './fitting-sql.ts';
import type { NotCounted } from './not-counted.ts';
import { answerColumn, changedColumn } from './sql.ts';
import { nameOfTable } from './table-name.ts';
import type {
  GroupedQuestion,
  LabelCount,
  LeafQuestion,
  ReadyForeignKeyQuestion,
  ReferencedTable,
  RowQuestion
} from './types.ts';

/**
 * What one question came to: the finding's `rows`, for a count that failed or names what it lacks
 * its words, for a count not made because of one leaf of its table, that leaf's name, and for the
 * sum over a partitioned table's partitions (as of 2026-12-12), or over a plain table's local
 * tables for a check, how many were summed.
 */
export interface Answer {
  /** What the finding's `rows` is in the record. */
  rows: FindingRows;
  /** The words of a count that failed or names what it lacks, for the text. */
  problem?: Words;
  /** The leaf the count was not made because of, as `schema.table`. */
  leaf?: string;
  /**
   * How many partitions the sum of a partitioned table's drop, or of a check on one, was over
   * (`CountedRows`).
   */
  partitions?: number;
  /**
   * How many local tables the sum of a check on a plain table with a foreign child was over, the
   * table's own among them (`CountedRows`).
   */
  tables?: number;
  /**
   * The table a counted foreign key points at, as `schema.table` by the name the target has (the
   * head's for a table the change adds), and whether the change adds it (`CountedRows`, as of
   * 2026-12-12): what the words of the line name.
   */
  referenced?: ReferencedTable;
  /**
   * What the line of a counted label needs besides the record's numbers (as of 2026-12-18): each
   * column read with its own count, or that no column holds the type (`CountedRows`).
   */
  label?: LabelCount;
}

/**
 * Makes the answer of a question that was not counted: its reason, and its words and the leaf it
 * was owed to when it has some.
 *
 * @param question - What was asked.
 * @param why - Why there is no number (`NotCounted`).
 * @returns The answer, with no number.
 */
export function unanswered(question: RowQuestion, why: NotCounted): Answer {
  const rows = notCountedRows(question, why.reason);
  return {
    rows,
    ...(why.problem === undefined ? {} : { problem: why.problem }),
    ...(why.leaf === undefined ? {} : { leaf: why.leaf })
  };
}

/**
 * Reads a count the server gave as a number, or as the text of a whole number (`bigint` and
 * `numeric`, which `pg` gives as text), when it is one the record can hold exactly.
 *
 * @param value - A value of a scan's row.
 * @returns The number, or `undefined` for anything else.
 */
export function numberOf(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0
    ? number
    : undefined;
}

/**
 * Makes the answer of a count whose row holds no number the record can hold: failed, saying so.
 *
 * @param question - What was asked.
 * @returns The answer: no number, the reason `failed`, and its words.
 */
export function notANumber(question: RowQuestion): Answer {
  return {
    rows: notCountedRows(question, 'failed'),
    problem: ["the server's answer was not a count the record can hold"]
  };
}

// The count a scan's row holds for a question, given the table's rows in it: those of the table
// for a count of every row, the check's own column (`COUNT_COLUMN`) for a check, and the
// question's own column (`answerColumn`) for any other
function countOf(
  question: LeafQuestion,
  row: Record<string, unknown> | undefined,
  tableRows: number | undefined
): number | undefined {
  if (question.counted === 'all') return tableRows;
  if (question.counted === 'failing_check') return numberOf(row?.[COUNT_COLUMN]);
  return numberOf(row?.[answerColumn(question)]);
}

// The rows a scan's row says a narrower type changes without failing on them, as of 2026-12-20:
// the question's `_changed` column (`changedColumn`) where the pair can change a value, 0 where it
// cannot (the scan has no such column then), and `null` for any other kind of question, which has
// no such count. `undefined` for a column the row lacks or holds as no number the record can hold
function changedOf(
  question: LeafQuestion,
  row: Record<string, unknown> | undefined
): number | null | undefined {
  if (question.counted !== 'not_fitting') return null;
  if (!canChange(question.narrowing)) return 0;
  return numberOf(row?.[changedColumn(question)]);
}

/**
 * Reads the numbers a table's scan gave for a question: its count and the table's rows (the same
 * for a count of every row), and for a narrower type (as of 2026-12-20) the rows it changes
 * without failing on them.
 *
 * @param question - A question about the table that was scanned.
 * @param row - The row the scan gave, if any.
 * @returns The numbers, `changed` being `null` for any question but one about a narrower type, and
 * 0 for a pair that changes no value; or `undefined` when the row holds no number the record can
 * hold, a column asked for that is missing included.
 */
export function numbersOf(
  question: LeafQuestion,
  row: Record<string, unknown> | undefined
): { count: number; tableRows: number; changed: number | null } | undefined {
  const tableRows = numberOf(row?.[TABLE_ROWS_COLUMN]);
  const count = countOf(question, row, tableRows);
  const changed = changedOf(question, row);
  if (tableRows === undefined || count === undefined || changed === undefined) return undefined;
  return { count, tableRows, changed };
}

/**
 * Makes the answer of a question from the row its table's scan gave.
 *
 * @param question - A question about the table that was scanned.
 * @param row - The row the scan gave, if any.
 * @returns Its count and the table's rows, with the query to copy; or a count that failed when the
 * row holds no number the record can hold.
 */
export function answerOf(question: LeafQuestion, row: Record<string, unknown> | undefined): Answer {
  const numbers = numbersOf(question, row);
  if (numbers === undefined) return notANumber(question);
  return { rows: countedRows(question, { ...numbers, values: null }, true) };
}

/**
 * Makes the answer of a question about duplicates from the row its scan gave.
 *
 * @param question - A question about a key, with its places as the target groups them.
 * @param row - The row the scan gave, if any.
 * @returns The table's rows, the values held by more than one row and the rows that hold them; or
 * a count that failed when the row holds no number the record can hold.
 */
export function duplicateAnswerOf(
  question: GroupedQuestion,
  row: Record<string, unknown> | undefined
): Answer {
  const tableRows = numberOf(row?.[TABLE_ROWS_COLUMN]);
  const values = numberOf(row?.values);
  const count = numberOf(row?.count);
  if (tableRows === undefined || values === undefined || count === undefined) {
    return notANumber(question);
  }
  return { rows: countedRows(question, { count, tableRows, values, changed: null }, true) };
}

/**
 * Makes the answer of a question about a foreign key from the row its scan gave (as of 2026-12-12).
 *
 * @param question - A question about a foreign key, ready to be counted.
 * @param row - The row the scan gave, if any.
 * @returns The rows whose key matches no referenced row (those that have a key, for a table the
 * change adds) and the table's rows, with the query to copy, and the table the key points at; or a
 * count that failed when the row holds no number the record can hold.
 */
export function orphanAnswerOf(
  question: ReadyForeignKeyQuestion,
  row: Record<string, unknown> | undefined
): Answer {
  const tableRows = numberOf(row?.[TABLE_ROWS_COLUMN]);
  const count = numberOf(row?.[COUNT_COLUMN]);
  if (tableRows === undefined || count === undefined) return notANumber(question);
  const { referenced } = question;
  return {
    rows: countedRows(question, { count, tableRows, values: null, changed: null }, true),
    referenced: { table: nameOfTable(referenced.table), added: referenced.added }
  };
}
