// What a server says of itself, read in a transaction that can change nothing: its version, the
// role and database the connection has, the database's encoding, whether the role is a superuser,
// and the TLS in use; and whether bfloo works with that version

import type { Client } from 'pg';

import { errorCode } from '@bfloo/error-code';

import { closeConnection } from './close.ts';
import { MAX_STATEMENT_TIMEOUT, PINNED_SEARCH_PATH } from './constants.ts';
import { explain, type Failure } from './explain.ts';
import { openConnection } from './open.ts';
import { placeOf, type Settings } from './settings.ts';

/** What a server says of itself and of the connection, as {@link readServer} reads it. */
export interface ServerFacts {
  /** Its version as a number, such as `160004` for 16.4: `server_version_num`. */
  versionNumber: number;
  /** Its version as it names it, the first word of `server_version`, such as `16.4`. */
  version: string;
  /** The role the connection is logged in as: `current_user`. */
  role: string;
  /** The database the connection is on: `current_database()`. */
  database: string;
  /** Whether the role is a superuser, as the server reports it: `is_superuser`. */
  superuser: boolean;
  /**
   * The TLS version the server reports for its side of the session, as PostgreSQL names it
   * (`TLSv1.3`); `null` when it reports none. Behind a pooler, the pooler's own session to the
   * server may be plain while bfloo's to the pooler is encrypted, so this alone never says a
   * connection is unencrypted: its TLS mode does.
   */
  tls: string | null;
  /**
   * The encoding of the database the connection is on, as PostgreSQL names it (`UTF8`, `LATIN1`,
   * `SQL_ASCII`): `server_encoding` (as of 2026-12-11).
   */
  encoding: string;
}

// The row the server answers with, each field as PostgreSQL types it
interface FactsRow {
  version_number: number;
  version: string;
  role: string;
  database: string;
  encoding: string;
  superuser: string;
  ssl: boolean | null;
  tls: string | null;
}

// What every role may read of the server and of its own session, as one row whatever
// pg_stat_ssl holds: it shows a session's own row to anyone, and its fields are null without one
const FACTS = `SELECT current_setting('server_version_num')::int AS version_number,
       current_setting('server_version') AS version,
       current_user AS role,
       current_database() AS database,
       current_setting('server_encoding') AS encoding,
       current_setting('is_superuser') AS superuser,
       (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl,
       (SELECT version FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls`;

// Whether pg gave up waiting on the server, its own time limit reached: it says so in words, with
// no code, and the connection is then left waiting on an answer that may never come
function timedOut(error: unknown): boolean {
  return errorCode(error) === undefined && error instanceof Error && /timeout/i.test(error.message);
}

/** The PostgreSQL major versions a program works with, the ends included. */
export interface VersionRange {
  /** The oldest major version, such as `15`. */
  from: number;
  /** The newest major version, such as `18`; the same as `from` for one version alone. */
  to: number;
}

/**
 * Reads the major version from a `server_version_num`, for a caller that holds the number and no
 * {@link ServerFacts}: `17` for 170004, and `16` for 160012, the minor never running into it.
 *
 * @param versionNumber - The server's `server_version_num` as a number.
 * @returns The major version, such as `17`.
 */
export function majorOfVersionNumber(versionNumber: number): number {
  // PostgreSQL 10 and later number a version as major * 10000 + minor
  return Math.floor(versionNumber / 10_000);
}

/**
 * Reads the major version a server runs from its `server_version_num`: `17` for 17.4, and `16` for
 * 16.12 (`160012`), the minor never running into it.
 *
 * @param server - What the server said of itself ({@link readServer}).
 * @returns The major version, such as `17`.
 */
export function majorOf(server: ServerFacts): number {
  return majorOfVersionNumber(server.versionNumber);
}

/**
 * Says why bfloo won't work with a server, when it runs a PostgreSQL outside the versions given:
 * what bfloo reads from it can't be trusted there.
 *
 * @param server - What the server said of itself ({@link readServer}).
 * @param settings - How it was reached, for its `host:port` in the message.
 * @param supported - The major versions bfloo works with ({@link VersionRange}): `from` and `to`
 * both 16 for 16 alone.
 * @returns The message, such as `db.example.com:5432 runs PostgreSQL 17.2: Bfloo supports
 * PostgreSQL 16.` (`PostgreSQL 15 to 18` for a range); `undefined` for a server bfloo works with.
 */
export function versionProblem(
  server: ServerFacts,
  settings: Settings,
  supported: VersionRange
): string | undefined {
  // 1. The server's major version, within the range or not
  const major = majorOf(server);
  if (major >= supported.from && major <= supported.to) {
    return undefined;
  }

  // 2. The refusal, naming the one version supported, or the range
  const works =
    supported.from === supported.to
      ? String(supported.from)
      : `${supported.from} to ${supported.to}`;
  return `${placeOf(settings)} runs PostgreSQL ${server.version}: Bfloo supports PostgreSQL ${works}.`;
}

