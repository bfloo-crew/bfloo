// The shape of a question about the rows of the target: what one finding asks to have counted,
// under the names the target has (as of 2026-12-10)

import type { TableName } from '../diff/types.ts';

// What every question holds, whatever it counts
interface QuestionAbout {
  /**
   * The finding's place among the findings it was made from (`questionsOf`'s `findings`), which is
   * its place in the record's findings: the answer is given back by it (`gateRecordOf`'s `rows`).
   */
  finding: number;
  /**
   * The table by the schema and name the target has, which are the earlier ones when the change
   * renames or moves it: the names of the deployed commit's migrations, not the head's.
   */
  table: TableName;
  /**
   * The target's full name of what is counted (`public.orders.shipped` for a column,
   * `public.orders` for a table), set only when the change renames or moves it, since the finding
   * names it as it is after the change; `null` when both sides call it the same.
   */
  nameInTarget: string | null;
}

/** The question of a finding about NULLs: how many rows hold NULL in a column. */
export interface NullQuestion extends QuestionAbout {
  /** What is counted: the rows that hold NULL in `column`. */
  counted: 'null';
  /** The column by the name the target has, which is the earlier one when the change renames it. */
  column: string;
}

/**
 * The question of a finding about a column the change adds as `NOT NULL` with nothing to fill it:
 * how many rows the table has, as each one would hold NULL.
 */
export interface AllQuestion extends QuestionAbout {
  /** What is counted: every row of `table`. */
  counted: 'all';
  /** No column: the column is new, so the target has none of that name. */
  column: null;
}

/**
 * What one finding asks of the target: the rows to count, told by `counted`, and where, under the
 * names the target has. Plain data, made by `questionsOf` before anything connects, and read by
 * `tableScanSql` and `rowsQuery`.
 */
export type RowQuestion = NullQuestion | AllQuestion;
