// The count of the rows the questions ask of the target: one session of two connections that gives
// way to the target's other sessions, what the role may read asked first, then how the target
// compares each unique key (as of 2026-12-11), then one scan for each table and one for each key,
// the smallest table first, all inside one time budget. A table with a foreign partition or child
// is counted over its local tables, one scan each, summed, so no foreign table is ever read (as of
// 2026-12-11). What dropping a column or a table loses is counted the same way (as of 2026-12-12):
// a plain table over its own rows, a partitioned one over its local partitions, summed
// (`leaf-sum.ts` holds the sums). The rows a check refuses are counted by one scan for each check
// (as of 2026-12-12), once the target is shown to have what its print refers to; so are the rows
// whose foreign key matches no referenced row (as of 2026-12-12), by one scan for each key, once
// the target is shown to have the operators of its equality. The rows that hold an enum label the
// change removes are counted table by table, one scan of a table's own rows for every label that
// reads it, ordered with the other scans and summed by `label-sum.ts` (as of 2026-12-18). The
// values a narrower type would not fit are counted in the table's own scan, those that fail and
// those it changes alone, and a text made an integer is not counted where the target has no safe
// test of it (`no_safe_test`, as of 2026-12-20). The sequence of an identity column whose type
// narrows is read after the rights and before the scans, as the migration fails when its last value
// is outside the new type (`identity-sequence.ts`, as of 2026-12-20). Everything it cannot count is
// told by its reason, never thrown, and a count never ends the run (as of 2026-12-10)

