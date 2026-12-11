// The count of the rows the questions ask of the target: one session of two connections that gives
// way to the target's other sessions, what the role may read asked first, then how the target
// compares each unique key (as of 2026-12-11), then one scan for each table and one for each key,
// the smallest table first, all inside one time budget. A table with a foreign partition or child
// is counted over its local tables, one scan each, summed, so no foreign table is ever read (as of
// 2026-12-11). Everything it cannot count is told by its reason, never thrown, and a count never
// ends the run (as of 2026-12-10)

import { MAX_STATEMENT_TIMEOUT } from '@bfloo/database/connection/constants';
import type { Settings } from '@bfloo/database/connection/settings';
import {
  openWatchedSession,
  type ReadLimits,
  type WatchedSession
} from '@bfloo/database/connection/watched';
import type { Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import type { FindingRows } from '../review/types.ts';
import { ROWS_LOCK_TIMEOUT_MILLIS, TABLE_ROWS_COLUMN, WATCH_INTERVAL_MILLIS } from './constants.ts';
import { countedRows, notCountedRows } from './finding-rows.ts';
import { type Leaf, readLeaves } from './leaves.ts';
import {
  ANSWER_NOT_UNDERSTOOD,
  type NotCounted,
  notCountedByEvaluationOf,
  notCountedOf,
  type Unanswered
} from './not-counted.ts';
import { readRights } from './rights.ts';
import { readSameOnTarget } from './same-on-target.ts';
import { answerColumn, duplicateScanSql, tableScanSql } from './sql.ts';
import type {
  AllQuestion,
  DuplicateQuestion,
  Evaluating,
  GroupedQuestion,
  NullQuestion,
  ReadyQuestion,
  RowQuestion
} from './types.ts';

/**
 * What a count made of the questions it was given.
 *
 * `rows` has an entry for every question, by its finding: the count, or the reason there is none.
 * `problems` has one for each of those that `failed`, and for each of those not counted for a
 * reason that names something (`new_column`, `renamed`, `not_same`, `operator_class`, and
 * `no_read_right` for a function the role may not run, as of 2026-12-11), by its finding: what
 * went wrong, the server's phrase or the gate's own (a table the target lacks, a column new in the
 * change), in words for the text (it opens with a lower case
 * letter or a marked name and has no full stop). A phrase is never in the record, whose reason is
 * the code alone, and a count that was not made for another reason has none. A key that evaluates
 * an expression or a condition on each row never has the server's phrase, which can quote a row's
 * value: its words name the error by its SQLSTATE.
 *
 * `leafNames` has one for each question counted leaf by leaf (its table has a foreign partition or
 * child, as of 2026-12-11) that was not counted because of one of the leaves: the leaf's name
 * (`public.fp1`), which the text puts before the reason, whatever the reason is. It is the one
 * way the leaf is told: the words of `problems` are the reason's own and never name it.
 */
export interface CountedRows {
  /** What each finding's `rows` is in the record, by the finding's place among the findings. */
  rows: ReadonlyMap<number, FindingRows>;
  /** The words for each finding whose count failed or names what it lacks, by its place. */
  problems: ReadonlyMap<number, Words>;
  /** The leaf each finding's missing count was owed to, by its place, as `schema.table`. */
  leafNames: ReadonlyMap<number, string>;
}

/** What a count is given, and what a spec may replace. */
export interface CountInput {
  /** How the target is reached: the one database the findings were made against. */
  settings: Settings;
  /**
   * The environment whose database is the target, which the words of a key the target compares
   * otherwise name (`production has no public.ci`, as of 2026-12-11).
   */
  environment: string;
  /** What to count (`questionsOf`), under the names the target has; none gives an empty answer. */
  questions: readonly RowQuestion[];
  /**
   * The seconds all the counts together may take, as `--rows-time-limit` gives them: from the
   * moment the count starts, connecting and reading what the role may read included. A whole
   * number from 1 up.
   */
  limitSeconds: number;
  /**
   * Reads the clock in milliseconds, for the budget only (`performance.now()` when left out); a
   * spec gives its own, which only moves when it says.
   */
  now?: () => number;
  /**
   * Opens the session the counts run in (`openWatchedSession` when left out); a spec gives one it
   * controls.
   */
  open?: typeof openWatchedSession;
}

// What one question came to: the finding's `rows`, for a count that failed or names what it lacks
// its words, and for a count not made because of one leaf of its table, that leaf's name
interface Answer {
  rows: FindingRows;
  problem?: Words;
  leaf?: string;
}

// A question that may be counted, with what its scans need of it: the table's estimated rows, and
// for a key whether it covers the table's own rows only; for a question of NULLs or of every row
// whose table has a foreign descendant, its local tables, each read for it apart
interface Readable {
  question: RowQuestion;
  tuples: number | null;
  ownRowsOnly: boolean;
  leaves?: readonly Leaf[];
}

/**
 * A question ready to be scanned (as of 2026-12-11): the question as it is counted, its table's
 * estimated rows (`pg_class.reltuples`, `null` where the server has none), and, for a question of
 * NULLs or of every row whose table has a foreign partition or child, the local tables it is
 * counted over, which are read instead of the table (`Leaf`, ready to be read: the role may read
 * each).
 */
export interface ToScan {
  /** The question, ready to be counted. */
  question: ReadyQuestion;
  /** The table's estimated rows; `null` for none. */
  tuples: number | null;
  /** The local tables to read, with their own estimates; left out to read the table itself. */
  leaves?: readonly Leaf[];
}

/**
 * One read of the target's rows, with its table's estimated size (`pg_class.reltuples`, `null`
 * where the server has no estimate), which orders the reads (as of 2026-12-11).
 *
 * | `kind`        | Reads                                                                  |
 * | ------------- | ---------------------------------------------------------------------- |
 * | `'table'`     | a table once, for all its questions of NULLs and rows (`tableScanSql`) |
 * | `'duplicate'` | a table grouped by one unique key (`duplicateScanSql`)                 |
 */
export type Scan =
  | {
      /** A scan of a table for its NULLs and rows. */
      kind: 'table';
      /** The table, by the names the target has. */
      table: TableName;
      /**
       * Whether it reads the table's own rows only (`FROM ONLY`): the table is a leaf of a
       * question counted leaf by leaf, whose answers are summed (as of 2026-12-11). Through the
       * table, partitions and children included, when `false`.
       */
      only: boolean;
      /** The questions about it, in their order. */
      questions: (NullQuestion | AllQuestion)[];
      /** The table's estimated rows; `null` for none. */
      tuples: number | null;
    }
  | {
      /** A count of the duplicates of one key. */
      kind: 'duplicate';
      /** The key's table, by the names the target has. */
      table: TableName;
      /** The question, with its key as the target groups it. */
      question: GroupedQuestion;
      /** The table's estimated rows; `null` for none. */
      tuples: number | null;
    };

// An answer for a question that was not counted: its reason, and its words and the leaf it was
// owed to when it has some
function unanswered(question: RowQuestion, why: NotCounted): Answer {
  const rows = notCountedRows(question, why.reason);
  return {
    rows,
    ...(why.problem === undefined ? {} : { problem: why.problem }),
    ...(why.leaf === undefined ? {} : { leaf: why.leaf })
  };
}

// A table as a person reads its name: `schema.table`
function nameOfTable({ namespace, name }: TableName): string {
  return `${namespace}.${name}`;
}

// What a read that gave no rows says, once the budget is known: a statement cancelled (`57014`)
// while the budget still had time was not ended by its limit, which is set to the time left and so
// ends it only once none is, but by another session's cancel, which the count tells as no time
// limit of its own. A scan of a key that evaluates an expression or a condition on each row
// (`evaluating`, which says which) never carries the server's own words, as an error on a row can
// quote its value (`notCountedByEvaluationOf`, as of 2026-12-11)
function readNotCounted(read: Unanswered, left: number, evaluating?: Evaluating): NotCounted {
  const why =
    evaluating === undefined ? notCountedOf(read) : notCountedByEvaluationOf(read, evaluating);
  return why.reason === 'time_limit' && left > 0
    ? { reason: 'failed', problem: ['another session cancelled the count'], over: false }
    : why;
}

// What the scan of a key evaluates on each row of the table, which the words of an error name: its
// expressions, its condition or both; undefined for a key of plain columns with no condition, whose
// scan evaluates no expression
function evaluatingOf(question: GroupedQuestion): Evaluating | undefined {
  const expressions = question.columns.some(({ source }) => source.kind === 'expression');
  const condition = question.predicate !== null;
  if (expressions && condition) return 'expression or condition';
  if (expressions) return 'expression';
  return condition ? 'condition' : undefined;
}

// A table as one key: its schema and its name as a JSON list, so no two tables share one
function tableKey({ namespace, name }: TableName): string {
  return JSON.stringify([namespace, name]);
}

/**
 * Makes the limits of the next read from the time the budget has left: the statement may take what
 * is left, rounded up to a whole millisecond (at least 1, and at most what PostgreSQL takes), and
 * may wait for a lock only `ROWS_LOCK_TIMEOUT_MILLIS`, whatever time is left, as a count that waits
 * for a lock holds up every query that comes after it. It is rounded up so that a statement that
 * runs out of time does so at the budget's end or after it, never a fraction of a millisecond
 * before it, which would leave the budget with a sliver that the next read would be started on.
 *
 * @param leftMillis - The time left, in milliseconds; may be a fraction, and below 1 or negative
 * once it is spent.
 * @returns The limits, whole numbers of milliseconds.
 */
export function limitsOf(leftMillis: number): ReadLimits {
  return {
    statementMillis: Math.min(Math.max(1, Math.ceil(leftMillis)), MAX_STATEMENT_TIMEOUT),
    lockMillis: ROWS_LOCK_TIMEOUT_MILLIS
  };
}

/**
 * Chooses the scans and their order: one for each table, holding all its questions of NULLs and
 * rows, and one for each question about duplicates, as a grouping by one key shares no pass with
 * another (as of 2026-12-11); the smallest table first (by the server's estimate of its rows), so
 * that more of the counts finish inside the budget. A table with no estimate goes after every table
 * that has one, as it may be the largest; scans of the same size keep the order of their first
 * question.
 *
 * A question with `leaves` (as of 2026-12-11) is not scanned through its table but at each leaf,
 * `FROM ONLY` it, with the leaf's own estimate, and the questions that share a leaf share its scan;
 * a table scanned through itself and the same table scanned as a leaf are two scans.
 *
 * @param readable - The questions that may be counted (`ToScan`).
 * @returns The scans, in the order to run them.
 */
export function scansOf(readable: readonly ToScan[]): Scan[] {
  // 1. The questions of each table together, in the order the tables first appear, and each
  // question about duplicates as a scan of its own
  const scans: Scan[] = [];
  const byTable = new Map<string, Scan & { kind: 'table' }>();
  // Adds a question to the scan of a table, made the first time the table is read
  const scanTable = (
    table: TableName,
    only: boolean,
    question: NullQuestion | AllQuestion,
    tuples: number | null
  ) => {
    const key = `${only ? 'only' : 'through'}:${tableKey(table)}`;
    const scan = byTable.get(key);
    if (scan === undefined) {
      const made: Scan & { kind: 'table' } = {
        kind: 'table',
        table,
        only,
        questions: [question],
        tuples
      };
      byTable.set(key, made);
      scans.push(made);
    } else {
      scan.questions.push(question);
    }
  };
  for (const { question, tuples, leaves } of readable) {
    if (question.counted === 'duplicate') {
      scans.push({ kind: 'duplicate', table: question.table, question, tuples });
    } else if (leaves === undefined) {
      scanTable(question.table, false, question, tuples);
    } else {
      for (const leaf of leaves) scanTable(leaf.table, true, question, leaf.tuples);
    }
  }

  // 2. The smallest first, those with no estimate last; the sort keeps the order of equals
  return scans.sort((first, second) => {
    if (first.tuples === second.tuples) return 0;
    if (first.tuples === null) return 1;
    if (second.tuples === null) return -1;
    return first.tuples - second.tuples;
  });
}

// A count the server gave as a number, or as the text of a whole number (`bigint` and `numeric`,
// which `pg` gives as text), when it is one the record can hold exactly; undefined for anything
// else
function numberOf(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0
    ? number
    : undefined;
}

// What a count comes to when the row holds no number the record can hold: failed, saying so
function notANumber(question: RowQuestion): Answer {
  return {
    rows: notCountedRows(question, 'failed'),
    problem: ["the server's answer was not a count the record can hold"]
  };
}

// The numbers a table's scan gave for a question: its count and the table's rows (the same for a
// count of every row), or undefined when the row holds no number the record can hold
function numbersOf(
  question: NullQuestion | AllQuestion,
  row: Record<string, unknown> | undefined
): { count: number; tableRows: number } | undefined {
  const tableRows = numberOf(row?.[TABLE_ROWS_COLUMN]);
  const count = question.counted === 'all' ? tableRows : numberOf(row?.[answerColumn(question)]);
  return tableRows === undefined || count === undefined ? undefined : { count, tableRows };
}

// What a question comes to from the row its table's scan gave: its count and the table's rows, or a
// count that failed when the row holds no number the record can hold
function answerOf(
  question: NullQuestion | AllQuestion,
  row: Record<string, unknown> | undefined
): Answer {
  const numbers = numbersOf(question, row);
  if (numbers === undefined) return notANumber(question);
  return { rows: countedRows(question, { ...numbers, values: null }) };
}

// What a question about duplicates comes to from the row its scan gave: the table's rows, the
// values held by more than one row and the rows that hold them
function duplicateAnswerOf(
  question: GroupedQuestion,
  row: Record<string, unknown> | undefined
): Answer {
  const tableRows = numberOf(row?.[TABLE_ROWS_COLUMN]);
  const values = numberOf(row?.values);
  const count = numberOf(row?.count);
  if (tableRows === undefined || values === undefined || count === undefined) {
    return notANumber(question);
  }
  return { rows: countedRows(question, { count, tableRows, values }) };
}

// The questions about duplicates among those the role may read, made ready by how the target
// compares their keys; each the target cannot follow, or whose read gave no rows, gets its
// answer. The others are ready as they are
async function readyQuestions(
  session: WatchedSession,
  readable: readonly Readable[],
  context: {
    left: () => number;
    environment: string;
    give: (question: RowQuestion, why: NotCounted) => void;
  }
): Promise<ToScan[]> {
  // 1. The questions about duplicates, asked of the target at once, with the time there is
  const ready: ToScan[] = [];
  const keys: { question: DuplicateQuestion; tuples: number | null; ownRowsOnly: boolean }[] = [];
  for (const { question, tuples, ownRowsOnly, leaves } of readable) {
    if (question.counted === 'duplicate') {
      keys.push({ question, tuples, ownRowsOnly });
    } else {
      ready.push(leaves === undefined ? { question, tuples } : { question, tuples, leaves });
    }
  }
  if (keys.length === 0) return ready;
  if (context.left() <= 0) {
    for (const { question } of keys) context.give(question, { reason: 'time_limit', over: false });
    return ready;
  }
  const asked = await readSameOnTarget(
    session,
    keys.map(({ question }) => question),
    limitsOf(context.left()),
    context.environment
  );

  // 2. Each by what the target answered: a read that gave no rows is each one's reason, a key it
  // compares otherwise is not counted, and the rest are grouped as it said
  for (const { question, tuples, ownRowsOnly } of keys) {
    const same = 'same' in asked ? asked.same.get(question.finding) : undefined;
    if ('unanswered' in asked) {
      context.give(question, readNotCounted(asked.unanswered, context.left()));
    } else if (same === undefined || same.found === 'failed') {
      const problem = same?.problem ?? ['no answer was given of how the key is compared'];
      context.give(question, { reason: 'failed', problem, over: false });
    } else if (same.found === 'differs') {
      context.give(question, { reason: same.reason, problem: same.problem, over: false });
    } else {
      ready.push({ question: { ...question, grouped: same.grouped, ownRowsOnly }, tuples });
    }
  }
  return ready;
}

// Adds what the scan of one leaf gave to the sums of a question counted leaf by leaf, and, once the
// last of its leaves is read, gives its answer, the sums, with no query to copy, as one through the
// table would read the foreign table; a row with no number the record can hold, or a sum that is
// no longer one the record can hold exactly, is its answer at once, naming the leaf (as of
// 2026-12-11)
function addLeaf(
  answers: Map<number, Answer>,
  question: NullQuestion | AllQuestion,
  sum: { count: number; tableRows: number; left: number },
  read: { row: Record<string, unknown> | undefined; leaf: string | undefined }
): void {
  // 1. A leaf whose row is no number, or whose number makes a sum the record cannot hold exactly,
  // ends the question's count
  const numbers = numbersOf(question, read.row);
  const count = sum.count + (numbers?.count ?? 0);
  const tableRows = sum.tableRows + (numbers?.tableRows ?? 0);
  if (numbers === undefined || !Number.isSafeInteger(count) || !Number.isSafeInteger(tableRows)) {
    const failed = notANumber(question);
    answers.set(
      question.finding,
      read.leaf === undefined ? failed : { ...failed, leaf: read.leaf }
    );
    return;
  }

  // 2. The sums, and the answer when no leaf is left to read
  sum.count = count;
  sum.tableRows = tableRows;
  sum.left -= 1;
  if (sum.left === 0) {
    const counts = { count, tableRows, values: null };
    answers.set(question.finding, { rows: countedRows(question, counts, false) });
  }
}

// The questions of NULLs and of every row whose table has a foreign partition or child, made ready
// by the leaves the role may read: the local tables each is counted over (as of 2026-12-11). A
// leaf the role may not read, or an answer that is not understood, is the question's answer (the
// first leaf the role may not read, by the query's order); a question whose partitions and children
// are all foreign has no row to count, so it is counted as none of none, as a foreign table's rows
// are never the migration's to check. The others are ready as they are
async function leafQuestions(
  session: WatchedSession,
  summed: readonly { question: NullQuestion | AllQuestion; tuples: number | null }[],
  context: {
    left: () => number;
    give: (question: RowQuestion, why: NotCounted) => void;
    settle: (question: RowQuestion, answer: Answer) => void;
  }
): Promise<Readable[]> {
  // 1. The leaves of every such question asked of the target at once, with the time there is
  if (summed.length === 0) return [];
  if (context.left() <= 0) {
    for (const { question } of summed) {
      context.give(question, { reason: 'time_limit', over: false });
    }
    return [];
  }
  const asked = await readLeaves(
    session,
    summed.map(({ question }) => question),
    limitsOf(context.left())
  );
  if ('unanswered' in asked) {
    for (const { question } of summed) {
      context.give(question, readNotCounted(asked.unanswered, context.left()));
    }
    return [];
  }

  // 2. Each question by its leaves: an answer not understood fails it, a leaf the role may not read
  // withholds it, no leaf at all counts none, and the rest are read leaf by leaf
  const ready: Readable[] = [];
  for (const { question, tuples } of summed) {
    const found = asked.leaves.get(question.finding);
    if (found === undefined || found.found === 'failed') {
      const problem = found?.problem ?? ANSWER_NOT_UNDERSTOOD;
      context.give(question, { reason: 'failed', problem, over: false });
      continue;
    }
    const withheld = found.leaves.find((leaf) => leaf.withheld !== null);
    if (withheld !== undefined && withheld.withheld !== null) {
      const leaf = nameOfTable(withheld.table);
      context.give(question, { reason: withheld.withheld, leaf, over: false });
    } else if (found.leaves.length === 0) {
      const counts = { count: 0, tableRows: 0, values: null };
      context.settle(question, { rows: countedRows(question, counts) });
    } else {
      ready.push({ question, tuples, ownRowsOnly: false, leaves: found.leaves });
    }
  }
  return ready;
}

// Counts everything the questions ask in a session that is open, inside the budget: what the role
// may read, how the target compares each key, then each scan; an answer for every question
async function countIn(
  session: WatchedSession,
  questions: readonly RowQuestion[],
  budget: { left: () => number; environment: string }
): Promise<Map<number, Answer>> {
  const answers = new Map<number, Answer>();
  // Gives each of some questions the same answer: their reason, and its words if any
  const give = (given: readonly RowQuestion[], why: NotCounted) => {
    for (const question of given) answers.set(question.finding, unanswered(question, why));
  };

  // 1. What the role may read, asked first, with the time there is; no time is no count at all
  const spent: NotCounted = { reason: 'time_limit', over: false };
  if (budget.left() <= 0) {
    give(questions, spent);
    return answers;
  }
  const asked = await readRights(session, questions, limitsOf(budget.left()));
  if ('unanswered' in asked) {
    give(questions, readNotCounted(asked.unanswered, budget.left()));
    return answers;
  }

  // 2. Each question by what the role may do: a table or column the target lacks fails, a right it
  // lacks or row security withholds the count, a key on a partitioned table with a foreign
  // partition cannot be made (`foreign_partition`), a question of NULLs or of every row on a table
  // with a foreign descendant is counted over its local tables, and the rest may be counted
  const readable: Readable[] = [];
  const summed: { question: NullQuestion | AllQuestion; tuples: number | null }[] = [];
  for (const question of questions) {
    const right = asked.rights.get(question.finding);
    if (right === undefined || right.found === 'failed') {
      const problem = right?.problem ?? ['no answer was given of what the role may read'];
      give([question], { reason: 'failed', problem, over: false });
    } else if (right.found === 'withheld') {
      give([question], { reason: right.notCounted, over: false });
    } else if (question.counted === 'duplicate') {
      if (right.relkind === 'p' && right.foreignBelow) {
        give([question], { reason: 'foreign_partition', over: false });
      } else {
        readable.push({ question, tuples: right.tuples, ownRowsOnly: right.relkind === 'r' });
      }
    } else if (right.foreignBelow) {
      summed.push({ question, tuples: right.tuples });
    } else {
      readable.push({ question, tuples: right.tuples, ownRowsOnly: false });
    }
  }

  // 3. The local tables of each question on a table with a foreign descendant, asked once for all,
  // with what the role may read of each
  const leafReadable = await leafQuestions(session, summed, {
    left: budget.left,
    give: (question, why) => give([question], why),
    settle: (question, answer) => answers.set(question.finding, answer)
  });

  // 4. How the target compares each key, asked once for all, which leaves the questions ready
  const ready = await readyQuestions(session, [...readable, ...leafReadable], {
    left: budget.left,
    environment: budget.environment,
    give: (question, why) => give([question], why)
  });

  // 5. One scan for each table, leaf and key, the smallest first, each with the time that is left.
  // When the time is spent the rest are not read; when a read ends the session (a connection
  // lost), neither are they, and each says what the server said. The leaves of a question are
  // summed as they come: a leaf that gives no number is the question's answer, and its other
  // leaves are not read for it
  const sums = new Map<number, { count: number; tableRows: number; left: number }>();
  for (const { question, leaves } of ready) {
    if (leaves !== undefined)
      sums.set(question.finding, { count: 0, tableRows: 0, left: leaves.length });
  }
  let over: NotCounted | undefined;
  for (const scan of scansOf(ready)) {
    // 5.1 The questions this scan still answers: those with no answer yet
    const open = (question: RowQuestion) => !answers.has(question.finding);
    const pending = scan.kind === 'table' ? scan.questions.filter(open) : [scan.question];
    if (pending.length === 0) continue;

    // 5.2 A scan of a leaf names it in whatever it fails with
    const leaf = scan.kind === 'table' && scan.only ? nameOfTable(scan.table) : undefined;
    const failure = (why: NotCounted): NotCounted => (leaf === undefined ? why : { ...why, leaf });
    if (over !== undefined) {
      give(pending, failure(over));
    } else if (budget.left() <= 0) {
      give(pending, failure(spent));
    } else {
      const sql =
        scan.kind === 'table'
          ? tableScanSql(scan.table, scan.questions.filter(open), scan.only)
          : duplicateScanSql(scan.question);
      const read = await session.read(sql, limitsOf(budget.left()));
      if (!('rows' in read)) {
        const evaluating = scan.kind === 'duplicate' ? evaluatingOf(scan.question) : undefined;
        const why = readNotCounted(read, budget.left(), evaluating);
        give(pending, failure(why));
        over = why.over ? why : undefined;
      } else if (scan.kind === 'table') {
        for (const question of scan.questions.filter(open)) {
          const sum = sums.get(question.finding);
          if (sum === undefined) {
            answers.set(question.finding, answerOf(question, read.rows[0]));
          } else {
            addLeaf(answers, question, sum, { row: read.rows[0], leaf });
          }
        }
      } else {
        answers.set(scan.question.finding, duplicateAnswerOf(scan.question, read.rows[0]));
      }
    }
  }
  return answers;
}

/**
 * Counts the rows the questions ask of the target, for the findings they came from, without ever
 * changing it or holding up another session on it.
 *
 * **The session.** One watched session (`openWatchedSession`): a connection that reads and a second
 * that watches it, and cancels the read the moment any session waits on it, so a count gives way to
 * a schema change and to every query queued behind it. It is closed on every path. A question
 * about duplicates that is `unasked` is answered with its reason before any of it, and when every
 * question is, nothing connects (as of 2026-12-11).
 *
 * **The order.** First one read of the catalog for everything the questions name: the tables and
 * columns the target has, what the role may read, whether row security would show the role only
 * some rows, the size of each table, what kind of table it is and whether a foreign table is among
 * its partitions or children (`readRights`). Then, for the questions of NULLs and of every row on a
 * table with a foreign descendant, one read of its local tables and what the role may read of each
 * (`readLeaves`). Then, when a question is about duplicates, one read of how the target compares
 * each key (`readSameOnTarget`). Then one scan for each table, all of its questions of NULLs and
 * rows in one pass (`tableScanSql`), and one for each key (`duplicateScanSql`), the smallest table
 * first (`scansOf`).
 *
 * **Which rows a scan reads** (as of 2026-12-11): a count never reads a foreign table, whose rows
 * live on a server the gate was never pointed at. A question of NULLs or of every row on a table
 * without a foreign descendant reads through the table, as before. On a table with one it is
 * counted over the table itself and its local descendants (every table of its `pg_inherits` tree
 * whose kind is a plain table), one scan `FROM ONLY` each, and the numbers are summed; a partitioned
 * table in the tree holds no row and is not read, and a foreign one never is. The role needs the
 * rights of each leaf, and a leaf it may not read, or whose scan gives no number, is the reason of
 * the whole question, named by `CountedRows.leafNames`; with no local leaf at all the question is
 * counted as 0 of 0 rows. A partition whose detach is pending is not a leaf, as PostgreSQL leaves
 * it out of the statement. A question about duplicates reads the rows its key covers: `FROM ONLY` a
 * plain table, whose unique key never covers its children, and through a partitioned table, which
 * is not counted (`foreign_partition`) when a foreign partition is at any depth below it, as the
 * key cannot be made. The table's own rights are asked as well as each leaf's. The choice between
 * reading through the table and table by table is made from a catalog read that holds no lock, so
 * a partition attached or detached before the scan can make one table's count off by that
 * partition's rows, and one dropped before it makes its scan fail, naming it (as of 2026-12-11).
 *
 * **The budget.** `limitSeconds` is the time for the whole count, from the moment it starts. Each
 * read may take what is left (`limitsOf`) and waits for a lock at most `ROWS_LOCK_TIMEOUT_MILLIS`;
 * the scans that are left when no time is, are `time_limit`.
 *
 * **What each question comes to,** by its finding, in `rows`:
 *
 * | Case                                                | `rows`                                                         |
 * | --------------------------------------------------- | -------------------------------------------------------------- |
 * | The scan answered                                   | the count and the table's rows, and the values for duplicates  |
 * | A column a key, expression or condition reads is new | `new_column`, with words in `problems`                        |
 * | An expression or condition reads a renamed column   | `renamed`, with words in `problems`                            |
 * | A key column the change gives another type          | `not_same`, with words in `problems`                           |
 * | A print's object the target lacks, or a name with other candidates | `not_same`, with words in `problems`           |
 * | A key's expression or condition fails on a row      | `failed`, with the SQLSTATE's words in `problems`, no value    |
 * | A class whose equality the count cannot follow      | `operator_class`, with words in `problems`                     |
 * | A key on a partitioned table with a foreign partition | `foreign_partition`                                          |
 * | The target lacks the table or a column              | `failed`, with words in `problems`                             |
 * | The role may not read it, or not use its schema     | `no_read_right`; for a leaf of the table, with its name in `leafNames` |
 * | The role may not run a function a key's expression calls | `no_read_right`, with words in `problems`                 |
 * | Row security shows the role only some rows          | `row_security`                                                 |
 * | The watcher cancelled the scan, as a session waited | `gave_way`                                                     |
 * | No lock within `ROWS_LOCK_TIMEOUT_MILLIS` (`55P03`) | `locked`                                                       |
 * | Past the time left (`57014`), or no time left       | `time_limit`                                                   |
 * | Cancelled (`57014`) while time was left: by another | `failed`, with words in `problems`                             |
 * | The replica cancelled the scan (`40001`)            | `replica_conflict`                                             |
 * | The reading connection opened, the second did not   | `no_watch`, for every question                                 |
 * | The reading connection did not open                 | `failed`, with words in `problems`                             |
 * | Any other failure                                   | `failed`, with words in `problems`                             |
 *
 * A count has its query only when it is above 0 and was made through its table: one counted leaf by
 * leaf has `query: null` whatever its count, as a query through the table would read the foreign
 * table (`countedRows`). It has the same reasons for each of its leaves (`row_security`,
 * `time_limit`, `gave_way`, `locked`, `replica_conflict`, `failed`), the first leaf not counted
 * deciding. A sum of the leaves that no number of the record can hold exactly is `failed`, naming
 * the leaf.
 *
 * A failure that has no code of the server's (a connection lost, a server that said nothing) ends
 * the session: the scans not yet read are `failed` with its words, and none is read after it.
 *
 * Every failure is a value; this never throws for what the target does.
 *
 * @param input - What the run has ({@link CountInput}).
 * @returns Each question's `rows`, the words for those that failed or name what they lack, and the
 * names of the leaves of those not counted because of one ({@link CountedRows}); empty maps when there is no
 * question, and then nothing connects.
 */
export async function countRows(input: CountInput): Promise<CountedRows> {
  // 1. Nothing asked, nothing opened; a question not asked of the target has its answer already
  const settled = new Map<number, Answer>();
  const questions: RowQuestion[] = [];
  for (const question of input.questions) {
    if (question.counted === 'duplicate' && question.unasked !== null) {
      settled.set(question.finding, unanswered(question, { ...question.unasked, over: false }));
    } else {
      questions.push(question);
    }
  }
  if (questions.length === 0) return resultOf(input.questions, settled);

  // 2. The budget: the time all the counts may take, from now
  const now = input.now ?? (() => performance.now());
  const deadline = now() + input.limitSeconds * 1000;
  const budget = { left: () => deadline - now(), environment: input.environment };

  // 3. The session, or why there is none: a second connection that could not be made means no count
  // at all, as a count that nothing watches could hold up a schema change; a first that could not
  // says why
  const opened = await (input.open ?? openWatchedSession)(input.settings, {
    watchEveryMillis: WATCH_INTERVAL_MILLIS
  });
  if ('problem' in opened) {
    const why: NotCounted =
      opened.connection === 'watch'
        ? { reason: 'no_watch', over: true }
        : { reason: 'failed', problem: opened.problem.what, over: true };
    for (const question of questions) settled.set(question.finding, unanswered(question, why));
    return resultOf(input.questions, settled);
  }

  // 4. The counts, and the session closed whatever they did
  try {
    const answers = await countIn(opened.session, questions, budget);
    return resultOf(input.questions, new Map([...settled, ...answers]));
  } finally {
    await opened.session.close();
  }
}

// The three maps a count gives, from each question's answer: every question has a `rows`, a count
// that failed or names what it lacks has its words, and one owed to a leaf its name; a question
// with no answer (which a count never leaves) is failed
function resultOf(
  questions: readonly RowQuestion[],
  answers: ReadonlyMap<number, Answer>
): CountedRows {
  const rows = new Map<number, FindingRows>();
  const problems = new Map<number, Words>();
  const leafNames = new Map<number, string>();
  for (const question of questions) {
    const answer = answers.get(question.finding) ?? {
      rows: notCountedRows(question, 'failed'),
      problem: ['no count was made of it']
    };
    rows.set(question.finding, answer.rows);
    if (answer.problem !== undefined) problems.set(question.finding, answer.problem);
    if (answer.leaf !== undefined) leafNames.set(question.finding, answer.leaf);
  }
  return { rows, problems, leafNames };
}
