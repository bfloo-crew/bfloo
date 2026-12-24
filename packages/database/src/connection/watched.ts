// A read that gives way: one statement run in a read-only transaction on one connection, while a
// second connection watches it and cancels it the moment any other session waits on it, so a read
// of a database in use never holds up a schema change, nor the queries queued behind that. It knows
// nothing of any program's words, as `lock.ts` beside it, and both of its connections are opened
// as every connection is (`openConnection`)

import type { Client } from 'pg';

import { errorCode } from '@bfloo/error-code';
import { say } from '@bfloo/words';

import { closeConnection } from './close.ts';
import {
  CLIENT_CHECK_INTERVAL_MILLIS,
  MAX_STATEMENT_TIMEOUT,
  WATCH_CHECK_LIMIT_MILLIS,
  WATCHED_READ_MARGIN_MILLIS
} from './constants.ts';
import { explain, type Failure } from './explain.ts';
import { openConnection } from './open.ts';
import { readOnly } from './session.ts';
import { placeOf, type Settings } from './settings.ts';

/**
 * A session of two connections to one database: one that reads, one that watches it. Opened by
 * {@link openWatchedSession}, and closed by {@link WatchedSession.close}.
 */
export interface WatchedSession {
  /**
   * Runs one statement in a read-only transaction on the reading connection, while the watcher
   * cancels it the moment any other session waits on it: a schema change queued behind the read,
   * or a query queued behind that. The statement is held to the limits given
   * ({@link ReadLimits}), by the server and by the client's own wait.
   *
   * The transaction is `REPEATABLE READ READ ONLY` ({@link readOnly}), with `lock_timeout` and
   * `statement_timeout` set for it alone, and is rolled back whatever the statement does: a read
   * that failed, or gave way, leaves the connection ready for the next. The reads of one session
   * run one at a time, in the order asked. The statement takes no parameters, and is one statement:
   * it is sent as an extended query, so PostgreSQL itself refuses a text of several (`42601`), and
   * a `COMMIT` in a text can never end the read-only transaction. The transaction starts under the
   * search path `PINNED_SEARCH_PATH` ({@link readOnly}), so a statement needs no pin of its own.
   *
   * **Answers** (never thrown, a failure of the database included):
   *
   * | Answer              | When                                                           |
   * | ------------------- | -------------------------------------------------------------- |
   * | `{ rows }`          | The statement finished: its rows, as `pg` gives them           |
   * | `{ gaveWay: true }` | The watcher cancelled the statement, as a session waited on it |
   * | `{ problem, code }` | Anything else; `code` is the SQLSTATE when the server gave one |
   *
   * The values in `rows` are as `pg` parses them: a `bigint` and a `numeric` as text, a timestamp
   * as a `Date`. A `code` is PostgreSQL's: `55P03` for a lock the read could not take within
   * `lockMillis`, `57014` for a statement past `statementMillis`, `40001` for a read a replica
   * cancelled to apply changes, `25006` for a write the transaction refused; it is `undefined` for
   * a failure that has none (a connection lost, the client's own wait).
   *
   * A read must never run unwatched, so two failures end the reading connection, and the reads
   * after them answer the same problem: the watcher failing mid-read (its connection lost, or a
   * query of its own past `WATCH_CHECK_LIMIT_MILLIS`) gives the read up at once, its problem saying
   * so, and the client's own wait running out (the server said nothing within `statementMillis`
   * and `WATCHED_READ_MARGIN_MILLIS`) leaves a connection still waiting on the server. In both the
   * reading connection is destroyed, so the server ends the statement itself within about
   * `CLIENT_CHECK_INTERVAL_MILLIS` where it takes that check (as {@link openWatchedSession} says),
   * and otherwise by its own `statement_timeout`; the watcher is also asked to cancel it, as a last
   * effort.
   *
   * @param sql - The statement: one, with no parameters.
   * @param limits - How long it may take ({@link ReadLimits}).
   * @returns The answer.
   * @throws {Error} When a limit is not a whole number in its range: a bug of the caller, thrown
   * before anything is sent.
   */
  read(sql: string, limits: ReadLimits): Promise<WatchedRead>;

