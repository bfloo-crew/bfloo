// `freshDatabase` and `testRole` against the run's PostgreSQL: a database of each test's own,
// reachable, dropped when the test ends, on every PostgreSQL major of the run; a role of the
// test's own, limited and dropped with it

import { expect, onTestFinished, test } from 'bun:test';
import { Client } from 'pg';

import { TEST_ROLE_PREFIX } from './harness-env.ts';
import { type DatabaseConnection, describePostgres, freshDatabase, testRole } from './postgres.ts';

// Runs one query as the superuser on the server's own `postgres` database, and returns its rows
async function asSuperuser(connection: DatabaseConnection, query: string, values: unknown[]) {
  const client = new Client({ ...connection, database: 'postgres' });
  try {
    await client.connect();
    const { rows } = await client.query(query, values);
    return rows;
  } finally {
    await client.end();
  }
}

// The query that finds a database by its name
const DATABASE_NAMED = 'SELECT datname FROM pg_database WHERE datname = $1';

describePostgres(
  'freshDatabase',
  () => {
    test('makes an empty database that its connection reaches', async () => {
      const { connection } = await freshDatabase();
      const client = new Client(connection);
      await client.connect();

      const { rows } = await client.query(
        "SELECT current_database() AS database, count(*)::int AS tables FROM pg_tables WHERE schemaname = 'public'"
      );
      await client.end();

      expect(rows).toEqual([{ database: connection.database, tables: 0 }]);
    });

    test("gives the harness's own connection to the same database", async () => {
      const { connection, sql } = await freshDatabase();

      const { rows } = await sql.query('SELECT current_database() AS database');

      expect(rows).toEqual([{ database: connection.database }]);
    });

    test('gives each call a database of its own', async () => {
      const first = await freshDatabase();

      const second = await freshDatabase();

      expect(second.connection.database).not.toBe(first.connection.database);
    });

    test('drops the database when the test ends', async () => {
      const { connection } = await freshDatabase();
      // Registered after freshDatabase's own callback, so it runs after the drop
      onTestFinished(async () => {
        expect(await asSuperuser(connection, DATABASE_NAMED, [connection.database])).toEqual([]);
      });

      const during = await asSuperuser(connection, DATABASE_NAMED, [connection.database]);

      expect(during).toEqual([{ datname: connection.database }]);
    });

    test('runs the major it was started for', async () => {
      const { connection, sql } = await freshDatabase();

      const { rows } = await sql.query(
        "SELECT current_setting('server_version_num')::int / 10000 AS major"
      );

      expect(rows).toEqual([{ major: connection.major }]);
    });

    test('makes a database in UTF8 when no encoding is asked for', async () => {
      const { sql } = await freshDatabase();

      const { rows } = await sql.query("SELECT current_setting('server_encoding') AS encoding");

      expect(rows).toEqual([{ encoding: 'UTF8' }]);
    });

    test.each(['LATIN1', 'WIN1252', 'SQL_ASCII'])(
      'makes a database in the encoding asked for: %s',
      async (encoding) => {
        const { sql } = await freshDatabase({ encoding });

        const { rows } = await sql.query("SELECT current_setting('server_encoding') AS encoding");

        expect(rows).toEqual([{ encoding }]);
      }
    );

    // An idle connection whose session ends gets an `error` event, which without the harness's
    // listener would end the whole run; its next query fails instead. The query waits for that
    // event: one sent before it arrives meets the server's own words for the end instead
    test("survives the end of the harness's connection's session", async () => {
      const { connection, sql } = await freshDatabase();
      const ended = new Promise((resolve) => sql.once('error', resolve));
      await asSuperuser(
        connection,
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND backend_type = 'client backend'",
        [connection.database]
      );
      await ended;

      const queried = sql.query('SELECT 1');

      await expect(queried).rejects.toThrow(
        new Error('Client has encountered a connection error and is not queryable')
      );
    });
  },
  { versions: 'every' }
);

// The query that finds a role by its name, with what it may do
const ROLE_NAMED =
  'SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = $1';

describePostgres(
  'testRole',
  () => {
    test('names the role after the prefix, its kind and a random part', async () => {
      const { connection, sql } = await freshDatabase();

      const first = await testRole(connection, sql, 'reader');
      const second = await testRole(connection, sql, 'reader');

      expect(first.user).toMatch(new RegExp(`^${TEST_ROLE_PREFIX}reader_[0-9a-f]{32}$`));
      expect(second.user).not.toBe(first.user);
    });

    test('makes a login role that is no superuser and may create no database and no role', async () => {
      const { connection, sql } = await freshDatabase();

      const { user } = await testRole(connection, sql, 'app');
      const rows = await asSuperuser(connection, ROLE_NAMED, [user]);

      expect(rows).toEqual([
        {
          rolname: user,
          rolcanlogin: true,
          rolsuper: false,
          rolcreatedb: false,
          rolcreaterole: false
        }
      ]);
    });

    test('gives a password that lets the role connect to the database', async () => {
      const { connection, sql } = await freshDatabase();
      const { user, password } = await testRole(connection, sql, 'app');
      const client = new Client({ ...connection, user, password });
      await client.connect();

      const { rows } = await client.query('SELECT current_user AS who');
      await client.end();

      expect(rows).toEqual([{ who: user }]);
    });

    test('drops the role when the test ends', async () => {
      const { connection, sql } = await freshDatabase();
      const { user } = await testRole(connection, sql, 'app');
      // Registered after testRole's own callback, so it runs after the drop
      onTestFinished(async () => {
        expect(await asSuperuser(connection, ROLE_NAMED, [user])).toEqual([]);
      });

      const during = await asSuperuser(connection, ROLE_NAMED, [user]);

      expect(during).toHaveLength(1);
    });
  },
  { versions: 'every' }
);
