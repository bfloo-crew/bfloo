// The shape of a question about the rows of the target: what one finding asks to have counted,
// under the names the target has (as of 2026-12-10), and a question about duplicates once the
// target has said how its keys are grouped (as of 2026-12-11)

import type { Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import type { NamedIdentity } from '../snapshot/types.ts';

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
   * `public.orders` for a table and for a key's table), set only when the change renames or moves
   * it, since the finding names it as it is after the change; `null` when both sides call it the
   * same.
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
 * One column of a unique key, as a count of its duplicates reads it (as of 2026-12-11): its name on
 * the target, and the operator class and collation the key compares it with, named as the head's
 * snapshot names them (`Snapshot.identities`), for the target to find by name
 * (`sameOnTargetSql`).
 */
export interface KeyColumn {
  /** The column by the name the target has, which is the earlier one when the change renames it. */
  column: string;
  /** The key column's operator class (`indclass`): a btree class, by its owner and name. */
  operatorClass: NamedIdentity;
  /**
   * The key column's collation (`indcollation`), by its owner and name; `null` for a column whose
   * type has none.
   */
  collation: NamedIdentity | null;
}

/**
 * Why a question about duplicates is not asked of the target at all, found before anything
 * connects (as of 2026-12-11): a key column the change adds, which the target lacks or holds as
 * another column (`new_column`), or a key column the change gives another type or generation
 * expression, an operator class or collation the head's snapshot could not name, or a key whose
 * trees it could not read (`not_same`). `problem` is the words of the line, after `not counted:`.
 */
export interface Unasked {
  /** The reason the record gives. */
  reason: 'new_column' | 'not_same';
  /** What it is, in words for the text: it opens with a lower case letter or a marked name. */
  problem: Words;
}

/**
 * The question of a finding about a unique key the change adds (`unique-index-added`, or
 * `constraint-added` of a unique key or a primary key): how many rows share a value of the key
 * with another row, and how many values they share (as of 2026-12-11). A key over plain columns
 * only, with no condition: one over an expression or with a `WHERE` condition asks nothing yet.
 */
export interface DuplicateQuestion extends QuestionAbout {
  /** What is counted: the rows whose key value another row holds too. */
  counted: 'duplicate';
  /** The index's or the constraint's name, as the finding names it: the line's label. */
  key: string;
  /** The key's columns in key order; empty when the question is `unasked`. */
  columns: KeyColumn[];
  /**
   * Whether the key counts NULLs as equal (`NULLS NOT DISTINCT`), so a row with a NULL key is one
   * value like any other; else such a row is never a duplicate.
   */
  nullsNotDistinct: boolean;
  /** Why the question is not asked of the target at all; `null` when it is asked. */
  unasked: Unasked | null;
}

/**
 * What one finding asks of the target: the rows to count, told by `counted`, and where, under the
 * names the target has. Plain data, made by `questionsOf` before anything connects, and read by
 * `rightsSql`, `sameOnTargetSql`, the scans' SQL and `rowsQuery`.
 */
export type RowQuestion = NullQuestion | AllQuestion | DuplicateQuestion;

/**
 * A key column as the count groups it on the target, from what the target answered of its
 * operator class and collation (`sameOnTargetOf`, as of 2026-12-11), each written as SQL takes
 * it.
 */
export interface GroupedKey {
  /** The column by the name the target has. */
  column: string;
  /**
   * The operator class's input type as the target prints it under the path `pg_catalog, pg_temp`
   * (`format_type`: `text`, `public.citext`), which the column is cast to so the grouping uses
   * the class's equality; `null` for a polymorphic input type (`anyarray`, `anyenum`), which is
   * no cast and whose default class is the column's own type's.
   */
  inputType: string | null;
  /**
   * The collation, qualified and quoted (`pg_catalog."default"`, `public.ci`); `null` for a column
   * whose type has none.
   */
  collation: string | null;
}

/** A question about duplicates the target can answer, with each key column as it is grouped. */
export interface GroupedQuestion extends DuplicateQuestion {
  /** The key's columns in key order, as the count groups them. */
  grouped: GroupedKey[];
}

/**
 * A question ready to be counted (as of 2026-12-11): a question of NULLs or of every row as it is
 * made, or one about duplicates once the target has said how its keys are grouped.
 */
export type ReadyQuestion = NullQuestion | AllQuestion | GroupedQuestion;