  /**
   * Ends both connections, and cancels the statement of a read in flight first, through the
   * watcher, as a server never notices that the client of a running statement has gone: a program
   * that is interrupted leaves no read behind on the database. A process that dies without closing
   * is covered by the server's own check of a client that has gone, set for each read's
   * transaction (`CLIENT_CHECK_INTERVAL_MILLIS`; {@link openWatchedSession} says where). Says
   * nothing and never fails, whatever state the connections are in, and again when called again. A
   * connection that answers nothing is waited for at most `CLOSE_LIMIT_MILLIS`, its socket
   * destroyed then; the reads after a close answer a problem.
   */
  close(): Promise<void>;
}

/** How long one watched read may take, each limit a whole number of milliseconds. */
export interface ReadLimits {
  /**
   * `statement_timeout` for this read, from 1 to `MAX_STATEMENT_TIMEOUT` (2147483647). It is also
   * the client's own wait for the answer, with `WATCHED_READ_MARGIN_MILLIS` more, so a server
   * that says nothing is not waited on for ever.
   */
  statementMillis: number;
  /**
   * `lock_timeout` for this read, from 0 to `MAX_STATEMENT_TIMEOUT`: how long the statement may
   * wait for a lock another session holds, before it fails with `55P03`. 0 sets none, as in
   * PostgreSQL.
   */
  lockMillis: number;
}

/**
 * What a watched read answered: its rows, that it gave way, or why it failed, as above
 * ({@link WatchedSession.read}).
 */
export type WatchedRead =
  | {
      /** The statement's rows, each a column's name and its value as `pg` gives it. */
      rows: Record<string, unknown>[];
    }
  | {
      /** `true`: the watcher cancelled the statement, as another session waited on it. */
      gaveWay: true;
    }
  | {
      /** Why the read failed, in a person's words. */
      problem: Failure;
      /** The SQLSTATE the server gave, such as `55P03`; `undefined` when the failure has none. */
      code: string | undefined;
    };

// The read's own transaction, as the watcher must name it to cancel it: the server process that
// runs it, and the transaction's start
interface Identity {
  pid: number;
  started: string;
}

// A watch on one read: a promise that settles, with what the watcher's query threw, when the
// watcher could not do its work (it never rejects, and stays unsettled for a watch that went well),
// and how it is stopped (the checks end, the one in flight is waited for, and whether the watcher
// cancelled the read is said)
interface Watch {
  failed: Promise<{ error: unknown }>;
  stop: () => Promise<{ cancelled: boolean }>;
}

// What a session holds and has learned, shared by its reads and its close: the settings and the two
// connections; how often the watcher asks; why the reading connection can read no more, once it
// can't (a read given up, or the session closed); the transaction of the read in flight; whether
// the watcher is known to answer nothing; and whether the server takes the check of a client that
// has gone, which each read then sets for itself
interface Held {
  settings: Settings;
  reader: Client;
  watcher: Client;
  everyMillis: number;
  retired: Failure | undefined;
  running: Identity | undefined;
  watcherLost: boolean;
  guarded: boolean;
}

// What the read's transaction gave: the statement's rows, or that the server gave no answer to
// which process runs it
type Outcome = { rows: Record<string, unknown>[] } | { unanswered: true };

/**
 * What a read's transaction says of itself, asked first inside it: the server process that runs it
 * (`pid`), and the transaction's start (`started`; `now()` is the start of the transaction, the
 * very value `pg_stat_activity.xact_start` shows) as seconds since 1970 in text. Text and an epoch,
 * never a `timestamptz`: `pg` would parse that into a `Date`, which holds milliseconds where the
 * server's start holds microseconds, and a text in the session's own date style and time zone is
 * read by another session in its own. Exported for the spec of {@link CANCEL}.
 */
export const IDENTITY = `SELECT pg_catalog.pg_backend_pid() AS pid,
  pg_catalog.extract('epoch'::pg_catalog.text, pg_catalog.now())::pg_catalog.text AS started`;

