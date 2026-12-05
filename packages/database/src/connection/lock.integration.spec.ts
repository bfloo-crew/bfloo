// `takeLock` against the run's PostgreSQL, on every major (the settings that end an idle
// transaction differ from one major to the next): the first taker of a key gets the lock,
// a second is told it is taken until the first releases, another key and another database are
// never in the way, the lock is a transaction's that no snapshot of its own and no idle limit of
// the server touches and that holds nothing else, a lock dies with its connection and its holder
// hears it go, however it went, and a release is no loss; and a database that can't be reached, a
// statement that is cut and a setting the server refuses are said in words; a session the server
// ends with a limit of its own (`transaction_timeout` at the take, from 17; the idle ones on a
// connection of its own) is said as that setting; and a held lock
// answers whether it is still held, even when the network dropped its connection without a word,
// and is let go without waiting for it

import { describe, expect, onTestFinished, test } from 'bun:test';
import { Client } from 'pg';

import {
  type DatabaseConnection,
  describePostgres,
  eventually,
  forMajor,
  freshDatabase,
  testRole
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { closedPort, cuttingRelay, settingsOf } from '../test/postgres.fixtures.ts';
import { IDLE_TRANSACTION_SETTINGS, RELEASE_LIMIT_MILLIS } from './constants.ts';
import { explain, failureSentence } from './explain.ts';
import { type HeldLock, takeLock } from './lock.ts';
import { openConnection } from './open.ts';

// A key of these specs' own
const KEY = 0x62_66_6c_6f;

// The time limits of PostgreSQL 15 to 18 that don't end an idle transaction (as of 2026-11-28):
// for a statement or a wait, a session outside a transaction, a server's background work, a
// replica or a replication slot
const LEAVING_IDLE_TRANSACTION_BE = [
  'archive_timeout',
  'authentication_timeout',
  'checkpoint_timeout',
  'deadlock_timeout',
  'idle_replication_slot_timeout',
  'idle_session_timeout',
  'lock_timeout',
  'statement_timeout',
  'tcp_user_timeout',
  'wal_receiver_timeout',
  'wal_sender_timeout'
];

// The lock a take gave; the test fails with what it gave instead
function held(taken: Awaited<ReturnType<typeof takeLock>>): HeldLock {
  if (!('lock' in taken)) {
    throw new Error(`Expected the lock, got ${JSON.stringify(taken)}.`);
  }
  return taken.lock;
}

// Why a take gave no lock, in a person's words; the test fails with what it gave instead
function reasonOf(taken: Awaited<ReturnType<typeof takeLock>>): string {
  if (!('problem' in taken)) {
    throw new Error(`Expected a problem, got ${JSON.stringify(taken)}.`);
  }
  return plain(failureSentence(taken.problem));
}

// Watches a lock's loss: what `heard()` says is whether it has been told so far, for a test that
// holds that it never is
function watching(lock: HeldLock): { heard: () => boolean } {
  let told = false;
  void lock.lost.then(() => {
    told = true;
  });
  return { heard: () => told };
}

// Ends every session of the program under test on the test's database, as a server killing them
// would
async function killHolders(sql: Client): Promise<void> {
  await sql.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
     WHERE datname = current_database() AND pid <> pg_backend_pid() AND application_name = 'bfloo'`
  );
}

// Runs `work` while another connection holds a snapshot of the table (a repeatable-read
// transaction that has read it), and ends that connection however the work ends, so its open
// transaction never keeps the test's database
async function whileHoldingSnapshot<T>(
  connection: DatabaseConnection,
  table: string,
  work: () => Promise<T>
): Promise<T> {
  // 1. The connection, from explicit fields, with its errors left to the test's own checks
  const other = new Client({
    host: connection.host,
    port: connection.port,
    user: connection.user,
    password: connection.password,
    database: connection.database
  });
  other.on('error', () => {});
  await other.connect();

  // 2. The snapshot taken, the work run, and the connection ended after either
  try {
    await other.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await other.query(`SELECT count(*) FROM ${table}`);
    return await work();
  } finally {
    await other.end();
  }
}

// For each limit, one at a time: the database's limit set to 300 milliseconds, the lock taken and
// held until its transaction has been open for more than three times that, and what then is seen
// of it: a second take told it is taken, and whether the holder heard it lost
async function holdPastEach(
  connection: DatabaseConnection,
  sql: Client,
  limits: string[]
): Promise<{ limit: string; second: unknown; heard: boolean }[]> {
  const settings = settingsOf(connection);
  const results = [];
  for (const limit of limits) {
    await sql.query(`ALTER DATABASE "${connection.database}" SET ${limit} = '300ms'`);
    const lock = held(await takeLock(settings, KEY));
    const watched = watching(lock);
    await eventually(async () => {
      const { rows } = await sql.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND application_name = 'bfloo'
           AND xact_start < now() - interval '1 second'`
      );

      expect(rows).toHaveLength(1);
    });
    const second = await takeLock(settings, KEY);
    // A second lock, taken if the first was lost, is given back too, so none outlives the test
    if ('lock' in second) {
      await second.lock.release();
    }
    await lock.release();
    await sql.query(`ALTER DATABASE "${connection.database}" RESET ${limit}`);
    results.push({ limit, second, heard: watched.heard() });
  }
  return results;
}

