// Why a read of the target gave no rows, said as the record says it: one of the reasons a finding
// has no number, and, for the one the record leaves to the text, the server's own words. Pure (as
// of 2026-12-10)

import type { WatchedRead } from '@bfloo/database/connection/watched';
import type { Words } from '@bfloo/words';

import type { NotCountedReason } from '../review/types.ts';

// What a watched read that gave rows holds, so a read that did not is told by what it lacks
interface Answered {
  rows: unknown;
}

/** A watched read that gave no rows: it gave way, or it failed. */
export type Unanswered = Exclude<WatchedRead, Answered>;

/** What a read that gave no rows says of the finding it was for. */
export interface NotCounted {
  /** The reason the record gives. */
  reason: NotCountedReason;
  /**
   * The server's own phrase for a read that `failed` (the failure's `what`: it opens with a lower
   * case letter or a marked name, and has no full stop), or the words of a reason of a count of
   * duplicates, which name the column, the class or the collation (`new_column`, `not_same`,
   * `operator_class`, as of 2026-12-11); left out for every other reason, which the record's code
   * says whole.
   */
  problem?: Words;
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
