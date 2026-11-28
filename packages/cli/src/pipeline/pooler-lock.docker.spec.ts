// The throwaway database's lock (`takeLock` with `REPLAY_LOCK_KEY`) through PgBouncer, against the
// real docker: in transaction mode, the lock a second taker is told is taken, through the pooler
// and straight; a holder killed or cut leaves no lock, said by `pg_locks` on PostgreSQL itself, and
// the loss is heard; a pool of one server connection, which the lock's transaction holds, ends what
// comes next in a stated failure within PgBouncer's own wait limit, never a hang; a concurrent
// index build goes by the lock; and in statement mode, which forbids a transaction of several
// statements, the lock is refused. Each test starts a pooler of its own, which is removed as the
// test ends (test/pooler.fixtures.ts)

import { describe, expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';

import { failureSentence } from '@bfloo/database/connection/explain';
import { type HeldLock, takeLock } from '@bfloo/database/connection/lock';
import { cuttingRelay, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, eventually } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { queryOn, startPooler } from '../test/pooler.fixtures.ts';
import { REPLAY_LOCK_KEY } from './constants.ts';

// The time a test that starts a pooler may take: the pull of an image the first time, two servers
// starting, and what the test does
const START = 180_000;

// The time the loss of a lock may take to be heard, in milliseconds (measured on 2026-11-28: about
// 2.1 seconds with the pooler's idle limit at 2 seconds)
const LOSS_LIMIT = 10_000;

// The program that holds the lock until it is killed
const HOLDER = join(import.meta.dirname, '../test/lock-holder.fixtures.ts');

// The lock a take gave, released as the test ends however it ends (a release twice is no error),
// so a failed assertion leaves no connection open; the test fails with what the take gave instead
function held(taken: Awaited<ReturnType<typeof takeLock>>): HeldLock {
  if (!('lock' in taken)) {
    throw new Error(`Expected the lock, got ${JSON.stringify(taken)}.`);
  }
  const { lock } = taken;
  onTestFinished(() => lock.release().catch(() => {}));
  return lock;
}

// Waits for the loss of a lock to be heard, failing with a clear message when it is not heard
// within the limit, not the test's timeout
async function heardLost(lock: HeldLock): Promise<void> {
  let heard = false;
  lock.lost.then(() => {
    heard = true;
  });
  await eventually(
    async () => {
      expect(heard, `the loss of the lock was not heard within ${LOSS_LIMIT / 1000} seconds`).toBe(
        true
      );
    },
    { timeout: LOSS_LIMIT }
  );
}

// Why a take gave no lock, in a person's words; the test fails with what it gave instead
function reasonOf(taken: Awaited<ReturnType<typeof takeLock>>): string {
  if (!('problem' in taken)) {
    throw new Error(`Expected a problem, got ${JSON.stringify(taken)}.`);
  }
  return plain(failureSentence(taken.problem));
}

// The first line a program prints
async function readLine(stream: ReadableStream<Uint8Array>): Promise<string> {
  // 1. What it has printed so far, read until a line is whole
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (!text.includes('\n')) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    text += decoder.decode(chunk.value);
  }

  // 2. The line, the reader let go of
  reader.releaseLock();
  return text.split('\n')[0] ?? '';
}

// Runs a statement through the pooler for more clients at once than its pool has server
// connections, as migrate commands do, each on a connection of its own: the statement keeps its
// server connection for a moment, so the clients queue and every connection that is not the
// lock's is lent and returned many times. How many answered what was asked
async function lendingTheServer(connection: DatabaseConnection, clients: number): Promise<number> {
  const answers = await Promise.all(
    Array.from({ length: clients }, () => queryOn(connection, 'SELECT pg_sleep(0.2), 1 AS one'))
  );
  return answers.reduce((answered, rows) => answered + rows.length, 0);
}