// The limits that end an idle transaction, in the order of their names, each with how short it is
// set and how long a link the lock is taken over waits each way, a round trip three times the
// limit. `idle_in_transaction_session_timeout` counts only while the transaction waits for the
// client, so it holds at any speed of the server. `transaction_timeout` counts the server's own
// work too, from the moment the take's query arrives, which a busy CI runner once made longer than
// 20 milliseconds (2026-12-01), so its limit leaves that work far more room than it needs, and a
// take that waited for a round trip would still outlast it
const SLOW_LINKS = [
  { limit: 'idle_in_transaction_session_timeout', limitMillis: 20, linkMillis: 30 },
  { limit: 'transaction_timeout', limitMillis: 200, linkMillis: 300 }
];

// For each limit, one at a time: the database's limit set short, and the lock taken over a slow
// link, then given back; what each take gave: `lock`, `taken`, or the reason it gave none
async function takeOverSlowLink(
  connection: DatabaseConnection,
  sql: Client,
  links: typeof SLOW_LINKS
): Promise<{ limit: string; gave: string }[]> {
  const results = [];
  for (const { limit, limitMillis, linkMillis } of links) {
    const relay = await cuttingRelay(connection, undefined, linkMillis);
    await sql.query(`ALTER DATABASE "${connection.database}" SET ${limit} = '${limitMillis}ms'`);
    const taken = await takeLock(
      { ...settingsOf(connection), host: relay.host, port: relay.port },
      KEY
    );
    if ('lock' in taken) {
      await taken.lock.release();
    }
    await sql.query(`ALTER DATABASE "${connection.database}" RESET ${limit}`);
    const gave = 'lock' in taken ? 'lock' : 'taken' in taken ? 'taken' : reasonOf(taken);
    results.push({ limit, gave });
  }
  return results;
}

// What `explain` says of the error the driver gives when the server ends a session with each of the
// limits, one at a time: the database's limit set to 300 milliseconds, a connection opened, put in
// a transaction unless the limit is the idle session's, and left idle until the server ends it. The
// error is the one `pg` emits on the client, with no query in flight, as it does for a session the
// server ended while the program works elsewhere
async function sayWhenServerEnds(
  connection: DatabaseConnection,
  sql: Client,
  limits: string[]
): Promise<{ limit: string; said: string }[]> {
  const settings = settingsOf(connection);
  const results = [];
  for (const limit of limits) {
    // 1. The limit set, and a connection that hears the server end its session
    await sql.query(`ALTER DATABASE "${connection.database}" SET ${limit} = '300ms'`);
    const opened = await openConnection(settings);
    if (!('client' in opened)) {
      throw new Error(`Expected a connection, got ${JSON.stringify(opened)}.`);
    }
    const { client } = opened;
    const ended = new Promise<unknown>((settle) => {
      client.once('error', settle);
    });

    // 2. A transaction left idle, for the limits that count one; then what the server's error says
    if (limit !== 'idle_session_timeout') {
      await client.query('BEGIN');
    }
    const error = await ended;
    await client.end().catch(() => {});
    await sql.query(`ALTER DATABASE "${connection.database}" RESET ${limit}`);
    results.push({ limit, said: plain(failureSentence(explain(error, settings, 'reading'))) });
  }
  return results;
}