// Whether any session waits on the process of the read ($1). The wait of a session shows in
// `pg_stat_activity` only to its own role, to a superuser and to a member of `pg_read_all_stats`
// (measured on PostgreSQL 15 to 18, 2026-12-10), and the sessions that wait on a read are another
// role's, a migration's. So a role with that right asks `pg_stat_activity`, one look at each
// session's state; and a role without it asks `pg_locks`, which everyone reads, which is the whole
// lock table, once per check: the cost of one look at the lock table, as a monitoring query has.
// Each side is asked only when it is the one that sees (`CASE` runs only the branch taken). In
// both, `pg_blocking_pids`, which takes the lock manager's locks for a moment, is called only for
// a row that waits on a lock (`CASE` again, so the guard holds whatever order the planner picks).
// The watcher's session is outside the read's transaction and so outside its pinned path, and a
// role's own path may hold a schema others write to: so every function, table and type is written
// with `pg_catalog.`, every operator as `OPERATOR(pg_catalog.=)`, and every literal is cast to the
// type of the argument it is given to (as of 2026-12-23)
const WAITING = `SELECT CASE
  WHEN pg_catalog.pg_has_role(CURRENT_USER, 'pg_read_all_stats'::pg_catalog.name, 'USAGE'::pg_catalog.text) THEN EXISTS (
    SELECT 1 FROM pg_catalog.pg_stat_activity
    WHERE CASE WHEN wait_event_type OPERATOR(pg_catalog.=) 'Lock'::pg_catalog.text
      THEN $1::pg_catalog.int4 OPERATOR(pg_catalog.=) ANY (pg_catalog.pg_blocking_pids(pid)) END
  )
  ELSE EXISTS (
    SELECT 1 FROM pg_catalog.pg_locks
    WHERE CASE WHEN NOT granted
      THEN $1::pg_catalog.int4 OPERATOR(pg_catalog.=) ANY (pg_catalog.pg_blocking_pids(pid)) END
  )
END AS waiting`;

/**
 * The cancel, in one statement that names the transaction: the process (`$1`) and the transaction's
 * start (`$2`, the epoch text {@link IDENTITY} gave). Behind a transaction pooler the same server
 * process may serve another client by the time the cancel arrives, in another transaction, and then
 * the start differs, no row answers and nothing is cancelled. `pg_cancel_backend` gives true when it
 * signalled. Every name in it is written with `pg_catalog`, as the watcher's session has no pinned
 * path. Exported for its own spec.
 */
export const CANCEL = `SELECT pg_catalog.pg_cancel_backend(pid) AS cancelled FROM pg_catalog.pg_stat_activity
  WHERE pid OPERATOR(pg_catalog.=) $1::pg_catalog.int4
    AND pg_catalog.extract('epoch'::pg_catalog.text, xact_start) OPERATOR(pg_catalog.=) $2::pg_catalog.numeric`;

// Runs one query on a connection with `pg`'s own time limit for it. `pg` reads the limit from a
// `query_timeout` in the query's config, which `@types/pg`'s `QueryConfig` doesn't list, so the
// config is carried by a variable, which passes where a literal with the extra key would not. The
// query is sent as an extended one (`queryMode`, which `@types/pg` doesn't list either) when
// `single` says so, even with no values: PostgreSQL itself then refuses a text of more than one
// statement, which a simple query takes
function limited(
  client: Client,
  text: string,
  values: unknown[] | undefined,
  waitMillis: number,
  single = false
) {
  const config = {
    text,
    values,
    query_timeout: waitMillis,
    ...(single ? { queryMode: 'extended' } : {})
  };
  return client.query<Record<string, unknown>>(config);
}

// The rows of an answer to one statement; none for an answer that is none
function rowsOf(answer: unknown): Record<string, unknown>[] {
  if (
    typeof answer !== 'object' ||
    answer === null ||
    !('rows' in answer) ||
    !Array.isArray(answer.rows)
  ) {
    return [];
  }
  return answer.rows;
}

