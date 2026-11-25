// `checkTarget` and `readTarget` against the run's PostgreSQL 16: a database reached and checked, a
// password refused, the structure of a database read, what it leaves out told, and a port nothing
// listens on said in words without a password. A server that runs
// another PostgreSQL than 16 is tried by asking for another version than the run's, as the run
// has no other server; `versionProblem`'s own cases are in the `@bfloo/database` package's
// `session.unit.spec.ts`. The major `checkTarget` gives is held on every major of the run's
// servers, in a suite of its own

import { describe, expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import type { VersionRange } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { closedPort, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { describePostgres, forMajor, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { checkTarget, readTarget } from './target.ts';

// The snapshot the target gives, or the test fails with why not
async function snapshotOf(settings: Settings) {
  const read = await readTarget(settings);
  if ('problem' in read) throw new Error(plain(failureSentence(read.problem)));
  return read.snapshot;
}

// Why the target can't be checked, as a sentence in text; the test fails when it could be
async function checkProblemOf(settings: Settings, supported?: VersionRange): Promise<string> {
  const checked = await checkTarget(settings, supported);
  if (!('problem' in checked)) throw new Error('Expected the target to be unreachable.');
  return plain(failureSentence(checked.problem));
}

// Why the target can't be read, as a sentence in text; the test fails when it could be
async function problemOf(settings: Settings): Promise<string> {
  const read = await readTarget(settings);
  if (!('problem' in read)) throw new Error('Expected the target to be unreadable.');
  return plain(failureSentence(read.problem));
}

describePostgres("the run's server", () => {
  describe('checkTarget', () => {
    test('says a database it can reach, on the PostgreSQL bfloo works with, is checked, with its major', async () => {
      const { connection } = await freshDatabase();

      expect(await checkTarget(settingsOf(connection))).toEqual({ checked: true, major: 16 });
    });

    test('says a server that runs a PostgreSQL outside the supported versions refused', async () => {
      const { connection } = await freshDatabase();

      const said = await checkProblemOf(settingsOf(connection), { from: 15, to: 15 });

      expect(said).toMatch(
        /^127\.0\.0\.1:\d+ runs PostgreSQL 16\.\d+: Bfloo supports PostgreSQL 15\.$/
      );
    });

    test('marks only an unsupported version, so it is not said as a target not reached', async () => {
      const { connection } = await freshDatabase();

      const version = await checkTarget(settingsOf(connection), { from: 15, to: 15 });
      const refused = await checkTarget({ ...settingsOf(connection), port: await closedPort() });

      expect('unsupported' in version && version.unsupported).toBe(true);
      expect('unsupported' in refused).toBe(false);
    });

    test('says a port nothing listens on refused, without the password', async () => {
      const { connection } = await freshDatabase();
      const port = await closedPort();

      const said = await checkProblemOf({ ...settingsOf(connection), port });

      expect(said).toBe(
        `127.0.0.1:${port} refused the connection: start PostgreSQL there, or check the host and port.`
      );
    });

    test('says a password the server refuses, without the password', async () => {
      const { connection } = await freshDatabase();

      const said = await checkProblemOf({
        ...settingsOf(connection),
        password: 'not-the-password'
      });

      expect(said).toBe(
        `The server refused the password for ${connection.user}, or has no role by that name.`
      );
    });
  });

  describe('readTarget', () => {
    test('reads the tables of the database and what it leaves out', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (id integer PRIMARY KEY)');
      await sql.query('CREATE TABLE schema_migrations (version text PRIMARY KEY)');

      const snapshot = await snapshotOf(settingsOf(connection));

      expect(snapshot.tables.map((table) => table.name)).toEqual(['users']);
      expect(snapshot.leftOut).toEqual([
        {
          namespace: 'public',
          name: 'schema_migrations',
          why: 'bookkeeping',
          tool: 'Rails, golang-migrate, dbmate and Ecto'
        }
      ]);
    });

    test('says a port nothing listens on refused, without the password', async () => {
      const { connection } = await freshDatabase();
      const port = await closedPort();

      const said = await problemOf({ ...settingsOf(connection), port });

      expect(said).toBe(
        `127.0.0.1:${port} refused the connection: start PostgreSQL there, or check the host and port.`
      );
      expect(said).not.toContain(connection.password);
    });
  });
});

describePostgres(
  "the run's server, whatever its major",
  () => {
    describe('checkTarget, its major', () => {
      test('gives the major the server runs, as the range lets it', async () => {
        const { connection } = await freshDatabase();

        expect(await checkTarget(settingsOf(connection), { from: 15, to: 18 })).toEqual({
          checked: true,
          major: forMajor(connection, { 15: 15, 16: 16, 17: 17, 18: 18 })
        });
      });
    });
  },
  { versions: 'every' }
);
