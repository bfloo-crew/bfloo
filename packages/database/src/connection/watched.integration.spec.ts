// `openWatchedSession` and its reads against the run's PostgreSQL, on every major: a read answers
// its rows and sets its limits for itself alone, a lock it can't take and a statement past its
// limit are told by their codes, a read gives way to a session that waits on it, whichever right
// the role has to see other roles' waits (and a session that waits on something else, or on another
// transaction of the same server process, never makes it give way), the watcher asks about a
// session's lock wait only for sessions that wait on one and stops when the read ends, a watcher
// that fails gives the read up, a server that says nothing is waited for only as long as the
// statement's limit and the margin, and both connections end on every path, the statement of a read
// in flight cancelled first, and a statement whose client has gone with no word is ended by the
// server's own check, set for each read's transaction where the server takes it

import { describe, expect, onTestFinished, test } from 'bun:test';
import { createConnection, createServer, type Socket } from 'node:net';
import { Client } from 'pg';

import { errorCode } from '@bfloo/error-code';
import {
  type DatabaseConnection,
  describePostgres,
  eventually,
  freshDatabase,
  testRole
} from '@bfloo/test-harness';
import { asName, plain, say } from '@bfloo/words';

import { closedPort, cuttingRelay, settingsOf } from '../test/postgres.fixtures.ts';
import type { Settings } from './settings.ts';
import {
  CANCEL,
  IDENTITY,
  openWatchedSession,
  type ReadLimits,
  type WatchedRead,
  type WatchedSession
} from './watched.ts';

// A role's login, as `testRole` gives it
interface Login {
  user: string;
  password: string;
}

// The limits of a read no test here reaches: generous
const LIMITS: ReadLimits = { statementMillis: 10_000, lockMillis: 5000 };

// What a read that ran past its limit says to do, once connected: another session's lock, a busy
// server or the network may be why, as `explain` says it (as of 2026-12-23)
const WAIT_OR_LOOK = say`look in ${asName('pg_stat_activity')} and ${asName('pg_locks')} for another session's lock or a busy server, or check the network, then run it again`;

// How often the watcher asks in these specs, in milliseconds: short, so no test waits on it
const WATCH_EVERY = 50;

// Opens a session as the code under test does, or fails the test with why
async function open(settings: Settings): Promise<WatchedSession> {
  const opened = await openWatchedSession(settings, { watchEveryMillis: WATCH_EVERY });
  if (!('session' in opened)) {
    throw new Error(`Expected a session, got ${JSON.stringify(opened)}.`);
  }
  return opened.session;
}

// Runs work with a session, closed after it whatever happens, as the test's database refuses to be
// dropped while a session is on it
async function withSession<Result>(
  settings: Settings,
  work: (session: WatchedSession) => Promise<Result>
): Promise<Result> {
  const session = await open(settings);
  try {
    return await work(session);
  } finally {
    await session.close();
  }
}

// A plain connection to the test's database as a role, for the sessions the reads give way to; its
// errors left to the test's own checks
async function clientAs(connection: DatabaseConnection, login: Login): Promise<Client> {
  const client = new Client({
    host: connection.host,
    port: connection.port,
    database: connection.database,
    user: login.user,
    password: login.password
  });
  client.on('error', () => {});
  await client.connect();
  return client;
}

// Runs work with a plain connection as a role, ended after it whatever happens
async function withClient<Result>(
  connection: DatabaseConnection,
  login: Login,
  work: (client: Client) => Promise<Result>
): Promise<Result> {
  const client = await clientAs(connection, login);
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

// The superuser's login, as the test's server gives it
function superuserOf(connection: DatabaseConnection): Login {
  return { user: connection.user, password: connection.password };
}

// How many sessions of the program under test are on the test's database
async function sessionsOpen(sql: Client): Promise<number> {
  const { rows } = await sql.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND application_name = 'bfloo'`
  );
  return rows[0]?.n ?? -1;
}

// Waits until a statement of another session is asleep in `pg_sleep`: a statement that names a
// table has taken its locks by then
async function waitForSleep(sql: Client): Promise<void> {
  await eventually(async () => {
    const { rows } = await sql.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event = 'PgSleep'`
    );

    expect(rows).toHaveLength(1);
  });
}

// Waits until a session of the test's database waits on a lock
async function waitForALockWait(sql: Client): Promise<void> {
  await eventually(async () => {
    const { rows } = await sql.query(
      `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`
    );

    expect(rows).toHaveLength(1);
  });
}

// Waits until no session of the program under test is left on the test's database
async function waitForNoSessions(sql: Client): Promise<void> {
  await eventually(async () => {
    expect(await sessionsOpen(sql)).toBe(0);
  });
}

// What a read said of a failure, in words, or undefined for an answer that is no failure
function sentenceOf(answer: WatchedRead): string | undefined {
  return 'problem' in answer ? plain(answer.problem.what) : undefined;
}

// The code a read's failure carried; undefined for an answer with none, a failure or not
function codeOf(answer: WatchedRead): string | undefined {
  return 'code' in answer ? answer.code : undefined;
}

