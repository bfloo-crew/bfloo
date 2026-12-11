// The count of the rows the questions ask of the target: one session of two connections that gives
// way to the target's other sessions, what the role may read asked first, then how the target
// compares each unique key (as of 2026-12-11), then one scan for each table and one for each key,
// the smallest table first, all inside one time budget. Everything it cannot count is told by its
// reason, never thrown, and a count never ends the run (as of 2026-12-10)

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
import {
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
 */
export interface CountedRows {
  /** What each finding's `rows` is in the record, by the finding's place among the findings. */
  rows: ReadonlyMap<number, FindingRows>;
  /** The words for each finding whose count failed or names what it lacks, by its place. */
  problems: ReadonlyMap<number, Words>;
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

// What one question came to: the finding's `rows`, and for a count that failed or names what it
// lacks, its words
interface Answer {
  rows: FindingRows;
  problem?: Words;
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

// An answer for a question that was not counted: its reason, and its words when it has some
function unanswered(question: RowQuestion, why: NotCounted): Answer {
  const rows = notCountedRows(question, why.reason);
  return why.problem === undefined ? { rows } : { rows, problem: why.problem };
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
 * @param readable - The questions that may be counted, each with its table's estimated rows
 * (`null` for none).
 * @returns The scans, in the order to run them.
 */
export function scansOf(
  readable: readonly { question: ReadyQuestion; tuples: number | null }[]
): Scan[] {
  // 1. The questions of each table together, in the order the tables first appear, and each
  // question about duplicates as a scan of its own
  const scans: Scan[] = [];
  const byTable = new Map<string, Scan & { kind: 'table' }>();
  for (const { question, tuples } of readable) {
    if (question.counted === 'duplicate') {
      scans.push({ kind: 'duplicate', table: question.table, question, tuples });
      continue;
    }
    const key = tableKey(question.table);
    const scan = byTable.get(key);
    if (scan === undefined) {
      const made: Scan & { kind: 'table' } = {
        kind: 'table',
        table: question.table,
        questions: [question],
        tuples
      };
      byTable.set(key, made);
      scans.push(made);
    } else {
      scan.questions.push(question);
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

// What a question comes to from the row its table's scan gave: its count and the table's rows, or a
// count that failed when the row holds no number the record can hold
function answerOf(
  question: NullQuestion | AllQuestion,
  row: Record<string, unknown> | undefined
): Answer {
  // 1. The table's rows, and the question's count (the table's rows for a count of every row)
  const tableRows = numberOf(row?.[TABLE_ROWS_COLUMN]);
  const count = question.counted === 'all' ? tableRows : numberOf(row?.[answerColumn(question)]);

  // 2. A row that has no such number says what the server gave, which is no count
  if (tableRows === undefined || count === undefined) return notANumber(question);
  return { rows: countedRows(question, { count, tableRows, values: null }) };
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
  readable: readonly { question: RowQuestion; tuples: number | null }[],
  context: {
    left: () => number;
    environment: string;
    give: (question: RowQuestion, why: NotCounted) => void;
  }
): Promise<{ question: ReadyQuestion; tuples: number | null }[]> {
  // 1. The questions about duplicates, asked of the target at once, with the time there is
  const ready: { question: ReadyQuestion; tuples: number | null }[] = [];
  const keys: { question: DuplicateQuestion; tuples: number | null }[] = [];
  for (const { question, tuples } of readable) {
    if (question.counted === 'duplicate') {
      keys.push({ question, tuples });
    } else {
      ready.push({ question, tuples });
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
  for (const { question, tuples } of keys) {
    const same = 'same' in asked ? asked.same.get(question.finding) : undefined;
    if ('unanswered' in asked) {
      context.give(question, readNotCounted(asked.unanswered, context.left()));
    } else if (same === undefined || same.found === 'failed') {
      const problem = same?.problem ?? ['no answer was given of how the key is compared'];
      context.give(question, { reason: 'failed', problem, over: false });
    } else if (same.found === 'differs') {
      context.give(question, { reason: same.reason, problem: same.problem, over: false });
    } else {
      ready.push({ question: { ...question, grouped: same.grouped }, tuples });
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
  // lacks or row security withholds the count, and the rest may be counted
  const readable: { question: RowQuestion; tuples: number | null }[] = [];
  for (const question of questions) {
    const right = asked.rights.get(question.finding);
    if (right === undefined || right.found === 'failed') {
      const problem = right?.problem ?? ['no answer was given of what the role may read'];
      give([question], { reason: 'failed', problem, over: false });
    } else if (right.found === 'withheld') {
      give([question], { reason: right.notCounted, over: false });
    } else {
      readable.push({ question, tuples: right.tuples });
    }
  }

  // 3. How the target compares each key, asked once for all, which leaves the questions ready
  const ready = await readyQuestions(session, readable, {
    left: budget.left,
    environment: budget.environment,
    give: (question, why) => give([question], why)
  });

  // 4. One scan for each table and each key, the smallest first, each with the time that is left.
  // When the time is spent the rest are not read; when a read ends the session (a connection
  // lost), neither are they, and each says what the server said
  let over: NotCounted | undefined;
  for (const scan of scansOf(ready)) {
    const scanned = scan.kind === 'table' ? scan.questions : [scan.question];
    if (over !== undefined) {
      give(scanned, over);
    } else if (budget.left() <= 0) {
      give(scanned, spent);
    } else {
      const sql =
        scan.kind === 'table'
          ? tableScanSql(scan.table, scan.questions)
          : duplicateScanSql(scan.question);
      const read = await session.read(sql, limitsOf(budget.left()));
      if (!('rows' in read)) {
        const evaluating = scan.kind === 'duplicate' ? evaluatingOf(scan.question) : undefined;
        const why = readNotCounted(read, budget.left(), evaluating);
        give(scanned, why);
        over = why.over ? why : undefined;
      } else if (scan.kind === 'table') {
        for (const question of scan.questions) {
          answers.set(question.finding, answerOf(question, read.rows[0]));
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
 * some rows, and the size of each table (`readRights`). Then, when a question is about
 * duplicates, one read of how the target compares each key (`readSameOnTarget`). Then one scan for
 * each table, all of its questions of NULLs and rows in one pass (`tableScanSql`), and one for each
 * key (`duplicateScanSql`), the smallest table first (`scansOf`).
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
 * | The target lacks the table or a column              | `failed`, with words in `problems`                             |
 * | The role may not read it, or not use its schema     | `no_read_right`                                                |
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
 * A count has its query only when it is above 0.
 *
 * A failure that has no code of the server's (a connection lost, a server that said nothing) ends
 * the session: the scans not yet read are `failed` with its words, and none is read after it.
 *
 * Every failure is a value; this never throws for what the target does.
 *
 * @param input - What the run has ({@link CountInput}).
 * @returns Each question's `rows`, and the words for those that failed or name what they lack
 * ({@link CountedRows}); empty maps when there is no question, and then nothing connects.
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

// The two maps a count gives, from each question's answer: every question has a `rows`, and a
// count that failed or names what it lacks has its words; a question with no answer (which a count
// never leaves) is failed
function resultOf(
  questions: readonly RowQuestion[],
  answers: ReadonlyMap<number, Answer>
): CountedRows {
  const rows = new Map<number, FindingRows>();
  const problems = new Map<number, Words>();
  for (const question of questions) {
    const answer = answers.get(question.finding) ?? {
      rows: notCountedRows(question, 'failed'),
      problem: ['no count was made of it']
    };
    rows.set(question.finding, answer.rows);
    if (answer.problem !== undefined) problems.set(question.finding, answer.problem);
  }
  return { rows, problems };
}
