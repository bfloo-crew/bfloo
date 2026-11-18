// `readTarget` against the run's PostgreSQL 16: the structure of a database read, what it leaves
// out told, and a port nothing listens on said in words without a password. A server that runs
// another PostgreSQL than 16 is not tried here: the run has no other server, and the stand-in
// plays only a connection's first step, so the gate's use of `versionProblem` is held by
// the `@bfloo/database` package's `session.unit.spec.ts` alone

import { describe, expect, test } from 'bun:test';

import type { Settings } from '@bfloo/database/connection/settings';
import { closedPort, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { readTarget } from './target.ts';

// The snapshot the target gives, or the test fails with why not
async function snapshotOf(settings: Settings) {
  const read = await readTarget(settings);
  if ('problem' in read) throw new Error(plain(read.problem));
  return read.snapshot;
}

// Why the target can't be read, as text; the test fails when it could be
async function problemOf(settings: Settings): Promise<string> {
  const read = await readTarget(settings);
  if (!('problem' in read)) throw new Error('Expected the target to be unreadable.');
  return plain(read.problem);
}

describePostgres("the run's server", () => {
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

      expect(said).toBe(`127.0.0.1:${port} refused the connection: is PostgreSQL running there?`);
      expect(said).not.toContain(connection.password);
    });
  });
});