// Whether a read was given up because nothing could watch it
function givenUp(answer: WatchedRead): boolean {
  return (
    sentenceOf(answer)?.startsWith('the read was given up, as nothing could watch it: ') === true
  );
}

// A table `t` of three rows that one role owns, and another may read: what a read gives way for is
// a schema change, which only the owner may make
async function tableOfTwoRoles(
  connection: DatabaseConnection,
  sql: Client
): Promise<{ owner: Login; reader: Login }> {
  const owner = await testRole(connection, sql, 'owner');
  const reader = await testRole(connection, sql, 'reader');
  await sql.query('CREATE TABLE t (n int)');
  await sql.query('INSERT INTO t VALUES (1), (2), (3)');
  await sql.query(`ALTER TABLE t OWNER TO "${owner.user}"`);
  await sql.query(`GRANT SELECT ON t TO "${reader.user}"`);
  return { owner, reader };
}

// What the test's database says of the columns of `t`, in their order
async function columnsOfT(sql: Client): Promise<string[]> {
  const { rows } = await sql.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 't' ORDER BY ordinal_position`
  );
  return rows.map((row) => row.column_name);
}

// A long read of `t` in a session of the reader's, a schema change on `t` by the owner while it
// sleeps, what the read answered, whether the change went through, and what a read after it gave
async function readWhileAltered(
  connection: DatabaseConnection,
  sql: Client,
  owner: Login,
  readerSettings: Settings
): Promise<{ answer: WatchedRead; columns: string[]; again: WatchedRead }> {
  return await withClient(connection, owner, (changer) =>
    withSession(readerSettings, async (session) => {
      // The read, asleep with `t` locked for sharing; then the change, which queues behind it
      const read = session.read('SELECT count(*)::int AS n FROM public.t, pg_sleep(30)', LIMITS);
      await waitForSleep(sql);
      const changed = changer.query('ALTER TABLE t ADD COLUMN extra int');
      const answer = await read;
      await changed;
      return {
        answer,
        columns: await columnsOfT(sql),
        again: await session.read('SELECT count(*)::int AS n FROM public.t', LIMITS)
      };
    })
  );
}

// What the watcher's cancel does, sent over `sql` for a reader's connection that sleeps in its second
// transaction: with the identity of its first (`later`: the rows, none when nothing is cancelled),
// then with that of the second (`own`), and what the sleeping statement came to
async function cancelledByIdentity(
  sql: Client,
  reader: Client
): Promise<{ later: unknown[]; own: unknown[]; answer: unknown }> {
  // 1. Two transactions of one server process, one after the other, each named as a read names its
  // own; the second is left asleep
  const identities: unknown[][] = [];
  for (const end of ['ROLLBACK', 'SELECT 1']) {
    await reader.query('BEGIN');
    const { rows } = await reader.query<{ pid: number; started: string }>(IDENTITY);
    identities.push([rows[0]?.pid, rows[0]?.started]);
    await reader.query(end);
  }
  const asleep = reader.query('SELECT pg_sleep(30)').catch((error: unknown) => error);
  await waitForSleep(sql);

  // 2. The cancel with each identity, the first one's before the second's
  const [first, second] = identities;
  const { rows: later } = await sql.query(CANCEL, first);
  const { rows: own } = await sql.query(CANCEL, second);
  return { later, own, answer: await asleep };
}

// Makes a function of the test's own that counts its calls made for sessions of the test's
// database, named as the server's `pg_blocking_pids` and put first in the role's search path, where
// a check that resolved its names through the role's path would reach it in place of the server's;
// gives how many calls have been counted. A call for a session of another database is another
// test's, which a run makes at the same time, and not counted
async function countingBlockingCalls(sql: Client, role: string): Promise<() => Promise<number>> {
  await sql.query(`
    CREATE SCHEMA audit;
    CREATE SEQUENCE audit.calls;
    CREATE FUNCTION audit.pg_blocking_pids(integer) RETURNS integer[] LANGUAGE plpgsql AS $$
    BEGIN
      IF (SELECT datname FROM pg_catalog.pg_stat_activity WHERE pid = $1) = pg_catalog.current_database() THEN
        PERFORM pg_catalog.nextval('audit.calls');
      END IF;
      RETURN pg_catalog.pg_blocking_pids($1);
    END $$;
    GRANT USAGE ON SCHEMA audit TO "${role}";
    GRANT USAGE ON SEQUENCE audit.calls TO "${role}";
    ALTER ROLE "${role}" SET search_path = audit, pg_catalog`);
  return async () => {
    const { rows } = await sql.query<{ calls: number }>(
      'SELECT CASE WHEN is_called THEN last_value ELSE 0 END::int AS calls FROM audit.calls'
    );
    return rows[0]?.calls ?? -1;
  };
}

// Runs work while one session holds the table `other` locked and another waits for it: sessions
// that wait, on something that is not the read; both let go after
async function whileOneSessionWaits<Result>(
  connection: DatabaseConnection,
  sql: Client,
  work: () => Promise<Result>
): Promise<Result> {
  await sql.query('CREATE TABLE other (n int)');
  return await withClient(connection, superuserOf(connection), (holder) =>
    withClient(connection, superuserOf(connection), async (waiter) => {
      // The holder locks the table, and the waiter queues behind it
      await holder.query('BEGIN');
      await holder.query('LOCK TABLE other IN ACCESS EXCLUSIVE MODE');
      const waiting = waiter.query('SELECT * FROM other');
      await waitForALockWait(sql);

      // The work, then the holder let go, which lets the waiter through
      const result = await work();
      await holder.query('ROLLBACK');
      await waiting;
      return result;
    })
  );
}

// A read of a second, with the watcher asking about every 50 ms, while no session waits and while
// one waits on something else: how many calls of the role's own `pg_blocking_pids` the watcher had
// made after each, and what each read answered. The role sees only its own sessions' waits, or, with
// `statsReader`, every session's
async function callsWhileReading(
  connection: DatabaseConnection,
  sql: Client,
  statsReader: boolean
): Promise<{
  quiet: { calls: number; answer: WatchedRead };
  busy: { calls: number; answer: WatchedRead };
}> {
  // 1. The role, with the counting function in its path
  const reader = await testRole(connection, sql, 'reader');
  if (statsReader) {
    await sql.query(`GRANT pg_read_all_stats TO "${reader.user}"`);
  }
  const calls = await countingBlockingCalls(sql, reader.user);
  const second = 'SELECT 1 AS one FROM pg_sleep(1)';

  // 2. A read while no session waits, then one while a session waits on another table
  return await withSession(settingsOf(connection, undefined, reader), async (session) => {
    const quiet = { answer: await session.read(second, LIMITS), calls: await calls() };
    const busy = await whileOneSessionWaits(connection, sql, async () => ({
      answer: await session.read(second, LIMITS),
      calls: await calls()
    }));
    return { quiet, busy };
  });
}

// A read of half a second while a session waits on another table, by a role that sees only its
// own sessions: when the watcher's session last changed state, as the server shows it, once the
// read had answered, and whether it changed again in the next half second, as it would every 50 ms
// if the watcher had never stopped. The watcher's session is the role's one whose last statement
// looked at `pg_locks`
async function watcherAfterTheRead(
  connection: DatabaseConnection,
  sql: Client
): Promise<{ sawWatcher: boolean; keptAsking: boolean }> {
  const reader = await testRole(connection, sql, 'reader');
  const lastCheck = async (): Promise<string | undefined> => {
    const { rows } = await sql.query<{ at: string }>(
      `SELECT state_change::text AS at FROM pg_stat_activity
       WHERE usename = $1 AND datname = current_database() AND query LIKE '%pg_locks%'`,
      [reader.user]
    );
    return rows[0]?.at;
  };

  return await whileOneSessionWaits(connection, sql, () =>
    withSession(settingsOf(connection, undefined, reader), async (session) => {
      await session.read('SELECT 1 AS one FROM pg_sleep(0.5)', LIMITS);
      const whenEnded = await lastCheck();
      const keptAsking = await eventually(
        async () => {
          expect(await lastCheck()).not.toBe(whenEnded);
        },
        { timeout: 500 }
      ).then(
        () => true,
        () => false
      );
      return { sawWatcher: whenEnded !== undefined, keptAsking };
    })
  );
}

// What two reads answered while another session held the table `t` locked for the first: one that
// looked for the lock for 300 ms, then one after the lock had gone
async function readsAroundALock(
  connection: DatabaseConnection,
  sql: Client
): Promise<{ locked: WatchedRead; later: WatchedRead }> {
  await sql.query('CREATE TABLE t (n int)');
  const locked = await withClient(connection, superuserOf(connection), async (holder) => {
    await holder.query('BEGIN');
    await holder.query('LOCK TABLE t IN ACCESS EXCLUSIVE MODE');
    return await withSession(settingsOf(connection), (session) =>
      session.read('SELECT count(*) FROM public.t', { statementMillis: 10_000, lockMillis: 300 })
    );
  });

  // The holder has ended, and its lock with it
  const later = await withSession(settingsOf(connection), (session) =>
    session.read('SELECT count(*)::int AS n FROM public.t', LIMITS)
  );
  return { locked, later };
}

// A long read in a session through a relay, the link going silent while it sleeps, and the read
// asked again after the answer: the two answers
async function readsOverASilentLink(
  connection: DatabaseConnection,
  sql: Client,
  relay: Awaited<ReturnType<typeof cuttingRelay>>
): Promise<{ first: WatchedRead; second: WatchedRead }> {
  // The connection's own limit on a query is a minute: a read that waited on the connection again
  // would be told nothing for as long, past the test's own limit
  const settings = {
    ...settingsOf(connection),
    host: relay.host,
    port: relay.port,
    limits: { connect: 10_000, query: 60_000 }
  };
  return await withSession(settings, async (session) => {
    const read = session.read('SELECT pg_sleep(30)', { statementMillis: 2000, lockMillis: 300 });
    await waitForSleep(sql);
    // The link drops everything from here: the server's own cancel, at 2 seconds, never arrives
    relay.silence();
    const first = await read;
    return { first, second: await session.read('SELECT 1 AS one', LIMITS) };
  });
}

// A long read, the watcher's session ended by an administrator while it sleeps, and the read asked
// again after the answer: the two answers. The reading connection is given up, its socket
// destroyed, and the server ends the statement itself, as the client is gone
async function readsWithAWatcherEnded(
  connection: DatabaseConnection,
  sql: Client
): Promise<{ first: WatchedRead; second: WatchedRead }> {
  return await withSession(settingsOf(connection), async (session) => {
    const read = session.read('SELECT pg_sleep(30)', { statementMillis: 8000, lockMillis: 300 });
    await waitForSleep(sql);
    // The watcher: the one session of the program that is not asleep in the read's statement,
    // ended wherever it is, between two checks or in one (a state of `idle` would be missed by a
    // test that asks as often as the watcher does, in step with it)
    await sql.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = current_database() AND application_name = 'bfloo'
         AND wait_event IS DISTINCT FROM 'PgSleep'`
    );
    const first = await read;
    const second = await session.read('SELECT 1 AS one', LIMITS);
    return { first, second };
  });
}

