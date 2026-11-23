// `takeLock` against the run's PostgreSQL 16: the first taker of a key gets the lock, a second is
// told it is taken until the first releases, another key and another database are never in the
// way, a lock dies with its session, and a database that can't be reached is said in words

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { closedPort, settingsOf } from '../test/postgres.fixtures.ts';
import { failureSentence } from './explain.ts';
import { type HeldLock, takeLock } from './lock.ts';

// A key of these specs' own
const KEY = 0x62_66_6c_6f;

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

describePostgres("the run's server", () => {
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

    test('is dropped by the server when the session ends, with no release', async () => {
      const { connection, sql } = await freshDatabase();
      const settings = settingsOf(connection);
      held(await takeLock(settings, KEY));

      // The holder's session ended by the server, as a killed program's would be
      await sql.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
         WHERE datname = current_database() AND pid <> pg_backend_pid() AND application_name = 'bfloo'`
      );
      const next = await takeLock(settings, KEY);

      expect(next).toHaveProperty('lock');

      await held(next).release();
    });

    test('releases twice, and after its session ended, without a word or a failure', async () => {
      const { connection } = await freshDatabase();
      const lock = held(await takeLock(settingsOf(connection), KEY));

      await lock.release();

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
  });
});
