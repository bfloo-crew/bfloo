// Why a read of the target gave no rows, said as the record says it: one of the reasons a finding
// has no number, and, for the one the record leaves to the text, the server's own words, except
// for a scan of a key that evaluates an expression or a condition on each row, or of a check that
// evaluates its expression or of a foreign key that compares its key with the referenced rows,
// whose words are the SQLSTATE's alone (as of 2026-12-11, a check's and a foreign key's as of
// 2026-12-12). Pure (as of 2026-12-10)

import type { WatchedRead } from '@bfloo/database/connection/watched';
import { conditionOf } from '@bfloo/error-code';
import { say, type Words } from '@bfloo/words';

import type { NotCountedReason } from '../review/types.ts';
import type { Evaluating } from './types.ts';

// What a watched read that gave rows holds, so a read that did not is told by what it lacks
interface Answered {
  rows: unknown;
}

/** A watched read that gave no rows: it gave way, or it failed. */
export type Unanswered = Exclude<WatchedRead, Answered>;

/**
 * The words of a question the catalog's answer cannot be read for (as of 2026-12-11): too few rows,
 * or a row that is not what the query gives. Both catalog reads use it, the rights query
 * (`rightsOf`) and the leaves' (`leavesOf`).
 */
export const ANSWER_NOT_UNDERSTOOD: Words = [
  `the server's answer to what the role may read was not understood`
];

/** What a read that gave no rows says of the finding it was for. */
export interface NotCounted {
  /** The reason the record gives. */
  reason: NotCountedReason;
  /**
   * The server's own phrase for a read that `failed` (the failure's `what`: it opens with a lower
   * case letter or a marked name, and has no full stop), or the words of a reason of a count of
   * duplicates, which name the column, the class or the collation (`new_column`, `not_same`,
   * `operator_class`, as of 2026-12-11), or the right a scan of a key's expression lacked
   * (`no_read_right`, which then names a function as well as a column), or the major version a
   * text made an integer cannot be tested on (`no_safe_test`, as of 2026-12-20); left out for every
   * other reason, which the record's code says whole.
   */
  problem?: Words;
  /**
   * The leaf table the read was of, `public.fp1`, when the question is counted leaf by leaf
   * because its table has a foreign partition or child (as of 2026-12-11); the text names it
   * before the reason. Left out for any other read; `notCountedOf` never sets it.
   */
  leaf?: string;
  /**
   * Whether the session can be read no more: the failure has no code of the server's, so it is of
   * the connection or of the client's own wait (a connection lost, a server that said nothing), and
   * the next read would fail the same. `false` for a read that gave way and for any failure the
   * server coded.
   */
  over: boolean;
}

// The reasons the server's codes give: a lock the read could not take within its limit, a statement
// past its time, and a read a replica cancelled to apply changes
const REASONS = new Map<string, NotCountedReason>([
  ['55P03', 'locked'],
  ['57014', 'time_limit'],
  ['40001', 'replica_conflict']
]);

/**
 * Says why a watched read gave no rows, as the record does.
 *
 * | The read                                       | The reason           |
 * | ---------------------------------------------- | -------------------- |
 * | gave way to a session that waited on it        | `gave_way`           |
 * | failed with `55P03`: a lock not taken in time  | `locked`             |
 * | failed with `57014`: past its time limit       | `time_limit`         |
 * | failed with `40001`: cancelled by the replica  | `replica_conflict`   |
 * | failed with any other code, or none            | `failed`, with words |
 *
 * @param read - What the session answered, which is no rows.
 * @returns The reason, the server's words when it is `failed`, and whether the session is over.
 */
export function notCountedOf(read: Unanswered): NotCounted {
  // 1. A read that gave way, as another session needed what it read
  if ('gaveWay' in read) {
    return { reason: 'gave_way', over: false };
  }

  // 2. A failure the server coded with one of the three that are told apart
  const reason = read.code === undefined ? undefined : REASONS.get(read.code);
  if (reason !== undefined) {
    return { reason, over: false };
  }

  // 3. Any other failure, in the server's words; with no code of the server's it is of the
  // connection, which the next read would meet again
  return { reason: 'failed', problem: read.problem.what, over: read.code === undefined };
}

// The SQLSTATE of a statement that needs a right its role lacks, as running a function it may not
const INSUFFICIENT_PRIVILEGE = '42501';

// The classes of SQLSTATE a value on a row can raise, and no other: a data exception (22), an
// integrity constraint violation (23), the cardinality of a subquery (21), an error of an SQL
// routine (2F), of a function's own call (38, 39: an external routine) or one it raises itself
// (P0). Only an error of one of them is told as failing on a row; any other class (a connection,
// a transaction's state, an object dropped between the check and the scan, a feature, resources,
// the operator's intervention, an internal error) is the server's, not the row's (as of 2026-12-11)
const ROW_CLASSES = new Set(['21', '22', '23', '2F', '38', '39', 'P0']);