// The check of a client that has gone, as a read sees it
const GONE_CLIENT_CHECK =
  "SELECT current_setting('client_connection_check_interval') AS gone_client_check";

// A long read by a role that sees only its own sessions, the process that made it dying with no
// word (every socket of the session closed, nothing sent, no cancel) while the statement sleeps:
// what the read answered, once no session of the program is left on the database
async function readWhoseProgramDies(
  connection: DatabaseConnection,
  sql: Client
): Promise<WatchedRead> {
  const reader = await testRole(connection, sql, 'reader');
  const relay = await cuttingRelay(connection, undefined);
  const settings = {
    ...settingsOf(connection, undefined, reader),
    host: relay.host,
    port: relay.port
  };
  return await withSession(settings, async (session) => {
    const read = session.read('SELECT pg_sleep(30)', { statementMillis: 25_000, lockMillis: 300 });
    await waitForSleep(sql);
    relay.cut();
    await waitForNoSessions(sql);
    return await read;
  });
}

// A setting a server refuses, by its name, with the SQLSTATE and the message its source gives
interface RefusedSetting {
  name: string;
  code: string;
  message: string;
}

// The check of a client that has gone, on a server that can't tell that a socket was closed
const NO_CHECK_INTERVAL: RefusedSetting = {
  name: 'client_connection_check_interval',
  code: '22023',
  message: 'invalid value for parameter "client_connection_check_interval": 1000'
};