import { MAX_STATEMENT_TIMEOUT } from '@bfloo/database/connection/constants';
import type { Settings } from '@bfloo/database/connection/settings';
import {
  openWatchedSession,
  type ReadLimits,
  type WatchedSession
} from '@bfloo/database/connection/watched';
import { asName, say, type Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import type { FindingRows } from '../review/types.ts';
import { type Answer, answerOf, duplicateAnswerOf, orphanAnswerOf, unanswered } from './answer.ts';
import { ROWS_LOCK_TIMEOUT_MILLIS, WATCH_INTERVAL_MILLIS } from './constants.ts';
import { notCountedRows } from './finding-rows.ts';
import { type AskedSequence, readSequences } from './identity-sequence.ts';
import {
  addLabelTable,
  labelQuestions,
  type LabelReading,
  type LabelSum,
  labelSumOf,
  type LabelTable
} from './label-sum.ts';
import { addLeaf, leafQuestions, type Sum, sumOf } from './leaf-sum.ts';
import type { Leaf } from './leaves.ts';
import {
  type NotCounted,
  notCountedByEvaluationOf,
  notCountedOf,
  type Unanswered
} from './not-counted.ts';
import {
  isCheckQuestion,
  isDropQuestion,
  isForeignKeyQuestion,
  isLabelQuestion,
  isReferringQuestion
} from './question-guards.ts';
import { readRights, type Right } from './rights.ts';
import { readSameOnTarget } from './same-on-target.ts';
import {
  checkScanSql,
  duplicateScanSql,
  labelScanSql,
  orphanScanSql,
  tableScanSql
} from './sql.ts';
import { nameOfTable, tableKey } from './table-name.ts';
import type {
  CheckedAgain,
  DuplicateQuestion,
  Evaluating,
  ForeignKeyQuestion,
  GroupedQuestion,
  LabelCount,
  LabelQuestion,
  ReadyCheckQuestion,
  ReadyForeignKeyQuestion,
  ReadyQuestion,
  ReferencedTable,
  RowQuestion,
  ScanQuestion,
  TableQuestion
} from './types.ts';

/**
 * What a count made of the questions it was given.
 *
 * `rows` has an entry for every question, by its finding: the count, or the reason there is none.
 * `problems` has one for each of those that `failed`, and for each of those not counted for a
 * reason that names something (`new_column`, `renamed`, `not_same`, `operator_class`,
 * `no_safe_test`, as of 2026-12-20, and
 * `no_read_right` for a function the role may not run, as of 2026-12-11, or for an identity column's
 * sequence it may not read, as of 2026-12-20, and
 * `partition_not_compared`, as of 2026-12-12, and `no_read_right` and `row_security` for the table a
 * foreign key points at, which the words name), by its finding: what went wrong, the server's
 * phrase or the gate's own (a table the target lacks, a column new in the change, a partition the
 * gate does not compare and the table it belongs to), in words for the text (it opens with a lower
 * case letter or a marked name and has no full stop). A phrase is never in the record, whose
 * reason is the code alone, and a count that was not made for another reason has none. A key that
 * evaluates an expression or a condition on each row never has the server's phrase, which can
 * quote a row's value: its words name the error by its SQLSTATE.
 *
 * `leafNames` has one for each question counted leaf by leaf (its table has a foreign partition or
 * child, as of 2026-12-11) that was not counted because of one of the leaves: the leaf's name
 * (`public.fp1`), which the text puts before the reason, whatever the reason is. It is the one
 * way the leaf is told: the words of `problems` are the reason's own and never name it, but for a
 * partition the gate does not compare (`partition_not_compared`, as of 2026-12-12), whose words
 * name the partition and have no leaf name beside them.
 *
 * `partitions` has one for each question about what a drop loses of a partitioned table, counted
 * as a sum over at least one partition (as of 2026-12-12): how many partitions were summed, which
 * the text tells beside the number of rows (`in 2 partitions`). A table with no local partition
 * has none. A check on a partitioned table counted over its local partitions has one too (as of
 * 2026-12-12). It is not in the record, whose `count` is the sum.
 *
 * `tables` has one for each question about a check on a plain table with a foreign child, counted
 * as a sum over at least one local table, the table's own among them (as of 2026-12-12): how many
 * tables were summed (`in 3 tables`), told as `partitions` is. It is not in the record either.
 *
 * `referenced` has one for each foreign key that was counted (as of 2026-12-12): the table it
 * points at, as `schema.table` by the name the target has (the head's for a table the change
 * adds), and whether the change adds it, which the words of the line say. It is not in the record
 * either. A foreign key that was not counted has none: its reason's words name the table, if they
 * need to (`problems`).
 *
 * `labels` has one for each enum label that was counted (as of 2026-12-18): each column read with
 * its own count, which the line says in parentheses (`orders.status 200`), or that no column holds
 * the type, or none the change keeps converting. It is not in the record either. A label that was
 * not counted has none, and is owed to a table (`leafNames`) when one of its tables is why.
 *
 * `checkedAgain` has one for each narrower type that was counted (as of 2026-12-20): the keys,
 * checks, foreign keys and indexes PostgreSQL tries again over the converted values, and those of
 * them that compute in a narrower integer, which the line says after the rows. It is read from the
 * head's snapshot by the question and never counted, and is not in the record either. A count that
 * was not made has none.
 */
export interface CountedRows {
  /** What each finding's `rows` is in the record, by the finding's place among the findings. */
  rows: ReadonlyMap<number, FindingRows>;
  /** The words for each finding whose count failed or names what it lacks, by its place. */
  problems: ReadonlyMap<number, Words>;
  /** The leaf each finding's missing count was owed to, by its place, as `schema.table`. */
  leafNames: ReadonlyMap<number, string>;
  /**
   * The partitions summed for each finding of a partitioned table's drop, or of a check on one
   * counted over its partitions, by its place.
   */
  partitions: ReadonlyMap<number, number>;
  /** The local tables summed for each finding of a check on a plain table, by its place. */
  tables: ReadonlyMap<number, number>;
  /** The table each counted foreign key points at, and whether the change adds it, by its place. */
  referenced: ReadonlyMap<number, ReferencedTable>;
  /**
   * The columns each counted enum label was read in, each with its own count, or that none holds
   * the type, by its place.
   */
  labels: ReadonlyMap<number, LabelCount>;
  /**
   * What PostgreSQL tries again over the converted values of each narrower type counted, by its
   * place (`CheckedAgain`).
   */
  checkedAgain: ReadonlyMap<number, CheckedAgain>;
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
   * Whether the gate compares a table (as of 2026-12-12): whether the deployed commit's snapshot
   * holds it, under the names the target has. A partition of a table the change drops that it does
   * not hold is in a schema the gate does not compare, so what the change does to it cannot be
   * seen, and the count is not made (`partition_not_compared`).
   */
  compared: (table: TableName) => boolean;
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

// A question that may be counted, with what its scans need of it: the table's estimated rows, and
// for a key whether it covers the table's own rows only; for a question of NULLs or of every row
// whose table has a foreign descendant, or about what a partitioned table's drop loses, or about a
// check on such a table (as of 2026-12-12), its local tables, each read for it apart
interface Readable {
  question: ScanQuestion | DuplicateQuestion | ReadyCheckQuestion | ReadyForeignKeyQuestion;
  tuples: number | null;
  ownRowsOnly: boolean;
  leaves?: readonly Leaf[];
}

/**
 * A question ready to be scanned (as of 2026-12-11): the question as it is counted, its table's
 * estimated rows (`pg_class.reltuples`, `null` where the server has none), and, for a question of
 * NULLs or of every row whose table has a foreign partition or child, or about what the drop of a
 * partitioned table loses (as of 2026-12-12), the local tables it is counted over, which are read
 * instead of the table (`Leaf`, ready to be read: the role may read each).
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
 * | `'check'`     | a table once for one check's print, as of 2026-12-12 (`checkScanSql`)  |
 * | `'orphan'`    | a table against the one its foreign key points at, as of 2026-12-12 (`orphanScanSql`) |
 * | `'label'`     | a table's own rows for each enum label asked of its columns, as of 2026-12-18 (`labelScanSql`) |
 */
export type Scan =
  | {
      /** A scan of a table for its NULLs and rows. */
      kind: 'table';
      /** The table, by the names the target has. */
      table: TableName;
      /**
       * Whether it reads the table's own rows only (`FROM ONLY`): the table is a leaf of a
       * question counted leaf by leaf, whose answers are summed (as of 2026-12-11), or a plain
       * table with inheritance children whose own rows a drop deletes (as of 2026-12-12). Through
       * the table, partitions and children included, when `false`.
       */
      only: boolean;
      /** The questions about it, in the findings' order. */
      questions: ScanQuestion[];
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
    }
  | {
      /** A count of the rows that break one check's print (as of 2026-12-12). */
      kind: 'check';
      /** The table read, by the names the target has: the check's table, or a leaf of it. */
      table: TableName;
      /**
       * Whether it reads the table's own rows only (`FROM ONLY`): a `NO INHERIT` check, or a leaf
       * of a table counted leaf by leaf, whose answers are summed. Through the table when `false`.
       */
      only: boolean;
      /** The print every question of the scan has, and the scan reads the rows by. */
      expression: string;
      /** The name the table is read under, which every question of the scan has. */
      alias: string;
      /**
       * The questions the one scan answers, in the findings' order: those whose print, alias and
       * rows read are the same (two checks of one expression on a table).
       */
      questions: ReadyCheckQuestion[];
      /** The table's estimated rows; `null` for none. */
      tuples: number | null;
    }
  | {
      /** A count of the rows whose foreign key matches no referenced row (as of 2026-12-12). */
      kind: 'orphan';
      /** The key's table, by the names the target has. */
      table: TableName;
      /** The question, with how both its tables are read. */
      question: ReadyForeignKeyQuestion;
      /** The table's estimated rows; `null` for none. */
      tuples: number | null;
    }
  | {
      /** A count of the rows that hold labels in the columns of one table (as of 2026-12-18). */
      kind: 'label';
      /** The table, by the names the target has, which its own rows are read of. */
      table: TableName;
      /**
       * The questions about a label that read the table, each with the table's read for it, in the
       * findings' order.
       */
      reads: LabelScanRead[];
      /** The table's estimated rows; `null` for none. */
      tuples: number | null;
    };

/** One question about a label that a table's scan answers, with the table's read for it. */
export interface LabelScanRead {
  /** The question and every table it reads. */
  reading: LabelReading;
  /** The table of it this scan reads, with the columns it tests. */
  table: LabelTable;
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
// scan evaluates no expression; and the check, for the scan of a check (as of 2026-12-12), which
// always evaluates its expression, and the foreign key (as of 2026-12-12) for the scan of one, which
// compares its key with the referenced rows; undefined for a scan of NULLs and rows, which
// evaluates none
function evaluatingOf(scan: Scan): Evaluating | undefined {
  if (scan.kind === 'check') return 'check';
  if (scan.kind === 'orphan') return 'foreign key';
  if (scan.kind === 'table' || scan.kind === 'label') return undefined;
  const expressions = scan.question.columns.some(({ source }) => source.kind === 'expression');
  const condition = scan.question.predicate !== null;
  if (expressions && condition) return 'expression or condition';
  if (expressions) return 'expression';
  return condition ? 'condition' : undefined;
}

// The statement a scan is read with: the questions of a table's scan that are still open, a key's
// duplicates, a check's rows, or a foreign key's
function scanSqlOf(scan: Scan, open: (question: RowQuestion) => boolean): string {
  if (scan.kind === 'duplicate') return duplicateScanSql(scan.question);
  if (scan.kind === 'orphan') return orphanScanSql(scan.question);
  if (scan.kind === 'check') return checkScanSql(scan.table, scan.only, scan);
  if (scan.kind === 'label') {
    const reads = scan.reads.filter(({ reading }) => open(reading.question));
    return labelScanSql(
      scan.table,
      reads.map(({ table }) => table.read)
    );
  }
  return tableScanSql(scan.table, scan.questions.filter(open), scan.only);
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
 * A question about what the drop of a plain table loses (as of 2026-12-12) reads the table's own
 * rows. With inheritance children, which `FROM ONLY` leaves out, that is a scan `FROM ONLY` the
 * table, shared with the questions that read it as a leaf; without any, it reads what the table
 * reads, and shares the scan of the table that is there, `FROM ONLY` when a partitioned table's
 * drop reads it as a leaf, else through itself with every other question about it, so the table is
 * read once.
 *
 * A question about a check (as of 2026-12-12) is a scan of its own, which only another check
 * shares, and only when its print, its alias and the rows it reads are the same: through the table,
 * `FROM ONLY` it for a `NO INHERIT` check, or at each leaf, `FROM ONLY` it, for a table with a
 * foreign descendant. A check's error then takes no other count with it, a check of a leaf and a
 * check of the table it belongs to are two scans, and a question of NULLs never joins one. A
 * question of the values a narrower type would not fit (as of 2026-12-20) joins its table's scan
 * as one of NULLs does, with a column for the rows that fail and, where the pair can change a
 * value, one for the rows it changes without failing.
 *
 * A question about a foreign key (as of 2026-12-12) is a scan of its own, which none shares: it
 * reads the key's table against the table it points at, which no other question reads the same way.
 *
 * A question about an enum label (as of 2026-12-18) is read table by table, each table's own rows
 * (`FROM ONLY`), by one scan of its own that the questions about a label that read the same table
 * share; it never joins the scan of a table of NULLs and rows, as it holds no question of the
 * kind a table's scan answers, and it is ordered among the others by its table's estimate.
 *
 * @param readable - The questions that may be counted (`ToScan`).
 * @param labels - The questions about a label that may be counted, with their tables.
 * @returns The scans, in the order to run them.
 */
export function scansOf(readable: readonly ToScan[], labels: readonly LabelReading[] = []): Scan[] {
  // 1. The questions of each table together, in the order the tables first appear, each question
  // about duplicates as a scan of its own, and each check with those of the same print, alias and
  // rows read
  const scans: Scan[] = [];
  const byTable = new Map<string, Scan & { kind: 'table' }>();
  const byCheck = new Map<string, Scan & { kind: 'check' }>();
  // Adds a question to the scan its key finds in a group of scans, made the first time the key is
  // read
  const join = <Question, Made extends Scan & { questions: Question[] }>(
    group: Map<string, Made>,
    key: string,
    question: Question,
    make: () => Made
  ) => {
    const scan = group.get(key);
    if (scan === undefined) {
      const made = make();
      group.set(key, made);
      scans.push(made);
    } else {
      scan.questions.push(question);
    }
  };
  // Adds a check to the scan of its print over the rows read
  const scanCheck = (
    table: TableName,
    only: boolean,
    question: ReadyCheckQuestion,
    tuples: number | null
  ) => {
    const { alias, expression } = question;
    const key = JSON.stringify([only, tableKey(table), alias, expression]);
    join(byCheck, key, question, () => ({
      kind: 'check',
      table,
      only,
      expression,
      alias,
      questions: [question],
      tuples
    }));
  };
  // Adds a question to the scan of a table
  const scanTable = (
    table: TableName,
    only: boolean,
    question: ScanQuestion,
    tuples: number | null
  ) => {
    const key = `${only ? 'only' : 'through'}:${tableKey(table)}`;
    join(byTable, key, question, () => ({
      kind: 'table',
      table,
      only,
      questions: [question],
      tuples
    }));
  };
  // A plain table's drop with no inheritance child, whose own rows are the table's: it joins any
  // scan of the table, whichever it is, once the others are placed
  const sameRows: { question: ScanQuestion; tuples: number | null }[] = [];
  for (const { question, tuples, leaves } of readable) {
    if (question.counted === 'duplicate') {
      scans.push({ kind: 'duplicate', table: question.table, question, tuples });
    } else if (isForeignKeyQuestion(question)) {
      scans.push({ kind: 'orphan', table: question.table, question, tuples });
    } else if (isCheckQuestion(question)) {
      // A table with a foreign descendant is read at each leaf, else through the table or, for a
      // `NO INHERIT` check, its own rows
      if (leaves === undefined)
        scanCheck(question.table, question.reading === 'only', question, tuples);
      for (const leaf of leaves ?? []) scanCheck(leaf.table, true, question, leaf.tuples);
    } else if (leaves !== undefined) {
      for (const leaf of leaves) scanTable(leaf.table, true, question, leaf.tuples);
    } else if (isDropQuestion(question) && question.reading.kind === 'own') {
      // A plain table whose drop is counted reads its own rows, which differ from the table's
      // only when it has inheritance children
      if (question.reading.children) scanTable(question.table, true, question, tuples);
      else sameRows.push({ question, tuples });
    } else {
      scanTable(question.table, false, question, tuples);
    }
  }

  // 1.1 Each table of a question about a label, the questions that read one table in one scan
  const byLabel = new Map<string, Scan & { kind: 'label' }>();
  for (const reading of labels) {
    for (const table of reading.tables) {
      const key = tableKey(table.table);
      const scan = byLabel.get(key);
      if (scan === undefined) {
        const made: Scan & { kind: 'label' } = {
          kind: 'label',
          table: table.table,
          reads: [{ reading, table }],
          tuples: table.tuples
        };
        byLabel.set(key, made);
        scans.push(made);
      } else {
        scan.reads.push({ reading, table });
      }
    }
  }

  // 2. Those that read what the table reads join the table's scan `FROM ONLY` when it is one
  // already (the table is a leaf of a partitioned table's drop, which that scan reads), else the
  // table's scan through itself, so the table is read once for them
  for (const { question, tuples } of sameRows) {
    const only = byTable.has(`only:${tableKey(question.table)}`);
    scanTable(question.table, only, question, tuples);
  }

  // 3. The questions of a table's or a check's scan in the findings' order, whichever step placed
  // them; a key's has one question
  for (const scan of scans) {
    if (scan.kind === 'table' || scan.kind === 'check') {
      scan.questions.sort((first, second) => first.finding - second.finding);
    }
  }

  // 4. The smallest first, those with no estimate last; the sort keeps the order of equals
  return scans.sort((first, second) => {
    if (first.tuples === second.tuples) return 0;
    if (first.tuples === null) return 1;
    if (second.tuples === null) return -1;
    return first.tuples - second.tuples;
  });
}

// A question the target is asked what its print refers to (as of 2026-12-12): a key's, with whether
// it covers the table's own rows only, or a check's that refers to something, with the local
// tables it is read over if any, or a foreign key's that compares by an operator
interface Referring {
  question: DuplicateQuestion | ReadyCheckQuestion | ReadyForeignKeyQuestion;
  tuples: number | null;
  ownRowsOnly: boolean;
  leaves?: readonly Leaf[];
}

// What the target is asked about for each kind of question that asks it something, which the words
// of a missing answer name (as of 2026-12-12)
const ASKED_SUBJECTS = {
  duplicate: 'how the key is compared',
  failing_check: 'what the check refers to',
  orphan: 'what the key compares with'
};

// The questions about duplicates, about checks and about foreign keys among those the role may
// read, made ready by how the target compares their keys and whether it has what their prints, or
// their equality operators, refer to; each the target cannot follow, or whose read gave no rows,
// gets its answer. The others are ready as they are, a check or a foreign key that refers to
// nothing too
async function readyQuestions(
  session: WatchedSession,
  readable: readonly Readable[],
  context: {
    left: () => number;
    environment: string;
    give: (question: RowQuestion, why: NotCounted) => void;
  }
): Promise<ToScan[]> {
  // 1. The questions asked of the target at once, with the time there is: each key, and each
  // check that refers to a function, an operator, a type or a collation
  const ready: ToScan[] = [];
  const referring: Referring[] = [];
  for (const { question, tuples, ownRowsOnly, leaves } of readable) {
    if (
      isReferringQuestion(question) &&
      (question.counted === 'duplicate' || question.references.length > 0)
    ) {
      referring.push({
        question,
        tuples,
        ownRowsOnly,
        ...(leaves === undefined ? {} : { leaves })
      });
    } else {
      ready.push(leaves === undefined ? { question, tuples } : { question, tuples, leaves });
    }
  }
  if (referring.length === 0) return ready;
  if (context.left() <= 0) {
    for (const { question } of referring) {
      context.give(question, { reason: 'time_limit', over: false });
    }
    return ready;
  }
  const asked = await readSameOnTarget(
    session,
    referring.map(({ question }) => question),
    limitsOf(context.left()),
    context.environment
  );

  // 2. Each by what the target answered: a read that gave no rows is each one's reason, a key or a
  // print it resolves otherwise is not counted, and the rest are grouped as it said (a check
  // as it is)
  for (const { question, tuples, ownRowsOnly, leaves } of referring) {
    const same = 'same' in asked ? asked.same.get(question.finding) : undefined;
    if ('unanswered' in asked) {
      context.give(question, readNotCounted(asked.unanswered, context.left()));
    } else if (same === undefined || same.found === 'failed') {
      const problem = same?.problem ?? [
        `no answer was given of ${ASKED_SUBJECTS[question.counted]}`
      ];
      context.give(question, { reason: 'failed', problem, over: false });
    } else if (same.found === 'differs') {
      context.give(question, { reason: same.reason, problem: same.problem, over: false });
    } else if (question.counted === 'duplicate') {
      ready.push({ question: { ...question, grouped: same.grouped, ownRowsOnly }, tuples });
    } else {
      ready.push(leaves === undefined ? { question, tuples } : { question, tuples, leaves });
    }
  }
  return ready;
}

// Why a count is withheld (as of 2026-12-12): the right or the row security's reason alone for the
// question's own table, whose words need no more, and for the table a foreign key points at, which
// is not the question's own, the words that name it
function withheldWhy(
  question: RowQuestion,
  right: Extract<Right, { found: 'withheld' }>
): NotCounted {
  if (!right.referenced || !isForeignKeyQuestion(question)) {
    return { reason: right.notCounted, over: false };
  }
  const table = asName(nameOfTable(question.referenced.table));
  const problem =
    right.notCounted === 'no_read_right'
      ? say`the gate's role may not read ${table}`
      : say`row security on ${table} shows the role only some rows`;
  return { reason: right.notCounted, problem, over: false };
}

// The words of a key column of a table the gate does not compare that has another type on the
// target than the replay's equality takes (as of 2026-12-12), naming the environment whose
// database is the target: `auth.users.id is text on production, uuid in the replay`
function retypedWords(right: Extract<Right, { found: 'differs' }>, environment: string): Words {
  const column = asName(`${nameOfTable(right.table)}.${right.column}`);
  return say`${column} is ${right.actual} on ${asName(environment)}, ${right.expected} in the replay`;
}

// A question about a foreign key once the catalog has said how its tables are read (as of
// 2026-12-12): the key's table `FROM ONLY` when it is a plain table, the table it points at `ONLY`
// when it is one, and for each key column the referenced column's collation where it differs from
// the referencing column's. The places the rights asked about are the key's own columns, then the
// referenced columns, in key order
function readyForeignKey(
  question: ForeignKeyQuestion,
  right: Extract<Right, { found: 'readable' }>
): ReadyForeignKeyQuestion {
  const own = question.columns.length;
  const collations = question.columns.map((_, at) => {
    const referencing = right.collations[at] ?? null;
    const referenced = right.collations[own + at] ?? null;
    return referenced !== null && referenced !== referencing ? referenced : null;
  });
  return {
    ...question,
    referencingOnly: right.relkind === 'r',
    referencedOnly: right.referencedKind === 'r',
    collations
  };
}

// The words of a text made an integer that the target cannot test (as of 2026-12-20): the server's
// major version, as the rights query read it, and what it lacks
function noSafeTestWords(major: number): Words {
  return say`PostgreSQL ${String(major)} cannot test whether text converts to integer`;
}

// Counts everything the questions ask in a session that is open, inside the budget: what the role
// may read, how the target compares each key, then each scan; an answer for every question
async function countIn(
  session: WatchedSession,
  questions: readonly RowQuestion[],
  budget: { left: () => number; environment: string; compared: (table: TableName) => boolean }
): Promise<Map<number, Answer>> {
  const answers = new Map<number, Answer>();
  // Gives each of some questions the same answer: their reason, and its words if any
  const give = (given: readonly RowQuestion[], why: NotCounted) => {
    for (const question of given) answers.set(question.finding, unanswered(question, why));
  };

  // 1. The questions about a table and those about an enum label (as of 2026-12-18), which name no
  // table and are asked the catalog apart
  const tableQuestions: TableQuestion[] = [];
  const labelAsked: LabelQuestion[] = [];
  for (const question of questions) {
    if (isLabelQuestion(question)) {
      labelAsked.push(question);
    } else {
      tableQuestions.push(question);
    }
  }

  // 2. What the role may read of the tables, asked first, with the time there is; no time is no
  // count at all
  const spent: NotCounted = { reason: 'time_limit', over: false };
  if (budget.left() <= 0) {
    give(questions, spent);
    return answers;
  }
  const rights = new Map<number, Right>();
  if (tableQuestions.length > 0) {
    const asked = await readRights(session, tableQuestions, limitsOf(budget.left()));
    if ('unanswered' in asked) {
      give(questions, readNotCounted(asked.unanswered, budget.left()));
      return answers;
    }
    for (const [finding, right] of asked.rights) rights.set(finding, right);
  }

  // 3. Each question by what the role may do: a table or column the target lacks fails, a right it
  // lacks or row security withholds the count, a key on a partitioned table with a foreign
  // partition cannot be made (`foreign_partition`), what a drop loses (as of 2026-12-12) is the
  // rows of a plain table's own, whatever its children, or of a partitioned table's partitions
  // summed, a question of NULLs or of every row on a table with a foreign descendant is counted
  // over its local tables, a check is read `FROM ONLY` its table when it is `NO INHERIT`, over its
  // local tables when a foreign descendant is below its table (as of 2026-12-12), else through it,
  // a foreign key is read as its two tables are (as of 2026-12-12), a text made an integer on a
  // target with no `pg_input_is_valid` is `no_safe_test` (as of 2026-12-20), and the rest may be
  // counted
  const readable: Readable[] = [];
  const summed: { question: ScanQuestion | ReadyCheckQuestion; tuples: number | null }[] = [];
  for (const question of tableQuestions) {
    const right = rights.get(question.finding);
    if (right === undefined || right.found === 'failed') {
      const problem = right?.problem ?? ['no answer was given of what the role may read'];
      give([question], { reason: 'failed', problem, over: false });
    } else if (right.found === 'withheld') {
      give([question], withheldWhy(question, right));
    } else if (right.found === 'differs') {
      give([question], {
        reason: 'not_same',
        problem: retypedWords(right, budget.environment),
        over: false
      });
    } else if (
      question.counted === 'not_fitting' &&
      question.narrowing.kind === 'text' &&
      !right.hasInputCheck
    ) {
      // A text made an integer is tested with `pg_input_is_valid`, which the target lacks (as of
      // 2026-12-20): the count is skipped, as no other test of the text is safe to run, so nothing
      // is scanned for this question
      give([question], {
        reason: 'no_safe_test',
        problem: noSafeTestWords(right.major),
        over: false
      });
    } else if (
      (question.counted === 'duplicate' || isForeignKeyQuestion(question)) &&
      right.relkind === 'p' &&
      right.foreignBelow
    ) {
      // A unique key or a foreign key on a partitioned table with a foreign partition cannot be
      // made; the same key on a plain table with a foreign child is read `FROM ONLY` its table
      give([question], { reason: 'foreign_partition', over: false });
    } else if (isForeignKeyQuestion(question)) {
      // A foreign key is read `FROM ONLY` its plain table, through its partitioned one, against the
      // table it points at read the same way
      const ready = readyForeignKey(question, right);
      readable.push({ question: ready, tuples: right.tuples, ownRowsOnly: false });
    } else if (question.counted === 'duplicate') {
      readable.push({ question, tuples: right.tuples, ownRowsOnly: right.relkind === 'r' });
    } else if (isCheckQuestion(question)) {
      // A `NO INHERIT` check reads its own rows, whatever is below the table, which it never
      // reaches
      if (question.noInherit) {
        const ready = { ...question, reading: 'only' } as const;
        readable.push({ question: ready, tuples: right.tuples, ownRowsOnly: false });
      } else if (right.foreignBelow) {
        // The sum's words say partitions for a partitioned table, tables for any other
        const reading = right.relkind === 'p' ? 'partitions' : 'tables';
        summed.push({ question: { ...question, reading }, tuples: right.tuples });
      } else {
        const ready = { ...question, reading: 'through' } as const;
        readable.push({ question: ready, tuples: right.tuples, ownRowsOnly: false });
      }
    } else if (isDropQuestion(question) && right.relkind === 'r') {
      const reading = { kind: 'own', children: right.hasChildren } as const;
      readable.push({
        question: { ...question, reading },
        tuples: right.tuples,
        ownRowsOnly: false
      });
    } else if (isDropQuestion(question)) {
      const reading = { kind: 'partitions', foreign: right.foreignBelow } as const;
      summed.push({ question: { ...question, reading }, tuples: right.tuples });
    } else if (right.foreignBelow) {
      summed.push({ question, tuples: right.tuples });
    } else {
      readable.push({ question, tuples: right.tuples, ownRowsOnly: false });
    }
  }

  // 4. The local tables of each question on a table with a foreign descendant, and of each drop of
  // a partitioned table, asked once for all, with what the role may read of each
  const leafReadable = await leafQuestions(session, summed, {
    left: budget.left,
    limits: () => limitsOf(budget.left()),
    notCounted: (read) => readNotCounted(read, budget.left()),
    compared: budget.compared,
    give: (question, why) => give([question], why),
    settle: (question, answer) => answers.set(question.finding, answer)
  });

  // 5. How the target compares each key, asked once for all, which leaves the questions ready
  const ready = await readyQuestions(session, [...readable, ...leafReadable], {
    left: budget.left,
    environment: budget.environment,
    give: (question, why) => give([question], why)
  });

  // 6. Which columns of the target hold each enum type whose label the change removes, asked once
  // for all (as of 2026-12-18), which leaves the questions ready, each over the tables it reads
  const labelReadings = await labelQuestions(session, labelAsked, {
    left: budget.left,
    limits: () => limitsOf(budget.left()),
    notCounted: (read) => readNotCounted(read, budget.left()),
    compared: budget.compared,
    give: (question, why) => give([question], why),
    settle: (question, answer) => answers.set(question.finding, answer)
  });
  const labelSums = new Map<number, LabelSum>(
    labelReadings.map((reading) => [reading.question.finding, labelSumOf(reading)])
  );

  // 6.1 The sequence of each identity column whose type narrows (as of 2026-12-20), read after the
  // rights and before the scans, for the questions that may still be counted and for those already
  // counted as none of none (every partition is foreign): the migration fails on one outside the
  // new type though every row fits. A question whose sequence cannot be read is given its reason
  // here, so no scan is made for it
  const sequenced: AskedSequence[] = [];
  for (const question of tableQuestions) {
    if (question.counted !== 'not_fitting' || question.sequence === null) continue;
    const answer = answers.get(question.finding);
    if (answer !== undefined && answer.rows.notCounted !== null) continue;
    sequenced.push({ question, range: question.sequence });
  }
  const outside = await readSequences(session, sequenced, {
    left: budget.left,
    limits: () => limitsOf(budget.left()),
    notCounted: (read) => readNotCounted(read, budget.left()),
    give: (question, why) => give([question], why)
  });

  // 7. One scan for each table, leaf, key, check and foreign key, the smallest first, each with the
  // time that is left. When the time is spent the rest are not read; when a read ends the session
  // (a connection lost), neither are they, and each says what the server said. The leaves of a
  // question are summed as they come: a leaf that gives no number is the question's answer, and
  // its other leaves are not read for it; so are the tables of a label
  const sums = new Map<number, Sum>();
  for (const { question, leaves } of ready) {
    if (leaves !== undefined && question.counted !== 'duplicate' && question.counted !== 'orphan') {
      sums.set(question.finding, sumOf(question, leaves));
    }
  }
  let over: NotCounted | undefined;
  for (const scan of scansOf(ready, labelReadings)) {
    // 7.1 The questions this scan still answers: those with no answer yet
    const open = (question: RowQuestion) => !answers.has(question.finding);
    const pending =
      scan.kind === 'duplicate' || scan.kind === 'orphan'
        ? [scan.question]
        : scan.kind === 'label'
          ? scan.reads.map(({ reading }) => reading.question).filter(open)
          : scan.questions.filter(open);
    if (pending.length === 0) continue;

    // 7.2 A scan of a leaf names it in whatever it fails with, for the questions it is a leaf of;
    // a plain table read `FROM ONLY` for the drop of it, or for a `NO INHERIT` check, is no leaf of
    // anything; every table of a label is one
    const named =
      scan.kind === 'label' || ((scan.kind === 'table' || scan.kind === 'check') && scan.only)
        ? nameOfTable(scan.table)
        : undefined;
    const failure = (question: RowQuestion, why: NotCounted): NotCounted =>
      named === undefined || !(scan.kind === 'label' || sums.has(question.finding))
        ? why
        : { ...why, leaf: named };
    const giveAll = (why: NotCounted) => {
      for (const question of pending) give([question], failure(question, why));
    };
    if (over !== undefined) {
      giveAll(over);
    } else if (budget.left() <= 0) {
      giveAll(spent);
    } else {
      const read = await session.read(scanSqlOf(scan, open), limitsOf(budget.left()));
      if (!('rows' in read)) {
        const why = readNotCounted(read, budget.left(), evaluatingOf(scan));
        giveAll(why);
        over = why.over ? why : undefined;
      } else if (scan.kind === 'duplicate') {
        answers.set(scan.question.finding, duplicateAnswerOf(scan.question, read.rows[0]));
      } else if (scan.kind === 'orphan') {
        answers.set(scan.question.finding, orphanAnswerOf(scan.question, read.rows[0]));
      } else if (scan.kind === 'label') {
        // The table's numbers join the sum of each question about a label that reads it
        for (const { reading, table } of scan.reads) {
          const sum = labelSums.get(reading.question.finding);
          if (sum === undefined || !open(reading.question)) continue;
          addLabelTable(answers, reading, sum, { table, row: read.rows[0] });
        }
      } else {
        for (const question of scan.questions.filter(open)) {
          const sum = sums.get(question.finding);
          if (sum === undefined) {
            answers.set(question.finding, answerOf(question, read.rows[0]));
          } else {
            addLeaf(answers, question, sum, { row: read.rows[0], leaf: named });
          }
        }
      }
    }
  }

  // 8. The value of each sequence outside its type, put on the answer of the count that was made,
  // whichever way it was counted (one scan, or a sum over leaves); a count that was not made says
  // nothing of it
  for (const [finding, sequenceValue] of outside) {
    const answer = answers.get(finding);
    if (answer === undefined || answer.rows.notCounted !== null) continue;
    answers.set(finding, { ...answer, rows: { ...answer.rows, sequenceValue } });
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
 * about duplicates, about a check or about a foreign key that is `unasked` is answered with its
 * reason before any of it (as of 2026-12-12 for a check and a foreign key), and when every question
 * is, nothing connects (as of 2026-12-11).
 *
 * **The order.** First one read of the catalog for everything the questions name: the tables and
 * columns the target has, what the role may read, whether row security would show the role only
 * some rows, the size of each table, what kind of table it is and whether a foreign table is among
 * its partitions or children, and whether it has any child (`readRights`). Then, for the questions
 * of NULLs and of every row on a table with a foreign descendant, for what the drop of a
 * partitioned table loses, and for a check on a table with a foreign descendant (as of
 * 2026-12-12), one read of its local tables and what the role may read of each (`readLeaves`).
 * Then, when a question is about duplicates, about a check that refers to something or about a
 * foreign key, one read of how the target compares each key and whether it has what each print, or
 * each equality operator, refers to (`readSameOnTarget`). Then one scan for each table, all of its
 * questions of NULLs and rows in one pass (`tableScanSql`), one for each key (`duplicateScanSql`),
 * one for each check (`checkScanSql`) and one for each foreign key (`orphanScanSql`, as of
 * 2026-12-12), the smallest table first (`scansOf`). The questions about an enum label (as of
 * 2026-12-18) skip the read of rights, as they name a type and no table: one read of the catalog
 * finds the columns of their types and what the role may read of each (`readLabelColumns`), just
 * before the scans, and each table they read is one scan of its own, for every label that reads it
 * (`labelScanSql`).
 *
 * **The sequence of an identity column** (as of 2026-12-20): a question about a narrower type that
 * says to read the column's sequence (`NotFittingQuestion.sequence`) has it found and its last
 * value read (`readSequences`) once the questions are ready and before the first scan, each read
 * with the time that is left. The value outside the new type is put on the answer of the count, as
 * `FindingRows.sequenceValue`, whatever way the rows were counted; a question whose sequence cannot
 * be read is not scanned, and has its reason: `no_read_right` when the role may not use its schema
 * or select it, with the sequence named in `problems`, the reason of a read that gave no rows, or
 * `failed`.
 *
 * **The rows that hold a label** (as of 2026-12-18) are counted in every column the migration
 * converts: a column of the type, an array of it or a domain over either, of a plain table, each
 * table read over its own rows (`FROM ONLY`), as an `ALTER COLUMN TYPE` of a partitioned table
 * converts each partition and an inheritance child is a table of its own. A row is counted once
 * whatever number of its columns hold the label, and the tables are summed. Which columns, and the
 * reasons a label is not counted, are `decideLabel`'s; a partition whose detach is pending is left
 * out, as the conversion through its parent never reaches it.
 *
 * **Which rows a scan reads** (as of 2026-12-11): a count never reads a foreign table, whose rows
 * live on a server the gate was never pointed at. A question of NULLs or of every row on a table
 * without a foreign descendant reads through the table, as before. On a table with one it is
 * counted over the table itself and its local descendants (every table of its `pg_inherits` tree
 * whose kind is a plain table), one scan `FROM ONLY` each, and the numbers are summed; a partitioned
 * table in the tree holds no row and is not read, and a foreign one never is. The role needs the
 * rights of each leaf, and a leaf it may not read, or whose scan gives no number, is the reason of
 * the whole question, named by `CountedRows.leafNames`; with no local leaf at all the question is
 * counted as 0 of 0 rows. For a count of NULLs, of every row and of duplicates, a partition whose
 * detach is pending is not a leaf, as PostgreSQL leaves it out of the statement. A question about
 * duplicates reads the rows its key covers: `FROM ONLY` a
 * plain table, whose unique key never covers its children, and through a partitioned table, which
 * is not counted (`foreign_partition`) when a foreign partition is at any depth below it, as the
 * key cannot be made. The table's own rights are asked as well as each leaf's. The choice between
 * reading through the table and table by table is made from a catalog read that holds no lock, so
 * a partition attached or detached before the scan can make one table's count off by that
 * partition's rows, and one dropped before it makes its scan fail, naming it (as of 2026-12-11).
 *
 * **What a drop loses** (as of 2026-12-12): a question about a column the change drops, or drops and
 * adds again, counts the rows that hold a value in it, and one about a table the change drops counts
 * every row; both read the rows the drop deletes. A plain table (`relkind` `r`) is read over its own
 * rows, `FROM ONLY` it, whatever children it has, which are tables of their own with findings of
 * their own; it shares the table's scan with the table's other questions only when it has no
 * child, as only then `FROM ONLY` reads what the table reads. A partitioned table holds no row and
 * is counted over its local partitions, each `FROM ONLY`, summed, as any table with a foreign
 * descendant is, with these differences: a partition the change detaches first is not a leaf, with
 * whatever is below it, and for a dropped column neither is a partition the change drops as a table
 * of its own, which has a line of its own; a partition whose detach is pending is not a leaf for a
 * dropped column (the column stays on it) but is for a dropped table (it is dropped with it), the
 * number of partitions summed is told (`CountedRows.partitions`), and a partition in a schema the
 * gate does not compare (`CountInput.compared`) is the reason of the whole count
 * (`partition_not_compared`), its words in `CountedRows.problems`, which name the partition and the
 * table. The drop of a partitioned table with no foreign partition and no partition left out of the
 * sum has a query to copy, through the table.
 *
 * **The rows a check refuses** (as of 2026-12-12) are counted over the rows the statement checks:
 * through the table, its partitions and children included, for a plain table, an inheritance
 * parent and a partitioned table; `FROM ONLY` the table for a `NO INHERIT` check, whatever is below
 * it; over the table's local tables, summed as any such table is, when a foreign partition or child
 * is at any depth below it, as a foreign table's check is never verified (a `NO INHERIT` check on
 * such a table is still `FROM ONLY`). A partition whose detach is pending is left out, as the
 * statement leaves it out. The table is read `AS` the head's name of the table the check is on
 * (`CheckQuestion.alias`), and a check counts only the rows whose expression is false: NULL
 * passes. The check's print runs only when the target has what it refers to as the replay named it
 * (`not_same`), and an expression that fails on a row is `failed` with the SQLSTATE alone. A sum
 * over local tables says how many it was over, `CountedRows.partitions` for a partitioned table and
 * `CountedRows.tables` for any other, whose own table is one of them.
 *
 * **The rows a foreign key refuses** (as of 2026-12-12) are counted as PostgreSQL's own first check
 * counts them (`orphanScanSql`): the rows of the key's table whose key is set (`MATCH SIMPLE`: no
 * column NULL; `MATCH FULL`: some column not) for which no row of the table it points at holds an
 * equal key, each column compared by the key's own equality operator, each side cast to its input
 * type, under the referenced column's collation where the two columns differ. The key's table is
 * read `FROM ONLY` when it is a plain table, whose key its children never inherit, and through it
 * when it is partitioned, which is not counted (`foreign_partition`) when a foreign partition is at
 * any depth below it, as the key cannot be made; the referenced table is read `ONLY` when it is a
 * plain table, so a key held only by one of its children is an orphan, and through it when it is
 * partitioned. The role needs `SELECT` on the key's columns and on the referenced columns, and
 * row security on the referenced table withholds the count, naming it (`CountedRows.problems`). A
 * key to a table the change adds counts the rows that have a key, which the migration fails on
 * unless it fills that table first; the table and whether the change adds it are in
 * `CountedRows.referenced`. The key's equality operators run only when the target has them as the
 * replay named them (`not_same`).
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
 * | A column a key, a check or a foreign key reads is new | `new_column`, with words in `problems`                       |
 * | An expression, condition or check reads a renamed column | `renamed`, with words in `problems`                      |
 * | A column the change gives another type or generation expression | `not_same`, with words in `problems`               |
 * | A print's object the target lacks, or a name with other candidates | `not_same`, with words in `problems`           |
 * | A key's expression or condition, or a check, fails on a row | `failed`, with the SQLSTATE's words in `problems`, no value |
 * | A class whose equality the count cannot follow, or a foreign key over a period | `operator_class`, with words in `problems` |
 * | A key column of a table not compared, of another type on the target | `not_same`, with words in `problems`           |
 * | A key or a foreign key on a partitioned table with a foreign partition | `foreign_partition`                         |
 * | The target lacks the table or a column              | `failed`, with words in `problems`                             |
 * | A leaf of a drop is in a schema not compared        | `partition_not_compared`, with words in `problems`             |
 * | A text made an integer, on a target with no `pg_input_is_valid` (as of 2026-12-20) | `no_safe_test`, with words in `problems`, the major version in them |
 * | A column of a label's type is in a schema not compared (as of 2026-12-18) | `column_not_compared`, with words in `problems` |
 * | A column holds a label's type in a range, multirange or composite (as of 2026-12-18) | `nested_type`, with words in `problems` |
 * | A scan of a label's table gives no number (as of 2026-12-18) | the reason of the first such scan, with its table in `leafNames` |
 * | The role may not read it, or not use its schema     | `no_read_right`; for a leaf of the table, with its name in `leafNames`; for the table a foreign key points at, with its name in `problems` |
 * | The role may not run a function a key's expression or a check calls | `no_read_right`, with words in `problems`      |
 * | The role may not read an identity column's sequence (as of 2026-12-20) | `no_read_right`, with the sequence's name in `problems` |
 * | An identity column's sequence is not found, or its last value not understood | `failed`, with words in `problems`      |
 * | Row security shows the role only some rows          | `row_security`; for the table a foreign key points at, with its name in `problems` |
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
 * table (`countedRows`), but for the drop of a partitioned table that has no foreign partition,
 * leaves none out and holds no partition whose detach is pending (`sumOf`). It has the same reasons
 * for each of its leaves (`row_security`, `time_limit`, `gave_way`, `locked`, `replica_conflict`,
 * `failed`), the first leaf not counted deciding. A sum of the leaves that no number of the record
 * can hold exactly is `failed`, naming the leaf.
 *
 * A failure that has no code of the server's (a connection lost, a server that said nothing) ends
 * the session: the scans not yet read are `failed` with its words, and none is read after it.
 *
 * Every failure is a value; this never throws for what the target does.
 *
 * @param input - What the run has ({@link CountInput}).
 * @returns Each question's `rows`, the words for those that failed or name what they lack, the
 * names of the leaves of those not counted because of one, and how many partitions or tables the
 * sums of a partitioned table's drop or of a check were over ({@link CountedRows}); empty maps when
 * there is no question, and then nothing connects.
 */
export async function countRows(input: CountInput): Promise<CountedRows> {
  // 1. Nothing asked, nothing opened; a question not asked of the target has its answer already
  const settled = new Map<number, Answer>();
  const questions: RowQuestion[] = [];
  for (const question of input.questions) {
    if (isReferringQuestion(question) && question.unasked !== null) {
      settled.set(question.finding, unanswered(question, { ...question.unasked, over: false }));
    } else {
      questions.push(question);
    }
  }
  if (questions.length === 0) return resultOf(input.questions, settled);

  // 2. The budget: the time all the counts may take, from now
  const now = input.now ?? (() => performance.now());
  const deadline = now() + input.limitSeconds * 1000;
  const budget = {
    left: () => deadline - now(),
    environment: input.environment,
    compared: input.compared
  };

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

// The eight maps a count gives, from each question's answer: every question has a `rows`, a count
// that failed or names what it lacks has its words, one owed to a leaf its name, the sum over a
// table's partitions or local tables says how many, a foreign key counted names the table it
// points at, a label counted names the columns it was read in, and a narrower type counted carries
// what its question read of the head that PostgreSQL tries again (as of 2026-12-20; a count not made
// carries none); a question with no answer (which a count never leaves) is failed
function resultOf(
  questions: readonly RowQuestion[],
  answers: ReadonlyMap<number, Answer>
): CountedRows {
  const rows = new Map<number, FindingRows>();
  const problems = new Map<number, Words>();
  const leafNames = new Map<number, string>();
  const partitions = new Map<number, number>();
  const tables = new Map<number, number>();
  const referenced = new Map<number, ReferencedTable>();
  const labels = new Map<number, LabelCount>();
  const checkedAgain = new Map<number, CheckedAgain>();
  for (const question of questions) {
    const answer = answers.get(question.finding) ?? {
      rows: notCountedRows(question, 'failed'),
      problem: ['no count was made of it']
    };
    rows.set(question.finding, answer.rows);
    if (answer.problem !== undefined) problems.set(question.finding, answer.problem);
    if (answer.leaf !== undefined) leafNames.set(question.finding, answer.leaf);
    if (answer.partitions !== undefined) partitions.set(question.finding, answer.partitions);
    if (answer.tables !== undefined) tables.set(question.finding, answer.tables);
    if (answer.referenced !== undefined) referenced.set(question.finding, answer.referenced);
    if (answer.label !== undefined) labels.set(question.finding, answer.label);
    if (question.counted === 'not_fitting' && answer.rows.notCounted === null) {
      checkedAgain.set(question.finding, question.checkedAgain);
    }
  }
  return { rows, problems, leafNames, partitions, tables, referenced, labels, checkedAgain };
}