// For each limit, one at a time: the database's limit set to the shortest there is, and the lock
// tried for; what a person is told of a take that gave none, or `lock` for one that was given (and
// is given back)
async function takeUnderShortest(
  connection: DatabaseConnection,
  sql: Client,
  limits: string[]
): Promise<{ limit: string; gave: string }[]> {
  const results = [];
  for (const limit of limits) {
    await sql.query(`ALTER DATABASE "${connection.database}" SET ${limit} = '1ms'`);
    const taken = await takeLock(settingsOf(connection), KEY);
    if ('lock' in taken) {
      await taken.lock.release();
    }
    await sql.query(`ALTER DATABASE "${connection.database}" RESET ${limit}`);
    results.push({ limit, gave: 'lock' in taken ? 'lock' : reasonOf(taken) });
  }
  return results;
}

// What a person is told of a session the server's own limit ended, on the test's server
function limitSaid(connection: DatabaseConnection, limit: string): string {
  return `${connection.host}:${connection.port} ended the session when its ${limit} ran out: raise ${limit} for the role the Bfloo CLI connects as, or turn it off.`;
}

describePostgres(
  "the run's server",
  () => {
    describe('takeLock', () => {
      test('gives the lock to the first taker, tells the second it is taken, and frees it when the first releases', async () => {
        const { connection } = await freshDatabase();
        const settings = settingsOf(connection);

        const first = held(await takeLock(settings, KEY));
        const second = await takeLock(settings, KEY);
        await first.release();
        const third = held(await takeLock(settings, KEY));
        await third.release();

        expect(second).toEqual({ taken: true });
      });

      test('lets a different key be taken beside the first, and each be released on its own', async () => {
        const { connection } = await freshDatabase();
        const settings = settingsOf(connection);

        const first = held(await takeLock(settings, KEY));
        const other = held(await takeLock(settings, KEY + 1));
        const again = await takeLock(settings, KEY);
        await other.release();
        await first.release();

        expect(again).toEqual({ taken: true });
      });

      test('lets the same key be taken on another database, as a lock is per database', async () => {
        const first = await freshDatabase();
        const second = await freshDatabase();

        const one = held(await takeLock(settingsOf(first.connection), KEY));
        const two = await takeLock(settingsOf(second.connection), KEY);
        await one.release();

        expect(two).toHaveProperty('lock');

        await held(two).release();
      });

      test('is dropped by the server when its connection ends, with no release, and its holder hears it', async () => {
        const { connection, sql } = await freshDatabase();
        const settings = settingsOf(connection);
        const lock = held(await takeLock(settings, KEY));

        // The holder's connection ended by the server, as a killed program's would be
        await killHolders(sql);

        await expect(lock.lost).resolves.toBeUndefined();

        // The server frees the lock once its backend has gone, which is just after it says so
        const next = await eventually(async () => held(await takeLock(settings, KEY)));
        await next.release();
      });

      test('is heard lost when the connection is cut with no word from the server, and is free after', async () => {
        const { connection } = await freshDatabase();
        const relay = await cuttingRelay(connection, undefined);
        const lock = held(
          await takeLock({ ...settingsOf(connection), host: relay.host, port: relay.port }, KEY)
        );

        relay.cut();

        await expect(lock.lost).resolves.toBeUndefined();

        // The server frees the lock once it sees the session gone, which it does on its own clock
        const next = await eventually(async () =>
          held(await takeLock(settingsOf(connection), KEY))
        );
        await next.release();
        await lock.release();
      });

      test('is no loss when it is released, once or twice, nor after', async () => {
        const { connection, sql } = await freshDatabase();
        const lock = held(await takeLock(settingsOf(connection), KEY));
        const watched = watching(lock);

        await lock.release();
        await lock.release();
        // A round trip to the server, so every event the release caused has been heard
        await sql.query('SELECT 1');

        expect(watched.heard()).toBe(false);
      });

      test('is heard lost when the connection ends before it is released, and releasing then says nothing', async () => {
        const { connection, sql } = await freshDatabase();
        const lock = held(await takeLock(settingsOf(connection), KEY));

        await killHolders(sql);
        await lock.lost;

        await expect(lock.release()).resolves.toBeUndefined();
      });

      test('says in words why a database that can not be reached gives no lock', async () => {
        const { connection } = await freshDatabase();
        const port = await closedPort();

        const taken = await takeLock({ ...settingsOf(connection), port }, KEY);

        expect(reasonOf(taken)).toContain('refused the connection');
      });

      test('refuses a key that is no whole number, before anything is sent', async () => {
        const { connection } = await freshDatabase();

        await expect(takeLock(settingsOf(connection), 1.5)).rejects.toThrow('whole number');
        await expect(takeLock(settingsOf(connection), Number.NaN)).rejects.toThrow('whole number');
      });

      test('gives no lock, and leaves none, when the connection is cut while the lock is tried for', async () => {
        const { connection } = await freshDatabase();
        const relay = await cuttingRelay(connection, 'pg_try_advisory_xact_lock');

        const taken = await takeLock(
          { ...settingsOf(connection), host: relay.host, port: relay.port },
          KEY
        );

        expect(reasonOf(taken)).toContain('closed the connection partway');

        await eventually(async () => {
          await held(await takeLock(settingsOf(connection), KEY)).release();
        });
      });

      test('gives no lock, with the reason the server gave, when it refuses a setting, and leaves none', async () => {
        const { connection, sql } = await freshDatabase();
        // A role that may not call set_config, as a locked-down server may make it
        await sql.query(
          'REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text, text, boolean) FROM PUBLIC'
        );
        const role = await testRole(connection, sql, 'app');

        const taken = await takeLock(settingsOf(connection, undefined, role), KEY);

        expect(reasonOf(taken)).toContain('permission denied for function set_config');

        await held(await takeLock(settingsOf(connection), KEY)).release();
      });
    });

    describe('takeLock, held in a transaction', () => {
      test('stops no concurrent index build in its database, whatever isolation the database defaults to', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE items (id integer)');
        await sql.query('INSERT INTO items SELECT generate_series(1, 100)');
        // A database that would give a transaction a snapshot for its whole length; the harness's
        // own connection, open before this, keeps its own isolation
        await sql.query(
          `ALTER DATABASE "${connection.database}" SET default_transaction_isolation = 'repeatable read'`
        );
        const lock = held(await takeLock(settingsOf(connection), KEY));

        // The build waits for any transaction that holds a snapshot; a limit turns the wait into
        // a failure instead of a hang
        await sql.query("SET statement_timeout = '3s'");
        await sql.query('CREATE INDEX CONCURRENTLY items_id ON items (id)');
        // The reason it was not held up: the lock's backend holds no snapshot and no transaction id
        const horizon = await sql.query<{ free: boolean }>(
          `SELECT backend_xmin IS NULL AND backend_xid IS NULL AS free FROM pg_stat_activity
           WHERE datname = current_database() AND application_name = 'bfloo'`
        );
        await lock.release();

        const { rows } = await sql.query<{ valid: boolean }>(
          "SELECT indisvalid AS valid FROM pg_index WHERE indexrelid = 'items_id'::regclass"
        );

        expect(horizon.rows).toEqual([{ free: true }]);
        expect(rows).toEqual([{ valid: true }]);
      });

      test('stops no reindex, vacuum or schema change in its database, whatever it holds', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE items (id integer)');
        await sql.query('INSERT INTO items SELECT generate_series(1, 1000)');
        await sql.query('CREATE INDEX items_id ON items (id)');
        // Rows dead before the lock is taken, which a vacuum can remove only while the lock's
        // transaction holds no snapshot older than their deletion
        await sql.query('DELETE FROM items WHERE id <= 500');
        const lock = held(await takeLock(settingsOf(connection), KEY));
        const notices: string[] = [];
        sql.on('notice', (notice) => notices.push(notice.message ?? ''));

        // Each statement waits for any transaction that holds a snapshot or a conflicting lock; a
        // limit turns the wait into a failure instead of a hang
        await sql.query("SET statement_timeout = '3s'");
        await sql.query('REINDEX INDEX CONCURRENTLY items_id');
        await sql.query('VACUUM (VERBOSE) items');
        await sql.query('DROP INDEX CONCURRENTLY items_id');
        await sql.query('ALTER TABLE items ADD COLUMN name text');
        await lock.release();

        // The vacuum took every dead row, none held back as not yet removable
        expect(notices.join('\n')).toContain('0 are dead but not yet removable');
      });

      test('is the premise: a transaction that holds a snapshot does block the index build', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE items (id integer)');
        await sql.query("SET statement_timeout = '500ms'");

        const build = whileHoldingSnapshot(connection, 'items', () =>
          sql.query('CREATE INDEX CONCURRENTLY items_id ON items (id)')
        );

        await expect(build).rejects.toThrow('statement timeout');
      });

      test('is held past every limit that ends an idle transaction, which the server has set short', async () => {
        const { connection, sql } = await freshDatabase();
        // The limits that end a transaction left idle, as far as this major has them (the
        // transaction one is from 17); and the idle-session one, which leaves a transaction be
        const { rows } = await sql.query<{ name: string }>(
          'SELECT name FROM pg_settings WHERE name = ANY($1) ORDER BY name',
          [IDLE_TRANSACTION_SETTINGS]
        );
        const limits = [...rows.map((row) => row.name), 'idle_session_timeout'];

        const results = await holdPastEach(connection, sql, limits);

        expect(results).toEqual(
          limits.map((limit) => ({ limit, second: { taken: true }, heard: false }))
        );
      });

      test('is held when a limit on an idle transaction is shorter than a round trip to the server', async () => {
        const { connection, sql } = await freshDatabase();
        const { rows } = await sql.query<{ name: string }>(
          'SELECT name FROM pg_settings WHERE name = ANY($1) ORDER BY name',
          [IDLE_TRANSACTION_SETTINGS]
        );
        const links = SLOW_LINKS.filter((link) => rows.some((row) => row.name === link.limit));

        const results = await takeOverSlowLink(connection, sql, links);

        // Every limit the server has is taken over a link of its own, and the lock is held for each
        expect(links.map((link) => link.limit)).toEqual(rows.map((row) => row.name));
        expect(results).toEqual(links.map(({ limit }) => ({ limit, gave: 'lock' })));
      });

      test('holds nothing besides the advisory lock but its own transaction id', async () => {
        const { connection, sql } = await freshDatabase();
        const lock = held(await takeLock(settingsOf(connection), KEY));

        const { rows } = await sql.query<{ locktype: string; mode: string }>(
          `SELECT locktype, mode FROM pg_locks WHERE pid = (
             SELECT pid FROM pg_stat_activity
             WHERE datname = current_database() AND application_name = 'bfloo'
           ) ORDER BY locktype`
        );
        await lock.release();

        expect(rows).toEqual([
          { locktype: 'advisory', mode: 'ExclusiveLock' },
          { locktype: 'virtualxid', mode: 'ExclusiveLock' }
        ]);
      });

      test('is turned off for every setting of the server that could end an idle transaction', async () => {
        const { sql } = await freshDatabase();

        // Every time limit of this major, less the ones named in the lock and the ones known to
        // leave an idle transaction be: a limit a new major adds is in neither, and fails here
        const { rows } = await sql.query<{ name: string }>(
          `SELECT name FROM pg_settings WHERE name LIKE '%timeout%' AND name <> ALL($1) ORDER BY name`,
          [[...IDLE_TRANSACTION_SETTINGS, ...LEAVING_IDLE_TRANSACTION_BE]]
        );

        expect(rows).toEqual([]);
      });
    });

    describe('a session the server ends with a limit of its own', () => {
      test('is said as the setting that ran out, whatever the connection is left idle by', async () => {
        const { connection, sql } = await freshDatabase();
        // The limits that end a session of this major which no take or hold turns off: the
        // idle-session one never ends a transaction, so a held lock is out of its reach, and a
        // lock's transaction turns the other two off for itself (`transaction_timeout` from 17)
        const limits = forMajor(connection, {
          15: ['idle_in_transaction_session_timeout', 'idle_session_timeout'],
          16: ['idle_in_transaction_session_timeout', 'idle_session_timeout'],
          17: [
            'idle_in_transaction_session_timeout',
            'idle_session_timeout',
            'transaction_timeout'
          ],
          18: ['idle_in_transaction_session_timeout', 'idle_session_timeout', 'transaction_timeout']
        });

        const results = await sayWhenServerEnds(connection, sql, limits);

        expect(results).toEqual(
          limits.map((limit) => ({ limit, said: limitSaid(connection, limit) }))
        );
      });

      test('is said as transaction_timeout when it ends the try for the lock, from PostgreSQL 17', async () => {
        const { connection, sql } = await freshDatabase();
        // The limit counts from the transaction's start, as the take's query arrives, so at 1
        // millisecond the server's own work up to the take's `set_config` (a new session's first
        // statement, reading the catalogs) outlasts it, and the session ends before it is off
        const limits = forMajor(connection, {
          15: [],
          16: [],
          17: ['transaction_timeout'],
          18: ['transaction_timeout']
        });

        const results = await takeUnderShortest(connection, sql, limits);

        expect(results).toEqual(
          limits.map((limit) => ({ limit, gave: limitSaid(connection, limit) }))
        );
      });
    });

    describe('HeldLock.holds', () => {
      test('says the lock is held while it is, however often it is asked, beside a lock of another key', async () => {
        const { connection } = await freshDatabase();
        const settings = settingsOf(connection);
        const lock = held(await takeLock(settings, KEY));
        const other = held(await takeLock(settings, KEY + 1));

        const answers = [await lock.holds(), await lock.holds(), await other.holds()];
        await other.release();

        expect(answers).toEqual([true, true, true]);
        expect(await lock.holds()).toBe(true);

        await lock.release();
      });

      test.each([
        { key: -5 },
        { key: -(2 ** 40) - 3 },
        { key: 2 ** 40 + 7 },
        { key: Number.MAX_SAFE_INTEGER }
      ])(
        'works out the key $key, a negative one or one beyond 32 bits, as the server stores it',
        async ({ key }) => {
          const { connection } = await freshDatabase();
          const lock = held(await takeLock(settingsOf(connection), key));

          const answer = await lock.holds();
          await lock.release();

          expect(answer).toBe(true);
        }
      );

      test('says the lock is not held once it is released, and when the server ended its connection', async () => {
        const { connection, sql } = await freshDatabase();
        const settings = settingsOf(connection);
        const released = held(await takeLock(settings, KEY));
        await released.release();
        const killed = held(await takeLock(settings, KEY));

        await killHolders(sql);
        await killed.lost;

        expect(await released.holds()).toBe(false);
        expect(await killed.holds()).toBe(false);
      });

      test('says the lock is not held when the network dropped the connection and nothing has heard it, within the time asked', async () => {
        const { connection } = await freshDatabase();
        const relay = await cuttingRelay(connection, undefined);
        const lock = held(
          await takeLock({ ...settingsOf(connection), host: relay.host, port: relay.port }, KEY)
        );
        const watched = watching(lock);
        const before = await lock.holds();

        // A network that drops everything and ends nothing: `lost` is not told
        relay.silence();
        const began = performance.now();
        const after = await lock.holds(300);
        const waited = performance.now() - began;

        expect(before).toBe(true);
        expect(after).toBe(false);
        expect(waited).toBeGreaterThanOrEqual(250);
        expect(watched.heard()).toBe(false);

        // A release does not wait for a connection that answers nothing, as the check found it
        // silent: the test's own time limit bounds it
        await lock.release();

        // The link that dropped everything ended, so the server's side of it goes too
        relay.cut();
      });

      test('leaves no process kept alive by a connection that answers nothing, once the lock is released', async () => {
        const { connection } = await freshDatabase();
        const relay = await cuttingRelay(connection, undefined);
        const settings = { ...settingsOf(connection), host: relay.host, port: relay.port };

        // A process of its own, as only one that ends shows the socket let go: it takes the lock,
        // waits for the line that says the link has gone silent, checks and releases, then has
        // nothing left to do
        const child = Bun.spawn(
          [
            process.execPath,
            '-e',
            `const { takeLock } = await import(process.env.LOCK_MODULE);
             const taken = await takeLock(JSON.parse(process.env.SETTINGS), Number(process.env.KEY));
             if (!('lock' in taken)) process.exit(2);
             console.log('taken');
             await new Promise((go) => process.stdin.once('data', go));
             process.stdin.pause();
             await taken.lock.holds(300);
             await taken.lock.release();`
          ],
          {
            timeout: 15_000,
            stdin: 'pipe',
            stdout: 'pipe',
            stderr: 'inherit',
            env: {
              ...process.env,
              LOCK_MODULE: new URL('./lock.ts', import.meta.url).href,
              SETTINGS: JSON.stringify(settings),
              KEY: String(KEY)
            }
          }
        );
        onTestFinished(() => child.kill());
        const reader = child.stdout.getReader();
        await reader.read();
        relay.silence();
        child.stdin.write('go\n');
        await child.stdin.end();

        // Ended on its own: one that is still there when its time limit (set where it is started)
        // ends is killed, and its exit code is not 0
        const ended = await child.exited;

        // The link that dropped everything ended, so the server's side of it goes too
        relay.cut();

        expect(ended).toBe(0);
      }, 30_000);

      test('is waited for in a release only as long as the release limit, when the check never found the connection silent', async () => {
        const { connection } = await freshDatabase();
        const relay = await cuttingRelay(connection, undefined);
        const lock = held(
          await takeLock({ ...settingsOf(connection), host: relay.host, port: relay.port }, KEY)
        );
        relay.silence();

        const began = performance.now();
        await lock.release();
        const waited = performance.now() - began;

        // The link that dropped everything ended, so the server's side of it goes too
        relay.cut();

        // Never waited for beyond the limit: a release that waited longer would fail on the
        // test's own time limit
        expect(waited).toBeGreaterThanOrEqual(RELEASE_LIMIT_MILLIS - 100);
      }, 20_000);

      test('leaves no snapshot held and no transaction id taken, so an index build is still not blocked', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (id int)');
        const lock = held(await takeLock(settingsOf(connection), KEY));

        await lock.holds();
        const { rows } = await sql.query(
          `SELECT backend_xmin, backend_xid FROM pg_stat_activity
           WHERE datname = current_database() AND application_name = 'bfloo'`
        );
        // Not waited on by a concurrent build, as a transaction that holds no snapshot is not
        await sql.query('CREATE INDEX CONCURRENTLY t_id ON t (id)');
        await lock.release();

        expect(rows).toEqual([{ backend_xmin: null, backend_xid: null }]);
      });
    });
  },
  { versions: 'every' }
);