// The transaction an identity query answered with, or undefined for an answer that is none
function identityOf(row: unknown): Identity | undefined {
  if (typeof row !== 'object' || row === null || !('pid' in row) || !('started' in row)) {
    return undefined;
  }
  return typeof row.pid === 'number' && typeof row.started === 'string'
    ? { pid: row.pid, started: row.started }
    : undefined;
}

// Cancels the statement of a transaction, if the transaction is still the one named, through a
// connection other than the one that runs it; true when the server signalled it. A failure is
// thrown, for the caller to decide what it means
async function cancelling(watcher: Client, identity: Identity): Promise<boolean> {
  const answer = await limited(
    watcher,
    CANCEL,
    [identity.pid, identity.started],
    WATCH_CHECK_LIMIT_MILLIS
  );
  return answer.rows.some((row) => row.cancelled === true);
}

// Starts watching a read: every `everyMillis` the watcher asks whether any session waits on the
// transaction, and when one does, cancels it and stops. A check that fails ends the watching and
// is told by `failed`, as a read that nothing watches is not one to go on with
function watching(watcher: Client, identity: Identity, everyMillis: number): Watch {
  // 1. What the loop keeps: whether it was told to stop, whether it cancelled the read, the timer
  // of the next check and what wakes the loop from it, and the promise that tells a failure
  let stopped = false;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wake: () => void = () => {};
  let fail: (failure: { error: unknown }) => void = () => {};
  const failed = new Promise<{ error: unknown }>((settle) => {
    // The promise's own settle, kept to call when a check fails
    fail = settle;
  });

  // 2. The loop: one check after each wait, until stopped, until it cancels, or until a check
  // fails. It never rejects, so stopping can wait for it
  const loop = (async () => {
    while (!stopped) {
      // The wait, which a stop cuts short
      await new Promise<void>((resolve) => {
        wake = resolve;
        timer = setTimeout(resolve, everyMillis);
      });
      if (stopped) {
        break;
      }

      // The check, and the cancel when a session waits: unless the read ended while the check ran
      try {
        const asked = await limited(watcher, WAITING, [identity.pid], WATCH_CHECK_LIMIT_MILLIS);
        if (asked.rows[0]?.waiting === true && !stopped) {
          cancelled = await cancelling(watcher, identity);
        }
      } catch (error) {
        fail({ error });
        break;
      }
      if (cancelled) {
        break;
      }
    }
  })();

  // 3. Stopped on every path: the timer cleared, the wait cut short, and the check in flight
  // waited for, so no query of the watcher is left running when the read answers
  return {
    failed,
    stop: async () => {
      stopped = true;
      clearTimeout(timer);
      wake();
      await loop;
      return { cancelled };
    }
  };
}

// Whether the server takes `client_connection_check_interval`. PostgreSQL refuses it, with the
// code 22023 (`invalid_parameter_value`), on a platform that can't tell that a socket was closed:
// its check hook accepts only 0 where `WaitEventSetCanReportClosed()` is false, which is a build
// with neither epoll, kqueue nor a `poll` that has `POLLRDHUP`, such as PostgreSQL on Windows
// (`check_client_connection_check_interval`, read in the sources of PostgreSQL 15 to 18 on
// 2026-12-10). A server before 14 has no such setting (42704)
const CHECK_INTERVAL = `SET LOCAL client_connection_check_interval = ${CLIENT_CHECK_INTERVAL_MILLIS}`;

// What keeps a statement to the tables it names, whatever their owners do between two reads: a view
// or a foreign table that took a table's name is refused, and so is a table whose row security
// would run a policy for the role. A server has the first setting from 15.8, 16.4 and 17 on, and
// refuses the name before (42704); the second is every server's (as of 2026-12-24)
const TABLES_ALONE = `SET LOCAL restrict_nonsystem_relation_kind = 'view, foreign-table'; SET LOCAL row_security = off`;

// Why no session is opened on a server that lacks the first of them
const TABLES_NOT_KEPT: Failure = {
  what: say`the server is older than PostgreSQL 15.8 or 16.4, so it can't keep a read from a view put in a table's place`,
  next: say`update the server to its major's newest minor release`
};

