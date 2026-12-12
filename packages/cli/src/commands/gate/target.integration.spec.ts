// `checkTarget` and `readTarget` against the run's PostgreSQL, on every major of 15 to 18: a
// database reached and checked, with its major, a password refused, the structure of a database
// read, what it leaves out told, and a port nothing listens on said in words without a password. A
// server that runs a PostgreSQL outside the range is tried by asking for a range that leaves the
// run's own major out, as the run has no server outside 15 to 18; `versionProblem`'s own cases
// are in the `@bfloo/database` package's `session.unit.spec.ts`

import { describe, expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import type { VersionRange } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { closedPort, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { checkTarget, readTarget } from './target.ts';

// The snapshot the target gives of the schemas listed (`public` when none are), or the test fails
// with why not
async function snapshotOf(settings: Settings, schemas: readonly string[] = ['public']) {
  const read = await readTarget(settings, schemas);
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
  const read = await readTarget(settings, ['public']);
  if (!('problem' in read)) throw new Error('Expected the target to be unreadable.');
  return plain(failureSentence(read.problem));
}

// A major other than the given one, so a range of it alone leaves the run's server out
function anotherMajor(major: number): 15 | 16 {
  return major === 15 ? 16 : 15;
}

describePostgres(
  "the run's server",
  () => {
    describe('checkTarget', () => {
      test('says a database it can reach, on the PostgreSQL bfloo works with, is checked, with its major', async () => {
        const { connection } = await freshDatabase();

        expect(await checkTarget(settingsOf(connection))).toEqual({
          checked: true,
          major: connection.major,
          encoding: 'UTF8'
        });
      });

      test('gives the major the server runs when the range given is the whole of the supported four', async () => {
        const { connection } = await freshDatabase();

        expect(await checkTarget(settingsOf(connection), { from: 15, to: 18 })).toEqual({
          checked: true,
          major: connection.major,
          encoding: 'UTF8'
        });
      });

      test.each(['LATIN1', 'WIN1252', 'SQL_ASCII'])(
        'gives the encoding of the database, which the replay is made in: %s',
        async (encoding) => {
          const { connection } = await freshDatabase({ encoding });

          expect(await checkTarget(settingsOf(connection))).toEqual({
            checked: true,
            major: connection.major,
            encoding
          });
        }
      );

      test('says a server that runs a PostgreSQL outside the supported versions refused', async () => {
        const { connection } = await freshDatabase();
        const other = anotherMajor(connection.major);

        const said = await checkProblemOf(settingsOf(connection), { from: other, to: other });

        expect(said).toMatch(
          new RegExp(
            `^127\\.0\\.0\\.1:\\d+ runs PostgreSQL ${connection.major}\\.\\d+: Bfloo supports PostgreSQL ${other}\\.$`
          )
        );
      });

      test('marks only an unsupported version, so it is not said as a target not reached', async () => {
        const { connection } = await freshDatabase();
        const other = anotherMajor(connection.major);

        const version = await checkTarget(settingsOf(connection), { from: other, to: other });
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

      test('reads only the schemas listed, and says the others the database has', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA auth;
          CREATE TABLE auth.users (id integer PRIMARY KEY);
          CREATE TABLE public.profiles (id integer PRIMARY KEY)`);

        const snapshot = await snapshotOf(settingsOf(connection), ['public']);

        expect(snapshot.tables.map((table) => `${table.namespace}.${table.name}`)).toEqual([
          'public.profiles'
        ]);
        expect(snapshot.schemas).toEqual(['auth', 'public']);
      });

      test('says a port nothing listens on refused, without the password', async () => {
        const { connection } = await freshDatabase();
        const port = await closedPort();

        const said = await problemOf({ ...settingsOf(connection), port });

        expect(said).toBe(
          `127.0.0.1:${port} refused the connection: start PostgreSQL there, or check the host and port.`
        );
        expect(said).not.toContain(connection.password);
        expect(said).not.toContain(encodeURIComponent(connection.password));
      });
    });
  },
  { versions: 'every' }
);
