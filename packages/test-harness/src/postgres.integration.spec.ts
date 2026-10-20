// `freshDatabase` against the run's PostgreSQL: a database of each test's own, reachable, dropped
// when the test ends, on PostgreSQL 16

import { expect, onTestFinished, test } from 'bun:test';
import { Client } from 'pg';

import { type DatabaseConnection, describePostgres, freshDatabase } from './postgres.ts';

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

describePostgres('freshDatabase', () => {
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

  test('runs PostgreSQL 16', async () => {
    const { sql } = await freshDatabase();

    const { rows } = await sql.query(
      "SELECT current_setting('server_version_num')::int / 10000 AS major"
    );

    expect(rows).toEqual([{ major: 16 }]);
  });

  // An idle connection whose session ends gets an `error` event, which without the harness's
  // listener would end the whole run; its next query fails instead
  test("survives the end of the harness's connection's session", async () => {
    const { connection, sql } = await freshDatabase();
    await asSuperuser(
      connection,
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND backend_type = 'client backend'",
      [connection.database]
    );

    const queried = sql.query('SELECT 1');

    await expect(queried).rejects.toThrow(
      new Error('Client has encountered a connection error and is not queryable')
    );
  });
});