// Whether the server takes a setting for a transaction: false when it refuses the value or has no
// such setting. It is asked in a transaction of its own, rolled back, so that nothing it sets
// outlives it: a setting made for a session would reach other clients behind a transaction pooler.
// Any other failure is thrown
async function takes(client: Client, setting: string): Promise<boolean> {
  await client.query('BEGIN');
  try {
    await client.query(setting);
    return true;
  } catch (error) {
    const code = errorCode(error);
    if (code === '22023' || code === '42704') {
      return false;
    }
    throw error;
  } finally {
    await client.query('ROLLBACK').catch(() => {});
  }
}

// Gives up the reading connection for good: its socket destroyed, as it waits on a statement the
// session will not wait for, and the reads after answer why
function retire(held: Held, why: Failure): WatchedRead {
  held.retired = why;
  held.reader.connection.stream.destroy();
  return { problem: why, code: undefined };
}

// One read, as `WatchedSession.read` says; it never rejects
async function readWatched(held: Held, sql: string, limits: ReadLimits): Promise<WatchedRead> {
  // 1. A session that gave up its reading connection, or was closed, says why
  if (held.retired !== undefined) {
    return { problem: held.retired, code: undefined };
  }

  // 2. The read: a read-only transaction whose own first statements set the lock limit and ask
  // which process and transaction it is, then the statement, watched. The client waits for the
  // statement's answer a little longer than the server does
  const waitMillis = Math.min(
    limits.statementMillis + WATCHED_READ_MARGIN_MILLIS,
    MAX_STATEMENT_TIMEOUT
  );
  let identity: Identity | undefined;
  let cancelled = false;
  let abandoned: { error: unknown } | undefined;
  try {
    const outcome = await readOnly<Outcome>(
      held.reader,
      async (session) => {
        // The lock limit, the statement kept to tables and, where the server takes it, the check of
        // a client that has gone, so a program that dies leaves no statement running, in one
        // message; then the transaction's name, for the watcher to cancel it by (the check is armed
        // from the next message on)
        const settings = [`SET LOCAL lock_timeout = ${limits.lockMillis}`, TABLES_ALONE];
        await session.query([...settings, ...(held.guarded ? [CHECK_INTERVAL] : [])].join('; '));
        const asked = await session.query<Record<string, unknown>>(IDENTITY);
        identity = identityOf(asked.rows[0]);
        if (identity === undefined) {
          return { unanswered: true };
        }
        held.running = identity;

        // The statement, with the watcher running beside it, whichever ends first: the answer,
        // or the watcher failing, which gives the read up with its connection destroyed so that
        // the transaction's rollback, next, fails at once instead of queuing behind the statement
        const watch = watching(held.watcher, identity, held.everyMillis);
        try {
          const statement = limited(session, sql, undefined, waitMillis, true);
          statement.catch(() => {});
          const first = await Promise.race([statement, watch.failed]);
          if ('error' in first) {
            abandoned = first;
            held.watcherLost = true;
            void cancelling(held.watcher, identity).catch(() => {});
            held.reader.connection.stream.destroy();
            throw first.error;
          }
          return { rows: rowsOf(first) };
        } finally {
          // The watching stopped before the transaction ends, so no check of it outlives it
          held.running = undefined;
          ({ cancelled } = await watch.stop());
        }
      },
      limits.statementMillis
    );

    // 3. A server that gave no answer to which process runs the read
    if ('unanswered' in outcome) {
      return {
        problem: {
          what: [`${placeOf(held.settings)} gave no answer to which session runs the read`],
          next: ['check that it is a PostgreSQL server']
        },
        code: undefined
      };
    }
    return { rows: outcome.rows };
  } catch (error) {
    // 4. A watcher that failed: the read is given up, and the session with it
    if (abandoned !== undefined) {
      const why = explain(abandoned.error, held.settings, 'reading');
      return retire(held, {
        what: say`the read was given up, as nothing could watch it: ${why.what}`,
        ...(why.next === undefined ? {} : { next: why.next })
      });
    }

    // 5. A read the watcher cancelled: the server says it as any cancel, `57014`, which the
    // watcher's own cancel is told from a statement past its limit by having been made
    const code = errorCode(error);
    if (cancelled && code === '57014') {
      return { gaveWay: true };
    }

    // 6. Any other failure, in words, with its code. A failure with no code that says "timeout" is
    // the client's own wait running out: the connection still waits on the server's answer, so it
    // is given up, and the statement, which may still run, is asked to stop through the watcher
    const problem = explain(error, held.settings, 'reading');
    if (code === undefined && problem.timedOut === true) {
      if (identity !== undefined) {
        void cancelling(held.watcher, identity).catch(() => {});
      }
      return retire(held, problem);
    }
    return { problem, code };
  }
}