// The setting that keeps a statement to tables, on a server from before it was made
const NO_RELATION_KINDS: RefusedSetting = {
  name: 'restrict_nonsystem_relation_kind',
  code: '42704',
  message: 'unrecognized configuration parameter "restrict_nonsystem_relation_kind"'
};

// What a server answers to a request for a setting it refuses: an ErrorResponse, then
// ReadyForQuery for a failed transaction
function refusal({ code, message }: RefusedSetting): Buffer {
  const field = (kind: string, text: string) => Buffer.from(`${kind}${text}\0`);
  const body = Buffer.concat([
    field('S', 'ERROR'),
    field('V', 'ERROR'),
    field('C', code),
    field('M', message),
    Buffer.from([0])
  ]);
  const length = Buffer.alloc(4);
  length.writeInt32BE(body.length + 4);
  return Buffer.concat([Buffer.from('E'), length, body, Buffer.from([0x5a, 0, 0, 0, 5, 0x45])]);
}

// A relay in front of the test's database that answers a request for the setting given as a server
// that refuses it does (`refusal`), and passes everything else on; the real server, a new release
// run on Linux, can't play one. How many requests it refused is `refusals()`. Closed when the test
// ends
async function refusingRelay(
  connection: DatabaseConnection,
  setting: RefusedSetting
): Promise<{ host: string; port: number; refusals: () => number }> {
  const sockets = new Set<Socket>();
  let refused = 0;
  const relay = createServer((client) => {
    const upstream = createConnection({ host: connection.host, port: connection.port });
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.on('error', () => {});
    }
    // A simple query (`Q`) that asks for it is answered here, and never reaches the server
    client.on('data', (chunk) => {
      if (chunk[0] === 0x51 && chunk.includes(`SET LOCAL ${setting.name}`)) {
        refused += 1;
        client.write(refusal(setting));
        return;
      }
      upstream.write(chunk);
    });
    upstream.on('data', (chunk) => client.write(chunk));
    upstream.on('close', () => client.destroy());
    client.on('close', () => upstream.destroy());
  });
  onTestFinished(async () => {
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise<void>((done) => relay.close(() => done()));
  });
  await new Promise<void>((done) => relay.listen(0, '127.0.0.1', done));
  const address = relay.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('The relay had no TCP address.');
  }
  return { host: '127.0.0.1', port: address.port, refusals: () => refused };
}

// Opens a session and says whether it opened, how many sessions of the program were on the database
// then, and closes it
async function openedAndCounted(
  connection: DatabaseConnection,
  sql: Client
): Promise<{ session: boolean; opened: number }> {
  const answer = await openWatchedSession(settingsOf(connection), {
    watchEveryMillis: WATCH_EVERY
  });
  const opened = await sessionsOpen(sql);
  if ('session' in answer) {
    await answer.session.close();
  }
  return { session: 'session' in answer, opened };
}

