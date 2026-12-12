// `makeDatabase` against the run's PostgreSQL, on every major of 15 to 18: a database made from
// `template0` in the encoding asked for (LATIN1, WIN1252 and SQL_ASCII, which the server accepts
// with the locale C alone), the settings it hands back reaching it, a name quoted and an encoding
// escaped so neither can be more than itself, and the problems in the server's own words: a role
// that may not create a database, a name already taken, an encoding the server does not have; and
// `replayDatabaseOf`, which makes a database only when the image's own is in another encoding than
// the target's, whichever the two are (the image's reported encoding is given, as a spec's server
// has one only; the images themselves are in `throwaway.docker.spec.ts`)

import { expect, onTestFinished, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

import { failureSentence } from '@bfloo/database/connection/explain';
import { readServer } from '@bfloo/database/connection/session';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  testRole
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { makeDatabase, replayDatabaseOf } from './throwaway-database.ts';

// A name no other test of the run holds, which the test drops when it ends: the harness's own drop
// of the test's database comes first, then this one, from the server's `postgres` database
function madeName(connection: DatabaseConnection): string {
  const name = `made_${randomUUID().replaceAll('-', '')}`;
  onTestFinished(async () => {
    const client = new Client({ ...connection, database: 'postgres' });
    await client.connect();
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await client.end();
  });
  return name;
}

// What the server holds of a database by its name: its encoding and its collation
async function describedAs(connection: DatabaseConnection, name: string) {
  const client = new Client({ ...connection, database: 'postgres' });
  await client.connect();
  const { rows } = await client.query(
    'SELECT pg_encoding_to_char(encoding) AS encoding, datcollate, datctype FROM pg_database WHERE datname = $1',
    [name]
  );
  await client.end();
  return rows;
}

describePostgres(
  'makeDatabase',
  () => {
    test.each(['LATIN1', 'WIN1252', 'SQL_ASCII'])(
      'makes a database in the encoding %s, with the locale C, that the settings it gives reach',
      async (encoding) => {
        const { connection } = await freshDatabase();
        const name = madeName(connection);

        const made = await makeDatabase(settingsOf(connection), name, encoding);

        expect(await describedAs(connection, name)).toEqual([
          { encoding, datcollate: 'C', datctype: 'C' }
        ]);
        expect('settings' in made && made.settings).toEqual({
          ...settingsOf(connection),
          database: name
        });
        expect('settings' in made && (await readServer(made.settings))).toMatchObject({
          server: { database: name, encoding }
        });
      }
    );

    test('makes a database whose name needs quoting, named exactly so', async () => {
      const { connection } = await freshDatabase();
      const name = madeName(connection);
      const odd = `${name} "Odd"; DROP`;
      onTestFinished(async () => {
        const client = new Client({ ...connection, database: 'postgres' });
        await client.connect();
        await client.query(`DROP DATABASE IF EXISTS "${odd.replaceAll('"', '""')}"`);
        await client.end();
      });

      const made = await makeDatabase(settingsOf(connection), odd, 'LATIN1');

      expect('settings' in made && made.settings.database).toBe(odd);
      expect((await describedAs(connection, odd)).length).toBe(1);
    });

    test('takes an encoding for the literal it is: one that is more than a name is refused by the server, never run', async () => {
      const { connection } = await freshDatabase();
      const name = madeName(connection);

      const made = await makeDatabase(settingsOf(connection), name, "LATIN1'; DROP DATABASE x; --");

      expect('problem' in made && plain(failureSentence(made.problem))).toMatch(
        /answered with an error: .* is not a valid encoding name\.$/
      );
      expect(await describedAs(connection, name)).toEqual([]);
    });

    test('says what the server said when it has no such encoding', async () => {
      const { connection } = await freshDatabase();
      const name = madeName(connection);

      const made = await makeDatabase(settingsOf(connection), name, 'NOSUCH');

      expect('problem' in made && plain(failureSentence(made.problem))).toMatch(
        /^127\.0\.0\.1:\d+ answered with an error: NOSUCH is not a valid encoding name\.$/
      );
    });

    test('says what the server said when a role may not create a database', async () => {
      const { connection, sql } = await freshDatabase();
      const role = await testRole(connection, sql, 'app');
      const name = madeName(connection);

      const made = await makeDatabase(settingsOf(connection, undefined, role), name, 'LATIN1');

      expect('problem' in made && plain(failureSentence(made.problem))).toMatch(
        /^127\.0\.0\.1:\d+ answered with an error: permission denied to create database\.$/
      );
      expect(await describedAs(connection, name)).toEqual([]);
    });

    test('says what the server said when the name is taken', async () => {
      const { connection } = await freshDatabase();

      const made = await makeDatabase(settingsOf(connection), connection.database, 'LATIN1');

      expect('problem' in made && plain(failureSentence(made.problem))).toMatch(
        /answered with an error: database ".*" already exists\.$/
      );
    });
  },
  { versions: 'every' }
);

describePostgres(
  'replayDatabaseOf',
  () => {
    test.each(['UTF8', 'LATIN1'])(
      'makes no database when the image’s own is in the target’s encoding, %s',
      async (encoding) => {
        const { connection } = await freshDatabase();
        const name = madeName(connection);

        const replay = await replayDatabaseOf(settingsOf(connection), encoding, encoding, name);

        expect(replay).toEqual({ settings: settingsOf(connection) });
        expect(await describedAs(connection, name)).toEqual([]);
      }
    );

    test.each([
      { image: 'UTF8', target: 'LATIN1' },
      { image: 'LATIN1', target: 'UTF8' },
      { image: 'LATIN1', target: 'WIN1252' }
    ])(
      'makes a database in the target’s encoding when the image’s own is another: $image image, $target target',
      async ({ image, target }) => {
        const { connection } = await freshDatabase();
        const name = madeName(connection);

        const replay = await replayDatabaseOf(settingsOf(connection), image, target, name);

        expect(replay).toEqual({ settings: { ...settingsOf(connection), database: name } });
        expect(await describedAs(connection, name)).toEqual([
          { encoding: target, datcollate: 'C', datctype: 'C' }
        ]);
      }
    );

    test('says what the server said when the database can not be made', async () => {
      const { connection } = await freshDatabase();

      const replay = await replayDatabaseOf(
        settingsOf(connection),
        'UTF8',
        'LATIN1',
        connection.database
      );

      expect('problem' in replay && plain(failureSentence(replay.problem))).toMatch(
        /answered with an error: database ".*" already exists\.$/
      );
    });
  },
  { versions: 'every' }
);