// Closes a session, as `WatchedSession.close` says
async function shutDown(held: Held): Promise<void> {
  // 1. No read after this one, unless the reader was given up before, for a reason of its own
  held.retired ??= { what: ['the session was closed'] };

  // 2. The statement of a read in flight cancelled by the watcher, unless it is known to answer
  // nothing: a server leaves a running statement be when its client goes
  const { running } = held;
  if (running !== undefined && !held.watcherLost) {
    await cancelling(held.watcher, running).catch(() => {});
  }

  // 3. Both connections ended
  await Promise.all([closeConnection(held.reader), closeConnection(held.watcher)]);
}

// Refuses a limit that is no whole number in its range: it goes into SQL text as it is
function checkLimits({ statementMillis, lockMillis }: ReadLimits): void {
  if (
    !Number.isInteger(statementMillis) ||
    statementMillis < 1 ||
    statementMillis > MAX_STATEMENT_TIMEOUT
  ) {
    throw new Error(
      `A watched read's statement limit is a whole number of milliseconds from 1 to ${MAX_STATEMENT_TIMEOUT}, not ${statementMillis}.`
    );
  }
  if (!Number.isInteger(lockMillis) || lockMillis < 0 || lockMillis > MAX_STATEMENT_TIMEOUT) {
    throw new Error(
      `A watched read's lock limit is a whole number of milliseconds from 0 to ${MAX_STATEMENT_TIMEOUT}, not ${lockMillis}.`
    );
  }
}

/**
 * Opens a session for reads that give way ({@link WatchedSession}): two connections to the
 * database, opened one after the other (`openConnection`, TCP keep-alive on, as they sit idle
 * while the other works), the reading one first. Nothing is read yet.
 *
 * The watcher asks about every `watchEveryMillis` whether any session waits on the read in flight,
 * and only while a read runs. What it reads depends on the role. A role that can see other
 * roles' waits (a superuser, or a member of `pg_read_all_stats`) reads `pg_stat_activity`. Any
 * other role reads `pg_locks`, the whole lock table, once per check: the cost of one look at the
 * lock table, as a monitoring query has, which grows with the number of locks held, so a busy
 * primary wants a longer interval for such a role. `pg_blocking_pids`, which takes the lock
 * manager's locks for a moment, is called only for a row that waits on a lock. The cancel is
 * `pg_cancel_backend`, which a role may call on its own sessions, so the role needs no other
 * right, and it cancels only the read's own transaction: it names the server process and the
 * transaction's start in one statement, so behind a transaction pooler, where the same process may
 * serve another client by then, nothing else is ever cancelled.
 *
 * A program that dies without closing the session (killed, or exiting on a signal with no
 * cleanup) leaves a statement the server would run on, since a server never notices that the
 * client of a running statement has gone. So each read sets, for its own transaction alone
 * (`SET LOCAL`, never for the session: behind a transaction pooler that would reach other
 * clients), `client_connection_check_interval` to `CLIENT_CHECK_INTERVAL_MILLIS`, and the server
 * ends the statement of a client whose socket was closed within about that time. The server
 * refuses the setting on a platform that can't tell that a socket was closed (PostgreSQL on
 * Windows), and has none before PostgreSQL 14: that is found out here, once, in a transaction of
 * its own that is rolled back, and the reads set it only where it is accepted. Where it is not, a
 * dead program's statement ends only by its own `statement_timeout`.
 *
 * Each read is kept to tables, so what a caller learned of a name in one read holds in the next: a
 * view or a foreign table under that name by then, or a table with a policy for the role, is
 * refused with an error, and none of its owner's code runs. The system's own views are read as ever.
 *
 * **Problems** (never thrown, a connection that couldn't be made included):
 *
 * | `connection` | When                                                                          |
 * | ------------ | ----------------------------------------------------------------------------- |
 * | `read`       | The reading connection couldn't be opened, or the server failed the           |
 * |              | question whether it takes the check of a client that has gone (a refusal of   |
 * |              | the setting is no failure), or it can't keep a read to tables (PostgreSQL     |
 * |              | before 15.8 and 16.4); nothing is left open                                   |
 * | `watch`      | The watching connection couldn't be opened (a server near its                 |
 * |              | `max_connections`, a role with a connection limit of one); the reading one is |
 * |              | ended again, and nothing is left open                                         |
 *
 * @param settings - How the database is reached ({@link Settings}).
 * @param options - `watchEveryMillis`: how often the watcher asks, a whole number of milliseconds
 * from 1 to `MAX_STATEMENT_TIMEOUT`.
 * @returns The session, to close; or why it couldn't be opened, in a person's words (`explain`: a
 * {@link Failure}), and which of the two connections it was.
 * @throws {Error} When `watchEveryMillis` is no whole number in its range: a bug of the caller,
 * thrown before anything is opened.
 */