describePostgres(
  "the run's server",
  () => {
    describe('read', () => {
      test('answers the rows of the statement, its values as pg gives them', async () => {
        const { connection } = await freshDatabase();

        const answer = await withSession(settingsOf(connection), (session) =>
          session.read("SELECT 1 AS one, 2::bigint AS big, 'x'::text AS word", LIMITS)
        );

        expect(answer).toEqual({ rows: [{ one: 1, big: '2', word: 'x' }] });
      });

      test('runs in a read-only transaction of one snapshot, with its limits set for itself alone', async () => {
        const { connection } = await freshDatabase();
        const settings = `SELECT current_setting('transaction_read_only') AS read_only,
          current_setting('transaction_isolation') AS isolation,
          current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement,
          current_setting('client_connection_check_interval') AS gone_client_check`;

        const answers = await withSession(settingsOf(connection), async (session) => ({
          first: await session.read(settings, { statementMillis: 7000, lockMillis: 1234 }),
          second: await session.read(settings, { statementMillis: 9000, lockMillis: 0 })
        }));

        expect(answers).toEqual({
          first: {
            rows: [
              {
                read_only: 'on',
                isolation: 'repeatable read',
                lock: '1234ms',
                statement: '7s',
                gone_client_check: '1s'
              }
            ]
          },
          second: {
            rows: [
              {
                read_only: 'on',
                isolation: 'repeatable read',
                lock: '0',
                statement: '9s',
                gone_client_check: '1s'
              }
            ]
          }
        });
      });

      test('answers a write the transaction refuses with its code, and leaves the table as it was', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE kept (n int)');

        const answer = await withSession(settingsOf(connection), (session) =>
          session.read('INSERT INTO public.kept VALUES (1)', LIMITS)
        );

        expect({
          answer,
          rows: (await sql.query('SELECT count(*)::int AS n FROM kept')).rows
        }).toEqual({
          answer: { problem: expect.any(Object), code: '25006' },
          rows: [{ n: 0 }]
        });
      });

      test('leaves every transaction ended and the connection ready for the next read, whatever the first did', async () => {
        const { connection, sql } = await freshDatabase();

        const answers = await withSession(settingsOf(connection), async (session) => ({
          failed: await session.read('SELECT 1 / 0', LIMITS),
          next: await session.read('SELECT 7 AS seven', LIMITS),
          states: (
            await sql.query(
              `SELECT state FROM pg_stat_activity
               WHERE datname = current_database() AND application_name = 'bfloo'`
            )
          ).rows
        }));

        expect(answers).toEqual({
          failed: { problem: expect.any(Object), code: '22012' },
          next: { rows: [{ seven: 7 }] },
          states: [{ state: 'idle' }, { state: 'idle' }]
        });
      });

      test('runs the reads of one session one at a time, in the order asked', async () => {
        const { connection } = await freshDatabase();

        const answers = await withSession(settingsOf(connection), (session) =>
          Promise.all([
            session.read('SELECT pg_sleep(0.2), 1 AS n', LIMITS),
            session.read('SELECT 2 AS n', LIMITS),
            session.read('SELECT 3 AS n', LIMITS)
          ])
        );

        expect(answers).toEqual([
          { rows: [{ pg_sleep: '', n: 1 }] },
          { rows: [{ n: 2 }] },
          { rows: [{ n: 3 }] }
        ]);
      });

      test('answers the code of a lock it could not take within its limit, and reads on after', async () => {
        const { connection, sql } = await freshDatabase();

        const answers = await readsAroundALock(connection, sql);

        expect(answers).toEqual({
          locked: { problem: expect.any(Object), code: '55P03' },
          later: { rows: [{ n: 0 }] }
        });
      });

      test('answers the code of a statement past its limit, which is not giving way, and reads on after', async () => {
        const { connection } = await freshDatabase();

        const answers = await withSession(settingsOf(connection), async (session) => ({
          slow: await session.read('SELECT pg_sleep(5)', { statementMillis: 300, lockMillis: 300 }),
          later: await session.read('SELECT 1 AS one', LIMITS)
        }));

        expect(answers).toEqual({
          slow: {
            problem: {
              what: [
                `${connection.host}:${connection.port} answered, but a read did not finish in time`
              ],
              next: WAIT_OR_LOOK,
              code: '57014',
              timedOut: true
            },
            code: '57014'
          },
          later: { rows: [{ one: 1 }] }
        });
      });

      test('refuses a limit that is no whole number in its range, before anything is sent', async () => {
        const { connection } = await freshDatabase();

        await withSession(settingsOf(connection), async (session) => {
          await expect(
            session.read('SELECT 1', { statementMillis: 0, lockMillis: 1 })
          ).rejects.toThrow('whole number');
          await expect(
            session.read('SELECT 1', { statementMillis: 1.5, lockMillis: 1 })
          ).rejects.toThrow('whole number');
          await expect(
            session.read('SELECT 1', { statementMillis: 2_147_483_648, lockMillis: 1 })
          ).rejects.toThrow('whole number');
          await expect(
            session.read('SELECT 1', { statementMillis: 1, lockMillis: -1 })
          ).rejects.toThrow('whole number');
        });
      });
    });

    describe('giving way', () => {
      // The check that finds the waiting session differs by what the role may see: a role that is
      // neither a superuser nor a member of pg_read_all_stats sees no wait of another role's
      // session in pg_stat_activity (held on every major by the first of these), and the sessions
      // that wait on a read are another role's, a migration's
      test('gives way to another role waiting on it, as a role that sees only its own sessions', async () => {
        const { connection, sql } = await freshDatabase();
        const { owner, reader } = await tableOfTwoRoles(connection, sql);

        const result = await readWhileAltered(
          connection,
          sql,
          owner,
          settingsOf(connection, undefined, reader)
        );

        expect(result).toEqual({
          answer: { gaveWay: true },
          columns: ['n', 'extra'],
          again: { rows: [{ n: 3 }] }
        });
      });

      test('gives way to another role waiting on it, as a member of pg_read_all_stats', async () => {
        const { connection, sql } = await freshDatabase();
        const { owner, reader } = await tableOfTwoRoles(connection, sql);
        await sql.query(`GRANT pg_read_all_stats TO "${reader.user}"`);

        const result = await readWhileAltered(
          connection,
          sql,
          owner,
          settingsOf(connection, undefined, reader)
        );

        expect(result).toEqual({
          answer: { gaveWay: true },
          columns: ['n', 'extra'],
          again: { rows: [{ n: 3 }] }
        });
      });

      test('gives way to another role waiting on it, as a superuser', async () => {
        const { connection, sql } = await freshDatabase();
        const { owner } = await tableOfTwoRoles(connection, sql);

        const result = await readWhileAltered(connection, sql, owner, settingsOf(connection));

        expect(result).toEqual({
          answer: { gaveWay: true },
          columns: ['n', 'extra'],
          again: { rows: [{ n: 3 }] }
        });
      });

      test('gives way to a session of its own role waiting on it', async () => {
        const { connection, sql } = await freshDatabase();
        const reader = await testRole(connection, sql, 'reader');
        await sql.query('CREATE TABLE t (n int)');
        await sql.query(`ALTER TABLE t OWNER TO "${reader.user}"`);

        const result = await readWhileAltered(
          connection,
          sql,
          reader,
          settingsOf(connection, undefined, reader)
        );

        expect(result).toEqual({
          answer: { gaveWay: true },
          columns: ['n', 'extra'],
          again: { rows: [{ n: 0 }] }
        });
      });

      // The watcher's session is outside the read's transaction and its pinned path: its checks
      // resolve every name in PostgreSQL's own catalog, whatever path the role has, so a function
      // a role's own schema holds under the name of a built-in one is never called by them
      test("never calls a function of the role's own schema in place of a built-in one, as a role that sees only its own sessions", async () => {
        const { connection, sql } = await freshDatabase();

        const result = await callsWhileReading(connection, sql, false);

        expect({
          quiet: result.quiet,
          busy: { calls: result.busy.calls, answer: result.busy.answer }
        }).toEqual({
          quiet: { calls: 0, answer: { rows: [{ one: 1 }] } },
          busy: { calls: 0, answer: { rows: [{ one: 1 }] } }
        });
      });

      test("never calls a function of the role's own schema in place of a built-in one, as a member of pg_read_all_stats", async () => {
        const { connection, sql } = await freshDatabase();

        const result = await callsWhileReading(connection, sql, true);

        expect({
          quiet: result.quiet,
          busy: { calls: result.busy.calls, answer: result.busy.answer }
        }).toEqual({
          quiet: { calls: 0, answer: { rows: [{ one: 1 }] } },
          busy: { calls: 0, answer: { rows: [{ one: 1 }] } }
        });
      });

      // The cancel names the transaction: the server process and the start of its transaction,
      // never the process alone. Behind a transaction pooler the same process serves another
      // client's transaction by the time the cancel arrives; here one connection ends the
      // transaction it was named in and begins another on the same process
      test('cancels the transaction it was given, and never a later one of the same server process', async () => {
        const { connection, sql } = await freshDatabase();

        const { later, own, answer } = await withClient(
          connection,
          superuserOf(connection),
          (reader) => cancelledByIdentity(sql, reader)
        );

        expect({ later, own, code: errorCode(answer) }).toEqual({
          later: [],
          own: [{ cancelled: true }],
          code: '57014'
        });
      });

      // A watcher that never stopped would go on asking, every 50 ms, while a session waits
      test('asks no more once the read has ended', async () => {
        const { connection, sql } = await freshDatabase();

        const counted = await watcherAfterTheRead(connection, sql);

        expect(counted).toEqual({ sawWatcher: true, keptAsking: false });
      });
    });

    describe('a watcher that fails', () => {
      test('gives the read up at once, and the reads after answer the same problem', async () => {
        const { connection, sql } = await freshDatabase();

        const answers = await readsWithAWatcherEnded(connection, sql);

        expect({
          given: givenUp(answers.first),
          code: codeOf(answers.first),
          second: answers.second
        }).toEqual({ given: true, code: undefined, second: answers.first });

        // The server ended the given-up statement, whose client had gone, within a few seconds
        // and not at its limit of 8
        await waitForNoSessions(sql);
      });
    });

    describe('the client waiting on a server that says nothing', () => {
      test('answers that the server did not answer in time, once the limit and the margin have passed, and gives the connection up', async () => {
        const { connection, sql } = await freshDatabase();
        const relay = await cuttingRelay(connection, undefined);

        const answers = await readsOverASilentLink(connection, sql, relay);
        relay.cut();

        const timedOut: WatchedRead = {
          problem: {
            what: [`${relay.host}:${relay.port} answered, but a read did not finish in time`],
            next: WAIT_OR_LOOK,
            timedOut: true
          },
          code: undefined
        };

        expect(answers).toEqual({ first: timedOut, second: timedOut });
      }, 30_000);
    });

    describe("the server's check of a client that has gone", () => {
      test('ends the statement of a read whose program died with no word, within a few seconds, as a role that sees only its own sessions', async () => {
        const { connection, sql } = await freshDatabase();

        const answer = await readWhoseProgramDies(connection, sql);

        // Left to itself the sleeping statement would run for the half minute
        expect(typeof sentenceOf(answer)).toBe('string');
      });

      test('is set for the transaction of each read alone, and the session never carries it', async () => {
        const { connection } = await freshDatabase();

        const answers = await withSession(settingsOf(connection), async (session) => ({
          inRead: await session.read(GONE_CLIENT_CHECK, LIMITS),
          outside: await session.read(
            "SELECT current_setting('client_connection_check_interval') AS gone_client_check",
            LIMITS
          )
        }));

        expect(answers).toEqual({
          inRead: { rows: [{ gone_client_check: '1s' }] },
          outside: { rows: [{ gone_client_check: '1s' }] }
        });
      });

      // A statement of several parts is refused by the server itself, so a `COMMIT` in a text can
      // never end the read-only transaction; the next read is as read only as the first
      test('refuses a statement of several parts, and the transaction stays read only', async () => {
        const { connection } = await freshDatabase();

        const answers = await withSession(settingsOf(connection), async (session) => {
          const refused = await session.read(`COMMIT; ${GONE_CLIENT_CHECK}`, LIMITS);
          const next = await session.read(
            "SELECT current_setting('transaction_read_only') AS read_only",
            LIMITS
          );
          return {
            refused: codeOf(refused),
            next
          };
        });

        expect(answers).toEqual({
          refused: '42601',
          next: { rows: [{ read_only: 'on' }] }
        });
      });

      test('is left out of the reads where the server refuses it, found out once when the session opens', async () => {
        const { connection } = await freshDatabase();
        const relay = await refusingRelay(connection, NO_CHECK_INTERVAL);
        const settings = { ...settingsOf(connection), host: relay.host, port: relay.port };

        const answers = await withSession(settings, async (session) => ({
          first: await session.read(GONE_CLIENT_CHECK, LIMITS),
          second: await session.read(GONE_CLIENT_CHECK, LIMITS)
        }));

        expect({ answers, refusals: relay.refusals() }).toEqual({
          answers: {
            first: { rows: [{ gone_client_check: '0' }] },
            second: { rows: [{ gone_client_check: '0' }] }
          },
          refusals: 1
        });
      });

      // The refusing relay's code is the one the real server gives for a value the setting can't
      // take, which is also the code its platform check gives
      test('is refused by the real server, for a value it cannot take, with the code the refusing relay plays', async () => {
        const { sql } = await freshDatabase();

        await expect(sql.query('SET client_connection_check_interval = -1')).rejects.toMatchObject({
          code: '22023'
        });
      });
    });

    describe('a read kept to tables', () => {
      // A caller learns what a name is in one read and reads it in the next. A view under a table's
      // or a sequence's name by then would run the functions it calls as the role that reads
      test.each([
        { was: 'CREATE TABLE named (n int)', drop: 'DROP TABLE named' },
        { was: 'CREATE SEQUENCE named', drop: 'DROP SEQUENCE named' }
      ])(
        'refuses a view that took the name between two reads, running none of its code: $was',
        async ({ was, drop }) => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`${was};
            CREATE FUNCTION called() RETURNS int LANGUAGE plpgsql
              AS $$ BEGIN RAISE EXCEPTION 'the function ran'; END $$`);

          const answers = await withSession(settingsOf(connection), async (session) => {
            const before = await session.read(
              'SELECT count(*)::int AS n FROM public.named',
              LIMITS
            );
            await sql.query(`${drop}; CREATE VIEW named AS SELECT called() AS n`);
            return { before, after: await session.read('SELECT n FROM public.named', LIMITS) };
          });

          expect(answers).toEqual({
            before: { rows: [{ n: expect.any(Number) }] },
            after: { problem: expect.any(Object), code: '55000' }
          });
        }
      );

      test('refuses a table whose row security applies to the role, running no policy of it', async () => {
        const { connection, sql } = await freshDatabase();
        const reader = await testRole(connection, sql, 'reader');
        await sql.query(`CREATE TABLE kept (n int);
          CREATE FUNCTION called() RETURNS boolean LANGUAGE plpgsql
            AS $$ BEGIN RAISE EXCEPTION 'the function ran'; END $$;
          CREATE POLICY only_some ON kept USING (called());
          ALTER TABLE kept ENABLE ROW LEVEL SECURITY;
          INSERT INTO kept VALUES (1);
          GRANT SELECT ON kept TO "${reader.user}"`);

        const answer = await withSession(settingsOf(connection, undefined, reader), (session) =>
          session.read('SELECT n FROM public.kept', LIMITS)
        );

        expect(answer).toEqual({ problem: expect.any(Object), code: '42501' });
      });

      test("reads the system's own views as ever", async () => {
        const { connection } = await freshDatabase();

        const answer = await withSession(settingsOf(connection), (session) =>
          session.read(
            "SELECT count(*)::int AS n FROM pg_catalog.pg_settings WHERE name = 'port'",
            LIMITS
          )
        );

        expect(answer).toEqual({ rows: [{ n: 1 }] });
      });

      test('opens no session on a server too old to keep a read to tables, and leaves nothing open', async () => {
        const { connection, sql } = await freshDatabase();
        const relay = await refusingRelay(connection, NO_RELATION_KINDS);

        const answer = await openWatchedSession(
          { ...settingsOf(connection), host: relay.host, port: relay.port },
          { watchEveryMillis: WATCH_EVERY }
        );

        expect(answer).toEqual({
          problem: {
            what: [expect.stringContaining('older than PostgreSQL 15.8 or 16.4')],
            next: [expect.stringContaining('minor release')]
          },
          connection: 'read'
        });

        await waitForNoSessions(sql);
      });
    });

    describe('openWatchedSession', () => {
      test('opens the reading and the watching connections, named bfloo, and nothing is read yet', async () => {
        const { connection, sql } = await freshDatabase();

        const opened = await openedAndCounted(connection, sql);

        expect(opened).toEqual({ session: true, opened: 2 });
      });

      test('answers which connection could not be opened: the watching one, with the reading one ended again', async () => {
        const { connection, sql } = await freshDatabase();
        // A role that may hold one connection: the reading one takes it
        const limited = await testRole(connection, sql, 'limited');
        await sql.query(`ALTER ROLE "${limited.user}" CONNECTION LIMIT 1`);

        const answer = await openWatchedSession(settingsOf(connection, undefined, limited), {
          watchEveryMillis: WATCH_EVERY
        });

        expect(answer).toEqual({
          problem: {
            what: [`${connection.host}:${connection.port} has too many connections open`],
            next: ['try again, or raise its max_connections'],
            code: '53300'
          },
          connection: 'watch'
        });

        await waitForNoSessions(sql);
      });

      test('answers which connection could not be opened: the reading one, with nothing left open', async () => {
        const { connection, sql } = await freshDatabase();
        const port = await closedPort();

        const answer = await openWatchedSession(
          { ...settingsOf(connection), port },
          { watchEveryMillis: WATCH_EVERY }
        );

        expect({ answer, open: await sessionsOpen(sql) }).toEqual({
          answer: {
            problem: {
              what: [`${connection.host}:${port} refused the connection`],
              next: ['start PostgreSQL there, or check the host and port'],
              code: 'ECONNREFUSED'
            },
            connection: 'read'
          },
          open: 0
        });
      });

      test('refuses an interval that is no whole number in its range, before opening anything', async () => {
        const { connection, sql } = await freshDatabase();

        await expect(
          openWatchedSession(settingsOf(connection), { watchEveryMillis: 0 })
        ).rejects.toThrow('whole number');
        await expect(
          openWatchedSession(settingsOf(connection), { watchEveryMillis: 0.5 })
        ).rejects.toThrow('whole number');

        expect(await sessionsOpen(sql)).toBe(0);
      });
    });

    describe('close', () => {
      test('ends both connections, after a read that failed, and again when called again', async () => {
        const { connection, sql } = await freshDatabase();
        const session = await open(settingsOf(connection));
        await session.read('SELECT 1 / 0', LIMITS);

        const closed = await Promise.all([session.close(), session.close()]);
        await session.close();

        expect(closed).toEqual([undefined, undefined]);

        await waitForNoSessions(sql);
      });

      test('answers a problem to a read asked after it', async () => {
        const { connection } = await freshDatabase();
        const session = await open(settingsOf(connection));
        await session.close();

        const answer = await session.read('SELECT 1 AS one', LIMITS);

        expect(answer).toEqual({ problem: { what: ['the session was closed'] }, code: undefined });
      });

      test('cancels the statement of a read in flight before it ends the connections, and that read answers a problem', async () => {
        const { connection, sql } = await freshDatabase();
        const session = await open(settingsOf(connection));
        const read = session.read('SELECT pg_sleep(30)', {
          statementMillis: 25_000,
          lockMillis: 300
        });
        await waitForSleep(sql);

        await session.close();
        const answer = await read;

        // The server ends the sleeping statement, whose client has gone, only because it was
        // cancelled: left to itself it would run for the half minute
        await waitForNoSessions(sql);

        expect(typeof sentenceOf(answer)).toBe('string');
      });
    });
  },
  { versions: 'every' }
);
