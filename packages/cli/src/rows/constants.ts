// The rows area's named settings: how many rows the query to copy lists, how long all the counts of
// a run may take and the range a team may set it in, and how a count gives way to the target's
// other sessions (as of 2026-12-10), the path the reads of keys and checks run under (as of
// 2026-12-11), and the names the answer of a scan is read by (as of 2026-12-12 the one of a check and
// of a foreign key too)

import { PINNED_SEARCH_PATH } from '../snapshot/constants.ts';

/**
 * The most rows the query a finding gives to copy lists (100). Enough to see which rows are meant
 * and what they share, and never a table's worth of rows read into someone's terminal when they
 * run it on the target.
 */
export const QUERY_ROW_LIMIT = 100;

/**
 * The time all the counts of one run may take together, in seconds (60), when `--rows-time-limit`
 * is not given. It bounds what counting adds to a deploy job, which waits for the gate before it
 * migrates. It is not what keeps a count from holding up the target's other sessions: the read
 * that gives way does (`WATCH_INTERVAL_MILLIS`), so the limit only answers how long the job may
 * wait. A team with large tables raises it.
 */
export const DEFAULT_ROWS_TIME_LIMIT_SECONDS = 60;

/**
 * The whole numbers of seconds `--rows-time-limit` takes. A limit is a time, so it is at least 1,
 * and at most an hour, far above the default, so that a team with large tables can raise the
 * limit and still have one.
 */
export const ROWS_TIME_LIMIT_RANGE = {
  /** The shortest time limit, in seconds (1). */
  min: 1,
  /** The longest time limit, in seconds (3600: an hour). */
  max: 3600
};

/**
 * How long a count waits for a lock on a table before it gives up as `locked`, in milliseconds
 * (1000: a second). Short, because a count that waits for a lock is queued, and every query that
 * arrives on the table after it queues behind it: waiting would hold up the very sessions the
 * count must not hold up.
 */
export const ROWS_LOCK_TIMEOUT_MILLIS = 1000;

/**
 * How often the second connection checks whether a session waits on the count, in milliseconds
 * (500: half a second). It is the most another session waits for a count, besides the time the
 * cancel itself takes.
 */
export const WATCH_INTERVAL_MILLIS = 500;

/**
 * The statement a read of the target starts with to resolve every name as the replay printed it
 * (as of 2026-12-11): the search path of the snapshot's prints (`PINNED_SEARCH_PATH`) for the
 * read's own transaction, so a function, operator, type or collation outside `pg_catalog` is found
 * by the schema it was printed with and `pg_catalog` is searched first. `SET LOCAL`, so it ends
 * with the read's transaction.
 */
export const PIN_SEARCH_PATH = `SET LOCAL search_path = ${PINNED_SEARCH_PATH};`;

/**
 * The statements the query a person copies for a duplicate opens with (as of 2026-12-11): a
 * read-only transaction, and in it the same path (`PIN_SEARCH_PATH`), as a path of theirs that
 * names another schema before `pg_catalog` can make `lower(email)` call another `lower` (run on
 * PostgreSQL 15 to 18: with `public.lower(text)` and the path `public, pg_catalog`, the call is
 * `public.lower`). The transaction keeps the path from lasting in their session, and the query
 * from writing; `CLOSE_PINNED_READ` ends it.
 */
export const OPEN_PINNED_READ = `BEGIN READ ONLY;\n${PIN_SEARCH_PATH}`;

/** The statement that ends the transaction `OPEN_PINNED_READ` opens, and with it the path. */
export const CLOSE_PINNED_READ = 'COMMIT;';

/**
 * The name the scan of a table gives the count of its rows (`table_rows`). The answer to a
 * question that counts every row is this column, and the answer to any other question comes with
 * the rows the table held when it was read (`answerColumn` names the rest).
 */
export const TABLE_ROWS_COLUMN = 'table_rows';

/**
 * The name the scan of a check, or of a foreign key, gives the count of the rows that break it
 * (`count`, as of 2026-12-12), beside the table's rows (`TABLE_ROWS_COLUMN`): such a scan holds one
 * question, so its answer needs no `q<finding>` column to be found by.
 */
export const COUNT_COLUMN = 'count';