export async function openWatchedSession(
  settings: Settings,
  options: { watchEveryMillis: number }
): Promise<{ session: WatchedSession } | { problem: Failure; connection: 'read' | 'watch' }> {
  // 1. The interval, checked before any connection is made: a wrong one is a bug of the caller
  const everyMillis = options.watchEveryMillis;
  if (!Number.isInteger(everyMillis) || everyMillis < 1 || everyMillis > MAX_STATEMENT_TIMEOUT) {
    throw new Error(
      `A watch's interval is a whole number of milliseconds from 1 to ${MAX_STATEMENT_TIMEOUT}, not ${everyMillis}.`
    );
  }

  // 2. The reading connection, or why it couldn't be opened
  const opened = await openConnection(settings, { keepAlive: true });
  if ('problem' in opened) {
    return { problem: opened.problem, connection: 'read' };
  }

  // 3. Whether the server takes the check of a client that has gone, and whether it can keep a
  // statement to tables, without which no read is made; a failure of either question ends the
  // reading connection, so nothing is left open
  let guarded: boolean;
  let refused: Failure | undefined;
  try {
    guarded = await takes(opened.client, CHECK_INTERVAL);
    refused = (await takes(opened.client, TABLES_ALONE)) ? undefined : TABLES_NOT_KEPT;
  } catch (error) {
    guarded = false;
    refused = explain(error, settings, 'reading');
  }
  if (refused !== undefined) {
    await closeConnection(opened.client);
    return { problem: refused, connection: 'read' };
  }

  // 4. The watching connection; when it can't be opened the reading one is ended, so nothing is
  // left open
  const watcher = await openConnection(settings, { keepAlive: true });
  if ('problem' in watcher) {
    await closeConnection(opened.client);
    return { problem: watcher.problem, connection: 'watch' };
  }

  // 5. The session: its reads queued one behind another, as one connection runs one transaction
  // at a time, and its close made once however often it is called
  const held: Held = {
    settings,
    reader: opened.client,
    watcher: watcher.client,
    everyMillis,
    retired: undefined,
    running: undefined,
    watcherLost: false,
    guarded
  };
  let turn: Promise<unknown> = Promise.resolve();
  let closing: Promise<void> | undefined;
  return {
    session: {
      read: async (sql, limits) => {
        checkLimits(limits);
        const answered = turn.then(() => readWatched(held, sql, limits));
        turn = answered.catch(() => {});
        return await answered;
      },
      close: () => (closing ??= shutDown(held))
    }
  };
}