// The shape of a SQLSTATE: five characters of digits and upper case letters. A code of another
// shape is no SQLSTATE but a code of the client's or a socket's (`ECONNRESET`, `ETIMEDOUT`, a TLS
// code), so of the connection
const SQLSTATE_SHAPE = /^[0-9A-Z]{5}$/;

// What the words call a scan that evaluates a whole thing and no part of a key (as of 2026-12-12):
// a check, or a foreign key's comparison of its key with the referenced rows; a key's expression or
// condition is named as the key's own
const EVALUATED_WHOLE = new Map<Evaluating, string>([
  ['check', 'the check'],
  ['foreign key', 'the foreign key']
]);

// The class of a SQLSTATE: its first two characters
function classOf(code: string): string {
  return code.slice(0, 2);
}

// A SQLSTATE as it is told: the code, and the condition's name where it has words (`22P02, invalid
// text representation`), never anything the server wrote of its own
function codeWords(code: string): string {
  const name = conditionOf(code);
  return name === undefined ? code : `${code}, ${name}`;
}

/**
 * Says why a scan of a key that has an expression or a condition gave no rows, as the record
 * does, but never in the server's own words (as of 2026-12-11): the message and the detail of an
 * error raised while a key or a condition is evaluated on a row can quote the row's value
 * (`invalid input syntax for type integer: "abc"`), and neither the text nor the record ever shows
 * a value. The error is named by its SQLSTATE alone. The scan of a check (`evaluating` `check`, as
 * of 2026-12-12) is told the same, naming `the check` where a key's words say `the key's
 * expression`: `the check fails on a row (22012, division by zero): the migration fails on it too`.
 * So is the scan of a foreign key (`evaluating` `foreign key`, as of 2026-12-12), naming `the
 * foreign key`.
 *
 * | The read                                                              | The reason and words                                                                                  |
 * | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
 * | gave way, or failed with `55P03`, `57014` or `40001`                  | as {@link notCountedOf}                                                                               |
 * | failed with `42501`: a right the role lacks (a function it may not run) | `no_read_right`, with its own words                                                                  |
 * | failed with a code of a class a row can raise (21, 22, 23, 2F, 38, 39, P0) | `failed`: `the key's expression fails on a row (22P02, invalid text representation): the migration fails on it too` |
 * | failed with any other SQLSTATE                                        | `failed`: `the server stopped the count (53200, out of memory)`                                        |
 * | failed with a code that is no SQLSTATE (`ECONNRESET`)                 | `failed`: `the connection failed (ECONNRESET)`, and the session is over                                |
 * | failed with no code of the server's                                   | as {@link notCountedOf}: of the connection, with its words, which hold no value                       |
 *
 * @param read - What the session answered, which is no rows.
 * @param evaluating - What the scan evaluates on each row, which the words name: a key's
 * `expression`, its `condition`, or `expression or condition` for a key that has both; the
 * `check`; or the `foreign key`.
 * @returns The reason, the words (the SQLSTATE's, never the server's) and whether the session is
 * over.
 */
export function notCountedByEvaluationOf(read: Unanswered, evaluating: Evaluating): NotCounted {
  // 1. What the read already sorts, and a failure with no code of the server's, are as for any read
  const sorted = notCountedOf(read);
  if (!('code' in read) || read.code === undefined || sorted.reason !== 'failed') return sorted;

  // 2. A right the role lacks: a function the key, the check or the foreign key calls that it may
  // not run, or a column it may not read, so the words name both, not the table
  const whole = EVALUATED_WHOLE.get(evaluating);
  const subject = whole ?? 'the key';
  if (read.code === INSUFFICIENT_PRIVILEGE) {
    return {
      reason: 'no_read_right',
      problem: say`the gate's role may not run a function ${subject} uses or read a column it reads`,
      over: false
    };
  }

  // 3. A code that is no SQLSTATE is of the connection, which the next read would meet again; its
  // message is left out, as it is for any code of the evaluation
  if (!SQLSTATE_SHAPE.test(read.code)) {
    return { reason: 'failed', problem: say`the connection failed (${read.code})`, over: true };
  }

  // 4. A class a value on a row can raise: the key or the check was evaluated on a row, and the
  // migration's own index build or check fails on it too
  if (ROW_CLASSES.has(classOf(read.code))) {
    const failing = whole ?? `the key's ${evaluating}`;
    return {
      reason: 'failed',
      problem: say`${failing} fails on a row (${codeWords(read.code)}): the migration fails on it too`,
      over: false
    };
  }

  // 5. Any other SQLSTATE is the server's own, no failure on a row
  return {
    reason: 'failed',
    problem: say`the server stopped the count (${codeWords(read.code)})`,
    over: false
  };
}