// A program of its own that takes the lock on a database through the pooler and holds it, which is
// killed as the test ends; when it has said it holds the lock, with what it said and how to kill
// it at once
async function holdingInAnotherProcess(
  connection: DatabaseConnection
): Promise<{ said: string; kill: () => Promise<void> }> {
  // 1. The program, given the database through its environment
  const holder = Bun.spawn([process.execPath, HOLDER], {
    env: {
      PATH: process.env.PATH ?? '',
      HOLD_HOST: connection.host,
      HOLD_PORT: String(connection.port),
      HOLD_DATABASE: connection.database,
      HOLD_USER: connection.user,
      HOLD_PASSWORD: connection.password
    },
    stdout: 'pipe',
    stderr: 'inherit'
  });

  // 2. Killed with no word to anything, as the test ends or when the test says
  const kill = async () => {
    holder.kill('SIGKILL');
    await holder.exited;
  };
  onTestFinished(kill);

  // 3. What it says once it has the lock
  return { said: await readLine(holder.stdout), kill };
}

describePostgres('the throwaway lock, through PgBouncer in transaction mode', () => {
  describe('taken and released', () => {
    test(
      'is held on PostgreSQL by a take through the pooler, which a second take, through it or straight, is told is taken',
      async () => {
        const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
        const { direct, pooled } = await pooler.newDatabase();

        const first = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));
        const through = await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY);
        const straight = await takeLock(settingsOf(direct), REPLAY_LOCK_KEY);
        const whileHeld = await pooler.lockHolders(pooled.database);

        expect({ through, straight, whileHeld }).toEqual({
          through: { taken: true },
          straight: { taken: true },
          whileHeld: 1
        });

        await first.release();
        const afterRelease = await pooler.lockHolders(pooled.database);
        const again = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));
        await again.release();

        expect(afterRelease).toBe(0);
      },
      START
    );

    test(
      'is held for as long as the transaction lasts, while other clients of the pooler come and go on its other connections',
      async () => {
        const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
        const { pooled } = await pooler.newDatabase();
        const first = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));

        // Twelve clients at once, more than the pool's server connections, that each run a
        // statement through the pooler, as a migrate command does: they queue, and every server
        // connection of the pool that is not the lock's is lent and lent again
        const answered = await lendingTheServer(pooled, 12);
        const taken = await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY);
        const stillHeld = await pooler.lockHolders(pooled.database);
        await first.release();

        expect({ answered, taken, stillHeld }).toEqual({
          answered: 12,
          taken: { taken: true },
          stillHeld: 1
        });
      },
      START
    );
  });

  describe('a holder that is gone', () => {
    test(
      'leaves no lock when its process is killed, as PostgreSQL itself says',
      async () => {
        const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
        const { pooled } = await pooler.newDatabase();

        // The holder says it holds the lock, and PostgreSQL agrees
        const holder = await holdingInAnotherProcess(pooled);
        const whileHeld = await pooler.lockHolders(pooled.database);

        // The holder killed, with no word to anything
        await holder.kill();

        // PostgreSQL frees the lock when the pooler lets go of the server connection, which it
        // does on its own clock
        await eventually(async () => {
          expect(await pooler.lockHolders(pooled.database)).toBe(0);
        });
        const next = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));
        await next.release();

        expect({ said: holder.said, whileHeld }).toEqual({ said: 'held', whileHeld: 1 });
      },
      START
    );

    test(
      'leaves no lock when its connection is cut, which its holder hears',
      async () => {
        const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
        const { pooled } = await pooler.newDatabase();
        const relay = await cuttingRelay(pooled, undefined);
        const lock = held(
          await takeLock(
            { ...settingsOf(pooled), host: relay.host, port: relay.port },
            REPLAY_LOCK_KEY
          )
        );
        const whileHeld = await pooler.lockHolders(pooled.database);

        relay.cut();

        await heardLost(lock);

        await eventually(async () => {
          expect(await pooler.lockHolders(pooled.database)).toBe(0);
        });
        const next = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));
        await next.release();
        await lock.release();

        expect(whileHeld).toBe(1);
      },
      START
    );

    test(
      'is heard lost, and gone from PostgreSQL, when the pooler ends the transaction for being idle',
      async () => {
        // A pooler that gives up on a transaction left idle for two seconds, as a managed one may
        const pooler = await startPooler({
          mode: 'transaction',
          poolSize: 4,
          settings: { IDLE_TRANSACTION_TIMEOUT: '2' }
        });
        const { pooled } = await pooler.newDatabase();
        const lock = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));

        await heardLost(lock);

        await eventually(async () => {
          expect(await pooler.lockHolders(pooled.database)).toBe(0);
        });
        await lock.release();
      },
      START
    );
  });

  describe('a pool of one server connection', () => {
    test(
      'is held by the lock, so a second take waits for PgBouncer’s limit and is told it failed, never hangs',
      async () => {
        const pooler = await startPooler({
          mode: 'transaction',
          poolSize: 1,
          settings: { QUERY_WAIT_TIMEOUT: '3' }
        });
        const { pooled } = await pooler.newDatabase();
        const first = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));
        const pools = await pooler.admin('SHOW POOLS');
        const pool = pools.find((row) => row.database === pooled.database);

        const began = performance.now();
        const second = await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY);
        const waited = performance.now() - began;
        await first.release();

        expect({
          serverConnectionsInUse: pool?.sv_active,
          reason: reasonOf(second),
          // Ended by the pooler's wait limit (3 s), well before the connection's own (10 s)
          boundedByThePooler: waited > 2000 && waited < 9000
        }).toEqual({
          serverConnectionsInUse: 1,
          reason: expect.stringContaining("didn't answer in time"),
          boundedByThePooler: true
        });
      },
      START
    );

    test(
      'is freed by the release, which lets the next take through',
      async () => {
        const pooler = await startPooler({
          mode: 'transaction',
          poolSize: 1,
          settings: { QUERY_WAIT_TIMEOUT: '3' }
        });
        const { pooled } = await pooler.newDatabase();

        const first = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));
        await first.release();
        const second = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));
        await second.release();

        expect(await pooler.lockHolders(pooled.database)).toBe(0);
      },
      START
    );
  });

  describe('a migration beside the lock', () => {
    test(
      'builds an index concurrently through the pooler and finishes',
      async () => {
        const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
        const { direct, pooled } = await pooler.newDatabase();
        await pooler.query(
          'CREATE TABLE users (id integer PRIMARY KEY, email text); INSERT INTO users SELECT g, g::text FROM generate_series(1, 1000) g',
          undefined,
          direct.database
        );
        const lock = held(await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY));

        // The build started through the pooler, which PostgreSQL says is valid once it is done:
        // the lock's transaction holds no snapshot, so the build is not made to wait for it
        // (its outcome is kept and not left to reject on its own: a build that waits, the
        // regression this test is for, is then the failure of the wait below, not an unhandled
        // rejection when the pooler is removed)
        const building = queryOn(
          pooled,
          'CREATE INDEX CONCURRENTLY users_email ON users (email)'
        ).then(
          () => undefined,
          (error: unknown) => error
        );
        await eventually(
          async () => {
            const indexes = await pooler.query(
              "SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass('users_email')",
              undefined,
              direct.database
            );

            expect(indexes).toEqual([{ indisvalid: true }]);
          },
          { timeout: 30_000 }
        );
        const buildError = await building;
        await lock.release();

        expect(buildError).toBeUndefined();
        expect(await pooler.lockHolders(pooled.database)).toBe(0);
      },
      START
    );
  });
});

describePostgres('the throwaway lock, through PgBouncer in statement mode', () => {
  test(
    'is refused, as the pooler forbids a transaction of several statements, and leaves no lock',
    async () => {
      const pooler = await startPooler({ mode: 'statement', poolSize: 4 });
      const { pooled } = await pooler.newDatabase();

      const taken = await takeLock(settingsOf(pooled), REPLAY_LOCK_KEY);

      expect('lock' in taken).toBe(false);
      expect(reasonOf(taken)).toBe(
        `${pooled.host}:${pooled.port} answered with an error: transaction blocks not allowed in statement pooling mode.`
      );
      expect(await pooler.lockHolders(pooled.database)).toBe(0);
    },
    START
  );
});