/**
 * Runs work in a transaction that can change nothing, then rolls it back:
 * `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`, with `SET LOCAL
 * statement_timeout`, so the server itself also holds each statement in it to the limit given
 * (0 sets none: PostgreSQL turns the timeout off). A write in the work is refused by the server
 * (`25006`).
 *
 * Repeatable read gives every query in the work one snapshot of the database, taken at the first,
 * so a change another session commits meanwhile is not seen by the next query (a plain `READ ONLY`
 * transaction is read committed, and each query would see the database as it is when it starts).
 * That is what a read made of several queries needs (`readSnapshotIn`); `readServer` asks one
 * query and is unaffected. On a primary a read-only transaction at this level is never refused
 * for a conflict with another session's work (no serialization failure); on a hot standby, WAL
 * replay can cancel it (`40001`, "canceling statement due to conflict with recovery") after
 * `max_standby_streaming_delay`, and the read then fails like any other failed statement. It
 * takes no lock on a team's tables, so it can't make a busy database wait; a read holds only the
 * shared lock any query takes on what it reads (as of 2026-11-13).
 *
 * When a statement fails, the transaction is rolled back before the failure is thrown, the
 * connection left usable; except after pg's own time limit, when a `ROLLBACK` would wait as long
 * again on a server that isn't answering: the transaction is then left for the connection's end
 * to close, which the caller does.
 *
 * @typeParam Result - What the work gives.
 * @param client - An open connection, which stays open.
 * @param work - What to do in the transaction, with the same connection.
 * @param limit - How long each statement may take, in milliseconds, for the server to hold it to
 * (`Settings.limits.query`); a whole number from 0 to 2147483647, 0 for no limit. The number goes
 * into the statement as it is, so it is checked first.
 * @returns What the work gave.
 * @throws {Error} When the limit is not a whole number from 0 to 2147483647: a bug of the caller,
 * thrown before anything is sent to the server.
 * @throws {unknown} What `pg` throws when a statement fails, the work's own included.
 */
export async function readOnly<Result>(
  client: Client,
  work: (client: Client) => Promise<Result>,
  limit: number
): Promise<Result> {
  // 1. The limit, checked before it goes into SQL text: a wrong one is a bug of the caller
  if (!Number.isInteger(limit) || limit < 0 || limit > MAX_STATEMENT_TIMEOUT) {
    throw new Error(
      `A statement's time limit is a whole number of milliseconds from 0 to ${MAX_STATEMENT_TIMEOUT}, not ${limit}.`
    );
  }

  // 2. The transaction, one snapshot for all its queries; and, as its first message, the settings
  // every read of it starts with: the catalog's own search path, the string rules the snapshot's
  // prints were made under, and the server's own time limit on each statement in it
  await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  let result: Result;
  try {
    await client.query(
      `SET LOCAL search_path = ${PINNED_SEARCH_PATH}; SET LOCAL standard_conforming_strings = on; SET LOCAL statement_timeout = ${limit}`
    );

    // 3. The work; a failure rolled back before it is thrown, unless pg stopped waiting
    result = await work(client);
  } catch (error) {
    if (!timedOut(error)) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw error;
  }

  // 4. The transaction rolled back, the work done
  await client.query('ROLLBACK');
  return result;
}

/**
 * Reads what a server says of itself and of the connection ({@link ServerFacts}): the connection
 * opened (`openConnection`), one read-only transaction run ({@link readOnly}), and the connection
 * ended, whatever happened.
 *
 * A server that answers the question with an error, or with no row, as no PostgreSQL does, is
 * said so in words, apart from a connection that couldn't be made.
 *
 * @param settings - How the database is reached ({@link Settings}).
 * @returns What the server said; or why it couldn't be asked, in a person's words (`explain`: a
 * {@link Failure}).
 */
export async function readServer(
  settings: Settings
): Promise<{ server: ServerFacts } | { problem: Failure }> {
  // 1. The connection, or why it couldn't be opened
  const opened = await openConnection(settings);
  if ('problem' in opened) {
    return opened;
  }
  const { client } = opened;

  // 2. The facts, read in a transaction that changes nothing, a failure said in words, and the
  // connection ended either way
  let row: FactsRow | undefined;
  try {
    row = await readOnly(
      client,
      async (session) => {
        const { rows } = await session.query<FactsRow>(FACTS);
        return rows[0];
      },
      settings.limits.query
    );
  } catch (error) {
    return { problem: explain(error, settings, 'reading') };
  } finally {
    await closeConnection(client);
  }

  // 3. The facts as bfloo names them; the question always gets one row from PostgreSQL, so none
  // is a server that only looks like it
  if (row === undefined) {
    return {
      problem: {
        what: [`${placeOf(settings)} gave no answer to what it is`],
        next: ['check that it is a PostgreSQL server']
      }
    };
  }
  return {
    server: {
      versionNumber: row.version_number,
      version: row.version.split(' ')[0] ?? row.version,
      role: row.role,
      database: row.database,
      superuser: row.superuser === 'on',
      tls: row.ssl === true ? row.tls : null,
      encoding: row.encoding
    }
  };
}
