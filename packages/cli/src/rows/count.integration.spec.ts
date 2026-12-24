// `countRows` against the run's PostgreSQL, on every major, with real roles and sessions: NULLs
// found and none, the rows of a table (an empty one too), the names of a renamed column and a
// table as the question gives them, names that need quotes and a partitioned table, what the role
// may read (no right, a right on a column only, no use of the schema), row security (a filtered
// role, the owner, a table that forces it on its owner, a role that bypasses it), a table or column
// the target lacks, the time limit (the smallest table counted first), a table another session
// locked, a count that gives way to a schema change, a second connection that can't be opened,
// a target that can't be reached, and every connection ended on every path; and the duplicates of
// a key (as of 2026-12-11): found and none, NULL keys with and without NULLS NOT DISTINCT, a
// nondeterministic collation, text_pattern_ops, a class with another equality, a class or
// collation the target lacks, a right on one key column only, row security, a lock and a schema
// change it gives way to; and the tables with a foreign partition or an inheritance child (as of
// 2026-12-11), whose foreign table is never read (its server is down): the local partitions
// counted leaf by leaf at any depth, a key on such a partitioned table not counted, a key on an
// inheritance parent counted over its own rows, and a role granted the parent only; and what a
// drop loses (as of 2026-12-12): the values of a dropped column and the rows of a dropped table,
// an inheritance parent's own rows, the sum over a partitioned table's partitions (sub-partitioned
// ones too), the partitions detached first or whose detach is pending, a partition in a schema
// not compared, a foreign partition never read, and the rights and row security on a partition;
// and the rows a check would refuse (as of 2026-12-12), each count held against PostgreSQL's own
// verdict on the same `ADD CONSTRAINT` or `VALIDATE CONSTRAINT`: NULL passing, an inheritance
// child, `NO INHERIT`, partitions at any depth, a foreign partition never read, a pending detach,
// a check added NOT VALID, a renamed table and a whole-row reference, a function of `public` the
// target has or lacks, an error on a row, the rights, row security, the time limit and a schema
// change it gives way to; and the rows a foreign key would refuse (as of 2026-12-12), each count
// held against PostgreSQL's own verdict on the same `ADD FOREIGN KEY` or `VALIDATE`: NULL keys,
// MATCH SIMPLE and FULL, an integer to a bigint, varchar to text, an enum, char(n), the referenced
// column's collation, an inheritance parent and child on either side, partitions at any depth, a
// foreign partition, a pending detach, a referenced table of another schema (read, not readable,
// row security), a referenced table the change adds, DEFERRABLE, NOT VALID, the time limit and a
// schema change it gives way to; and, from PostgreSQL 18, a key made enforced and one added NOT
// VALID to a partitioned table; and the values a narrower type would not fit (as of 2026-12-20),
// every pair held against the real `ALTER COLUMN ... TYPE` (what fails, what it changes, each
// bound exactly and one past), a text made an integer where the server has no safe test of it, a
// renamed column, partitions, a foreign partition, inheritance, one scan with NULLs, and a role
// whose path puts a function of `public` first; and the sequence of an identity column whose type
// narrows, held against the same `ALTER`, from PostgreSQL 17 a partitioned table's too

import { describe, expect, test } from 'bun:test';
import { Client } from 'pg';

import { closedPort, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  type DatabaseConnection,
  describePostgres,
  forMajor,
  freshDatabase,
  type TestDatabase,
  testRole
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { type Narrowing, narrowingOf } from '../findings/type-changes.ts';
import type { FindingRows, NotCountedReason } from '../review/types.ts';
import type { PrintedReference } from '../snapshot/types.ts';
import { countRows } from './count.ts';
import {
  changeWhileCounting,
  changingBeforeScan,
  checking,
  duplicates,
  equalityOf,
  everyRow,
  keyColumn,
  keyExpression,
  labelled,
  lingeringScans,
  lostTable,
  lostValues,
  namedKeyPart,
  notFitting,
  nulls,
  pointing,
  tableOf
} from './rows.fixtures.ts';
import type { ForeignKeyEquality, ForeignKeyQuestion, KeyColumn, RowQuestion } from './types.ts';

// A role's login, as `testRole` gives it
interface Login {
  user: string;
  password: string;
}

// A time limit, in seconds, under what a count waits for a lock (`ROWS_LOCK_TIMEOUT_MILLIS`, a
// second), so a table that stays locked ends a count by its time and not by its lock
const LIMIT_UNDER_LOCK_WAIT = 0.9;

// What a count of questions as a role gave: each finding's `rows`, and the words of those that
// failed, as text
async function countAs(
  connection: DatabaseConnection,
  questions: RowQuestion[],
  options: {
    login?: Login;
    limitSeconds?: number;
    open?: Parameters<typeof countRows>[0]['open'];
    compared?: Parameters<typeof countRows>[0]['compared'];
  } = {}
) {
  const counted = await countRows({
    settings: settingsOf(connection, undefined, options.login),
    environment: 'production',
    questions,
    compared: options.compared ?? (() => true),
    limitSeconds: options.limitSeconds ?? 60,
    ...(options.open === undefined ? {} : { open: options.open })
  });
  return {
    rows: counted.rows,
    said: new Map([...counted.problems].map(([finding, words]) => [finding, plain(words)])),
    leafNames: counted.leafNames,
    partitions: counted.partitions,
    tables: counted.tables,
    referenced: counted.referenced,
    labels: counted.labels
  };
}

// A key column of an integer: `int4_ops` and no collation
function integer(name: string): KeyColumn {
  return keyColumn(name, {
    operatorClass: namedKeyPart('operator-class', 'int4_ops'),
    collation: null
  });
}

// A server for foreign tables that nothing can reach: `postgres_fdw`, pointed at a port nothing
// listens on, so any connection to it is refused at once, with a mapping for the test's user. A
// count that reads a foreign table of it fails, which a count that does not read one cannot
async function unreachableServer(sql: Client): Promise<void> {
  await sql.query('CREATE EXTENSION postgres_fdw');
  await sql.query(
    "CREATE SERVER far FOREIGN DATA WRAPPER postgres_fdw OPTIONS (host '127.0.0.1', port '1', dbname 'none')"
  );
  await sql.query("CREATE USER MAPPING FOR CURRENT_USER SERVER far OPTIONS (user 'nobody')");
}

// A table `fp` of `id` and `v`, partitioned by range of `id`: a local partition `fp1` (0 to 99) and
// a foreign one, `fp2` (100 to 199), on a server nothing can reach (`unreachableServer`)
async function partitionedWithForeign(sql: Client): Promise<void> {
  await unreachableServer(sql);
  await sql.query('CREATE TABLE fp (id int, v text) PARTITION BY RANGE (id)');
  await sql.query('CREATE TABLE fp1 PARTITION OF fp FOR VALUES FROM (0) TO (100)');
  await sql.query(
    'CREATE FOREIGN TABLE fp2 PARTITION OF fp FOR VALUES FROM (100) TO (200) SERVER far'
  );
}

// Leaves the detach of a partition pending, as a `DETACH PARTITION ... CONCURRENTLY` cancelled in
// its second step does (as of 2026-12-11): another session holds the read locks of a plan of the
// parent (`EXPLAIN` plans it with every partition and reads none, a foreign one too), which the
// detach waits for until its time runs out. PostgreSQL leaves such a partition
// out of the statements it runs on the parent (`pg_inherits.inhdetachpending`), and the test says
// the detach is pending before it goes on
async function leavePendingDetach(
  connection: DatabaseConnection,
  sql: Client,
  parent: string,
  partition: string
): Promise<void> {
  await withSession(connection, async (reading) => {
    await reading.query('BEGIN');
    await reading.query(`EXPLAIN SELECT * FROM ${parent}`);
    await sql.query('SET statement_timeout = 500');
    try {
      await expect(
        sql.query(`ALTER TABLE ${parent} DETACH PARTITION ${partition} CONCURRENTLY`)
      ).rejects.toThrow('statement timeout');
    } finally {
      await sql.query('RESET statement_timeout');
    }
  });
  const { rows } = await sql.query<{ inhdetachpending: boolean }>(
    'SELECT inhdetachpending FROM pg_inherits WHERE inhrelid = $1::regclass',
    [partition]
  );

  expect(rows).toEqual([{ inhdetachpending: true }]);
}

// Runs the query a count gives to copy (every statement of it) and gives the rows of its SELECT; a
// query that leaves the session's search path changed or its transaction open fails the test
async function listed(sql: Client, query: string): Promise<Record<string, unknown>[]> {
  const before = await sql.query<{ search_path: string }>('SHOW search_path');
  const result = await sql.query(query);
  const after = await sql.query<{ search_path: string }>('SHOW search_path');
  const results = Array.isArray(result) ? result : [result];

  expect(after.rows).toEqual(before.rows);
  expect(results.at(-1)?.command).toBe('COMMIT');

  return results.findLast((one) => one.command === 'SELECT')?.rows ?? [];
}

// The `rows` a count gave a finding, or the test fails
function rowsOf(counted: { rows: ReadonlyMap<number, FindingRows> }, finding: number): FindingRows {
  const rows = counted.rows.get(finding);
  if (rows === undefined) throw new Error(`Expected a count for finding ${finding}.`);
  return rows;
}

// The reason each finding has no number, by finding; null for one counted
function reasonsOf(counted: {
  rows: ReadonlyMap<number, FindingRows>;
}): [number, NotCountedReason | null][] {
  return [...counted.rows].map(([finding, rows]) => [finding, rows.notCounted]);
}

// A table of `orders`, with the given number of rows of which the first `unshipped` hold NULL in
// `shipped_at`, made by the test's superuser
async function ordersWith(sql: Client, rows: number, unshipped: number): Promise<void> {
  await sql.query(
    'CREATE TABLE orders (id integer PRIMARY KEY, shipped_at timestamptz, note text)'
  );
  await sql.query(
    `INSERT INTO orders (id, shipped_at)
     SELECT n, CASE WHEN n <= $2 THEN NULL ELSE now() END FROM generate_series(1, $1::int) AS n`,
    [rows, unshipped]
  );
}

// A role of the test's own that may connect to the test's database, with the rights the grants
// give: each the statement's text, with `$role` standing for the role's name
async function roleWith(
  { connection, sql }: TestDatabase,
  kind: string,
  ...grants: string[]
): Promise<Login> {
  const login = await testRole(connection, sql, kind);
  for (const grant of grants) {
    await sql.query(grant.replaceAll('$role', `"${login.user}"`));
  }
  return login;
}

// Runs work with a connection of the test's own to the database as the superuser, ended after it
// whatever happens, as the test's database refuses to be dropped while one is open
async function withSession<Result>(
  connection: DatabaseConnection,
  work: (client: Client) => Promise<Result>
): Promise<Result> {
  const client = new Client({
    host: connection.host,
    port: connection.port,
    database: connection.database,
    user: connection.user,
    password: connection.password
  });
  client.on('error', () => {});
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

// Runs work while another session holds a lock on a table, taken by the statement in a transaction
// it leaves open; the session ends, and the lock with it, after the work whatever happens
function whileLocked<Result>(
  connection: DatabaseConnection,
  statement: string,
  work: () => Promise<Result>
): Promise<Result> {
  return withSession(connection, async (client) => {
    await client.query('BEGIN');
    await client.query(statement);
    return await work();
  });
}

// Makes tables of the sizes given, each with a column `at` that holds NULL, and has the server
// analyze them so it knows their sizes, as it has by the time a table is worth counting
async function sizedTables(
  sql: Client,
  sizes: readonly (readonly [name: string, rows: number])[]
): Promise<void> {
  for (const [name, rows] of sizes) {
    await sql.query(`CREATE TABLE ${name} (id integer, at timestamptz)`);
    await sql.query(`INSERT INTO ${name} (id) SELECT n FROM generate_series(1, ${rows}) AS n`);
    await sql.query(`ANALYZE ${name}`);
  }
}

// How many statements of the test's database sleep now
async function asleepIn(sql: Client): Promise<number> {
  const { rows } = await sql.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND wait_event = 'PgSleep'`
  );
  return rows[0]?.n ?? -1;
}

// The names of a table's columns, as the superuser sees them
async function columnsOf(sql: Client, table: string): Promise<string[]> {
  const { rows } = await sql.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`,
    [table]
  );
  return rows.map(({ column_name: name }) => name);
}

// How many sessions of the program under test are on the test's database
async function sessionsOpen(sql: Client): Promise<number> {
  const { rows } = await sql.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND application_name = 'bfloo'`
  );
  return rows[0]?.n ?? -1;
}

describePostgres(
  "the run's server",
  () => {
    describe('countRows, what it counts', () => {
      test('counts the rows that hold NULL in a column, with the table’s rows and the query to copy', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 10, 3);

        const counted = await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')]);

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'null',
          count: 3,
          changed: null,
          sequenceValue: null,
          tableRows: 10,
          values: null,
          nameInTarget: null,
          query:
            'SELECT * FROM public.orders WHERE shipped_at IS NOT DISTINCT FROM NULL LIMIT 100;',
          notCounted: null
        });
        expect(counted.said.size).toBe(0);
      });

      test('counts a composite value whose fields are all NULL as no NULL, as NOT NULL lets it through', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE pair AS (a int, b int)`);
        await sql.query(`CREATE TABLE places (id int, spot pair)`);
        await sql.query(
          `INSERT INTO places VALUES (1, NULL), (2, ROW(NULL, NULL)), (3, ROW(1, NULL)), (4, ROW(1, 2))`
        );

        const counted = await countAs(connection, [nulls(0, tableOf('places'), 'spot')]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 4, notCounted: null });

        await sql.query(`DELETE FROM places WHERE spot IS NOT DISTINCT FROM NULL`);
        await sql.query(`ALTER TABLE places ALTER COLUMN spot SET NOT NULL`);
      });

      test('counts a table and column named with a backslash on a server whose standard_conforming_strings is off', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          `ALTER DATABASE "${connection.database}" SET standard_conforming_strings = off`
        );
        await sql.query(`CREATE TABLE "back\\slash" ("it's\\" int)`);
        await sql.query(`INSERT INTO "back\\slash" VALUES (NULL), (1)`);

        const counted = await countAs(connection, [nulls(0, tableOf('back\\slash'), "it's\\")]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2, notCounted: null });
      });

      test('counts none, with no query, when no row holds NULL', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 10, 0);

        const counted = await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 10, query: null });
      });

      test('counts a table with no rows as none of its rows', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 0, 0);

        const counted = await countAs(connection, [
          nulls(0, tableOf('orders'), 'shipped_at'),
          everyRow(1, tableOf('orders'))
        ]);

        expect([rowsOf(counted, 0), rowsOf(counted, 1)]).toMatchObject([
          { counted: 'null', count: 0, tableRows: 0, query: null },
          { counted: 'all', count: 0, tableRows: 0, query: null }
        ]);
      });

      test('counts every row of a table for a column the change adds, with a query for them', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 7, 0);

        const counted = await countAs(connection, [everyRow(0, tableOf('orders'))]);

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'all',
          count: 7,
          changed: null,
          sequenceValue: null,
          tableRows: 7,
          values: null,
          nameInTarget: null,
          query: 'SELECT * FROM public.orders LIMIT 100;',
          notCounted: null
        });
      });

      test('reads a table once for every question about it', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 10, 4);
        await sql.query('UPDATE orders SET note = NULL WHERE id > 2');
        await sql.query("UPDATE orders SET note = 'x' WHERE id <= 2");

        const counted = await countAs(connection, [
          nulls(0, tableOf('orders'), 'shipped_at'),
          nulls(5, tableOf('orders'), 'note'),
          everyRow(7, tableOf('orders'))
        ]);

        expect([0, 5, 7].map((finding) => rowsOf(counted, finding).count)).toEqual([4, 8, 10]);
      });

      test('keeps the target’s name a question gives for a column or a table the change renames', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 4, 1);

        const counted = await countAs(connection, [
          nulls(0, tableOf('orders'), 'shipped_at', 'public.orders.shipped_at'),
          everyRow(1, tableOf('orders'), 'public.orders')
        ]);

        expect([rowsOf(counted, 0), rowsOf(counted, 1)]).toMatchObject([
          { count: 1, nameInTarget: 'public.orders.shipped_at' },
          { count: 4, nameInTarget: 'public.orders' }
        ]);
      });

      test('counts names that need quotes, in another schema, with the query written as SQL takes them', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE SCHEMA "Sales Team"');
        await sql.query(
          'CREATE TABLE "Sales Team"."Order Items" (id integer, "Shipped ""At""" timestamptz)'
        );
        await sql.query('INSERT INTO "Sales Team"."Order Items" (id) VALUES (1), (2)');

        const counted = await countAs(connection, [
          nulls(0, tableOf('Order Items', 'Sales Team'), 'Shipped "At"')
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 2,
          tableRows: 2,
          query:
            'SELECT * FROM "Sales Team"."Order Items" WHERE "Shipped ""At""" IS NOT DISTINCT FROM NULL LIMIT 100;'
        });
      });

      test('counts a partitioned table through its parent, partitions included', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          'CREATE TABLE events (id integer, seen_at timestamptz) PARTITION BY RANGE (id)'
        );
        await sql.query('CREATE TABLE events_low PARTITION OF events FOR VALUES FROM (0) TO (100)');
        await sql.query(
          'CREATE TABLE events_high PARTITION OF events FOR VALUES FROM (100) TO (200)'
        );
        await sql.query('INSERT INTO events (id) VALUES (1), (2), (101)');
        await sql.query('INSERT INTO events VALUES (150, now())');

        const counted = await countAs(connection, [nulls(0, tableOf('events'), 'seen_at')]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, tableRows: 4, notCounted: null });
      });

      test('counts a column that holds a value the same as NULL, never as NULL', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE tags (id integer, name text)');
        await sql.query("INSERT INTO tags VALUES (1, ''), (2, 'null'), (3, NULL)");

        const counted = await countAs(connection, [nulls(0, tableOf('tags'), 'name')]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 3 });
      });

      test('gives nothing, and opens nothing, for no question', async () => {
        const { connection, sql } = await freshDatabase();

        const counted = await countAs(connection, []);

        expect(counted.rows.size).toBe(0);
        expect(await sessionsOpen(sql)).toBe(0);
      });
    });

    describe('countRows, foreign partitions and inheritance children', () => {
      test('counts the local partitions only, never reading the foreign one, whose server is down', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query("INSERT INTO fp VALUES (1, NULL), (2, 'a'), (3, NULL), (4, 'b')");

        const counted = await countAs(connection, [
          nulls(0, tableOf('fp'), 'v'),
          everyRow(1, tableOf('fp'))
        ]);

        // The foreign partition cannot be read: a count through the table fails, which proves the
        // count above never did
        await expect(sql.query('SELECT count(*) FROM fp')).rejects.toThrow(
          'could not connect to server'
        );
        expect([rowsOf(counted, 0), rowsOf(counted, 1)]).toMatchObject([
          { counted: 'null', count: 2, tableRows: 4, query: null, notCounted: null },
          { counted: 'all', count: 4, tableRows: 4, query: null, notCounted: null }
        ]);
        expect(counted.leafNames.size).toBe(0);
      });

      test('counts every local table below a partitioned table, at any depth, and none of the foreign ones', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        await sql.query('CREATE TABLE deep (id int, v text) PARTITION BY RANGE (id)');
        await sql.query(
          'CREATE TABLE deep_mid PARTITION OF deep FOR VALUES FROM (0) TO (100) PARTITION BY RANGE (id)'
        );
        await sql.query('CREATE TABLE deep_a PARTITION OF deep_mid FOR VALUES FROM (0) TO (50)');
        await sql.query(
          'CREATE FOREIGN TABLE deep_b PARTITION OF deep_mid FOR VALUES FROM (50) TO (100) SERVER far'
        );
        await sql.query('CREATE TABLE deep_c PARTITION OF deep FOR VALUES FROM (100) TO (200)');
        await sql.query('INSERT INTO deep VALUES (1, NULL), (2, NULL), (3, $1), (150, NULL)', [
          'x'
        ]);

        const counted = await countAs(connection, [nulls(0, tableOf('deep'), 'v')]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, tableRows: 4, notCounted: null });
      });

      test('counts none of none for a partitioned table whose every partition is foreign', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        await sql.query('CREATE TABLE remote (id int, v text) PARTITION BY RANGE (id)');
        await sql.query(
          'CREATE FOREIGN TABLE remote_1 PARTITION OF remote FOR VALUES FROM (0) TO (100) SERVER far'
        );

        const counted = await countAs(connection, [nulls(0, tableOf('remote'), 'v')]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 0,
          tableRows: 0,
          query: null,
          notCounted: null
        });
      });

      test('does not count a unique key on a partitioned table with a foreign partition, which no key can be made on', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query('INSERT INTO fp VALUES (1, NULL), (2, NULL)');

        const counted = await countAs(connection, [duplicates(0, tableOf('fp'), [integer('id')])]);

        await expect(sql.query('CREATE UNIQUE INDEX fp_u ON fp (id)')).rejects.toThrow(
          'cannot create unique index on partitioned table'
        );
        expect(rowsOf(counted, 0)).toEqual({
          counted: 'duplicate',
          count: null,
          changed: null,
          sequenceValue: null,
          tableRows: null,
          values: null,
          nameInTarget: null,
          query: null,
          notCounted: 'foreign_partition'
        });
        expect(counted.said.size).toBe(0);
      });

      test('does not count a key on a table whose foreign partition is below a partitioned partition', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        await sql.query('CREATE TABLE deep (id int, v text) PARTITION BY RANGE (id)');
        await sql.query(
          'CREATE TABLE deep_mid PARTITION OF deep FOR VALUES FROM (0) TO (100) PARTITION BY RANGE (id)'
        );
        await sql.query(
          'CREATE FOREIGN TABLE deep_b PARTITION OF deep_mid FOR VALUES FROM (0) TO (100) SERVER far'
        );

        const counted = await countAs(connection, [
          duplicates(0, tableOf('deep'), [integer('id')])
        ]);

        expect(reasonsOf(counted)).toEqual([[0, 'foreign_partition']]);
      });

      test('counts a key on a partitioned table with local partitions only through the table', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE local (id int, v text) PARTITION BY RANGE (id)');
        await sql.query('CREATE TABLE local_a PARTITION OF local FOR VALUES FROM (0) TO (100)');
        await sql.query('CREATE TABLE local_b PARTITION OF local FOR VALUES FROM (100) TO (200)');
        await sql.query("INSERT INTO local VALUES (1, 'a'), (1, 'b'), (150, 'c')");

        const counted = await countAs(connection, [
          duplicates(0, tableOf('local'), [integer('id')])
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, values: 1, tableRows: 3 });
      });

      test('counts a key on an inheritance parent over its own rows only, as its unique index covers no child', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE ip (email text)');
        await sql.query('CREATE TABLE ic () INHERITS (ip)');
        await sql.query("INSERT INTO ip VALUES ('a')");
        await sql.query("INSERT INTO ic VALUES ('a')");

        const counted = await countAs(connection, [duplicates(0, tableOf('ip'), ['email'])]);
        await sql.query('CREATE UNIQUE INDEX ip_u ON ip (email)');

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 0,
          values: 0,
          tableRows: 1,
          query: null,
          notCounted: null
        });
      });

      test('counts the duplicates of an inheritance parent’s own rows, and gives a query that lists them FROM ONLY the parent', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE ip (email text)');
        await sql.query('CREATE TABLE ic () INHERITS (ip)');
        await sql.query("INSERT INTO ip VALUES ('a'), ('a'), ('b')");
        await sql.query("INSERT INTO ic VALUES ('b')");

        const counted = await countAs(connection, [duplicates(0, tableOf('ip'), ['email'])]);

        const rows = rowsOf(counted, 0);

        expect(rows).toMatchObject({ count: 2, values: 1, tableRows: 3 });
        expect(rows.query).toContain('FROM ONLY public.ip WHERE');
        expect(await listed(sql, rows.query ?? '')).toMatchObject([
          { email: 'a', bfloo_shared: '2' },
          { email: 'a', bfloo_shared: '2' }
        ]);
        await expect(sql.query('CREATE UNIQUE INDEX ip_u ON ip (email)')).rejects.toThrow(
          'could not create unique index'
        );
      });

      test('counts the NULLs of an inheritance parent and of its children, which SET NOT NULL checks too', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE nc (v text)');
        await sql.query('CREATE TABLE ncc () INHERITS (nc)');
        await sql.query("INSERT INTO nc VALUES (NULL), ('a')");
        await sql.query('INSERT INTO ncc VALUES (NULL)');

        const counted = await countAs(connection, [nulls(0, tableOf('nc'), 'v')]);

        await expect(sql.query('ALTER TABLE nc ALTER COLUMN v SET NOT NULL')).rejects.toThrow(
          'contains null values'
        );
        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 3 });
      });

      test('counts the NULLs of an inheritance parent and its local children, never its foreign child', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        await sql.query('CREATE TABLE ip2 (v text)');
        await sql.query('CREATE TABLE lc () INHERITS (ip2)');
        await sql.query('CREATE FOREIGN TABLE fc () INHERITS (ip2) SERVER far');
        await sql.query("INSERT INTO ip2 VALUES (NULL), ('a')");
        await sql.query('INSERT INTO lc VALUES (NULL), (NULL)');

        const counted = await countAs(connection, [
          nulls(0, tableOf('ip2'), 'v'),
          everyRow(1, tableOf('ip2'))
        ]);

        await expect(sql.query('SELECT count(*) FROM ip2')).rejects.toThrow(
          'could not connect to server'
        );
        expect([rowsOf(counted, 0), rowsOf(counted, 1)]).toMatchObject([
          { count: 3, tableRows: 4, notCounted: null },
          { count: 4, tableRows: 4, notCounted: null }
        ]);
      });

      test('counts a key on an inheritance parent with a foreign child over the parent’s own rows', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        await sql.query('CREATE TABLE ip3 (email text)');
        await sql.query('CREATE FOREIGN TABLE fc3 () INHERITS (ip3) SERVER far');
        await sql.query("INSERT INTO ip3 VALUES ('a'), ('a')");

        const counted = await countAs(connection, [duplicates(0, tableOf('ip3'), ['email'])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, values: 1, tableRows: 2 });
      });

      test('says no_read_right, naming the leaf, for a role granted the parent only', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await partitionedWithForeign(sql);
        await sql.query('INSERT INTO fp VALUES (1, NULL)');
        const login = await roleWith(database, 'parent_only', 'GRANT SELECT ON fp TO $role');

        const counted = await countAs(connection, [nulls(0, tableOf('fp'), 'v')], { login });

        expect(reasonsOf(counted)).toEqual([[0, 'no_read_right']]);
        expect(counted.leafNames).toEqual(new Map([[0, 'public.fp1']]));
        expect(counted.said.size).toBe(0);
      });

      test('leaves a local partition whose detach is pending out of the count, as the statement does', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query('CREATE TABLE fp3 PARTITION OF fp FOR VALUES FROM (200) TO (300)');
        await sql.query("INSERT INTO fp VALUES (1, 'a'), (250, NULL), (251, NULL)");
        await leavePendingDetach(connection, sql, 'fp', 'fp3');

        const counted = await countAs(connection, [nulls(0, tableOf('fp'), 'v')]);

        const altered = await sql.query('ALTER TABLE fp ALTER COLUMN v SET NOT NULL');

        expect(altered.command).toBe('ALTER');
        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 1, notCounted: null });
      });

      test('does not take a foreign partition whose detach is pending for one a key cannot be made on', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query('INSERT INTO fp VALUES (1, NULL), (1, NULL)');
        await leavePendingDetach(connection, sql, 'fp', 'fp2');

        const counted = await countAs(connection, [duplicates(0, tableOf('fp'), [integer('id')])]);

        await expect(sql.query('CREATE UNIQUE INDEX fp_u ON fp (id)')).rejects.toThrow(
          'could not create unique index'
        );
        expect(rowsOf(counted, 0)).toMatchObject({
          count: 2,
          values: 1,
          tableRows: 2,
          notCounted: null
        });
      });

      test('counts for a role granted the column of every local leaf', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await partitionedWithForeign(sql);
        await sql.query('INSERT INTO fp VALUES (1, NULL), (2, $1)', ['x']);
        const login = await roleWith(
          database,
          'leaf_reader',
          'GRANT SELECT ON fp TO $role',
          'GRANT SELECT (v) ON fp1 TO $role'
        );

        const counted = await countAs(connection, [nulls(0, tableOf('fp'), 'v')], { login });

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2, notCounted: null });
      });

      test('says row_security, naming the leaf row security applies to', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await partitionedWithForeign(sql);
        await sql.query('INSERT INTO fp VALUES (1, NULL), (2, $1)', ['x']);
        const login = await roleWith(
          database,
          'leaf_filtered',
          'GRANT SELECT ON fp TO $role',
          'GRANT SELECT (v) ON fp1 TO $role'
        );
        await sql.query('ALTER TABLE fp1 ENABLE ROW LEVEL SECURITY');
        await sql.query('CREATE POLICY only_one ON fp1 FOR SELECT USING (id = 1)');

        const filtered = await countAs(connection, [nulls(0, tableOf('fp'), 'v')], { login });

        expect(reasonsOf(filtered)).toEqual([[0, 'row_security']]);
        expect(filtered.leafNames).toEqual(new Map([[0, 'public.fp1']]));
      });
    });

    describe('countRows, what a drop loses', () => {
      // A table `events` of `id` and `kind`, partitioned by range of `id`: `events_a` (0 to 99) and
      // `events_b` (100 to 199), with two rows in the first, of which one holds a `kind`, and three
      // in the second, all of which do
      async function partitionedEvents(sql: Client): Promise<void> {
        await sql.query('CREATE TABLE events (id int, kind text) PARTITION BY RANGE (id)');
        await sql.query('CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100)');
        await sql.query('CREATE TABLE events_b PARTITION OF events FOR VALUES FROM (100) TO (200)');
        await sql.query(
          "INSERT INTO events VALUES (1, 'x'), (2, NULL), (101, 'y'), (102, 'z'), (103, 'w')"
        );
      }

      // How many rows a query to copy lists, which the test runs as the superuser
      async function listedBy(sql: Client, query: string | null): Promise<number> {
        if (query === null) throw new Error('Expected a query to copy.');
        return (await sql.query(query)).rows.length;
      }

      test('counts the rows that hold a value in the dropped column, and lists them by the query', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE orders (id int, nickname text)');
        await sql.query("INSERT INTO orders VALUES (1, 'a'), (2, NULL), (3, ''), (4, 'b')");

        const counted = await countAs(connection, [
          lostValues(0, tableOf('orders'), 'nickname', [])
        ]);

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'value',
          count: 3,
          changed: null,
          sequenceValue: null,
          tableRows: 4,
          values: null,
          nameInTarget: null,
          query: 'SELECT * FROM ONLY public.orders WHERE nickname IS DISTINCT FROM NULL LIMIT 100;',
          notCounted: null
        });
        expect(await listedBy(sql, rowsOf(counted, 0).query)).toBe(3);
        expect(counted.partitions.size).toBe(0);
      });

      test('counts none, with no query, when no row holds a value in the dropped column', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE orders (id int, nickname text)');
        await sql.query('INSERT INTO orders (id) VALUES (1), (2)');

        const counted = await countAs(connection, [
          lostValues(0, tableOf('orders'), 'nickname', [])
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 2, query: null });
      });

      test('counts a composite whose fields are all NULL as a value, which the column holds', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TYPE pair AS (a int, b int)');
        await sql.query('CREATE TABLE orders (id int, p pair)');
        await sql.query(
          'INSERT INTO orders VALUES (1, ROW(NULL, NULL)), (2, NULL), (3, ROW(1, 2))'
        );

        const counted = await countAs(connection, [lostValues(0, tableOf('orders'), 'p', [])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 3 });
      });

      test('counts a stored generated column like any other, as it holds its values', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          'CREATE TABLE orders (id int, double int GENERATED ALWAYS AS (id * 2) STORED)'
        );
        await sql.query('INSERT INTO orders (id) VALUES (1), (2), (NULL)');

        const counted = await countAs(connection, [lostValues(0, tableOf('orders'), 'double', [])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 3 });
      });

      test('counts every row of a dropped table, with the query that lists them', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE audit_log (id int)');
        await sql.query('INSERT INTO audit_log VALUES (1), (2), (3)');

        const counted = await countAs(connection, [lostTable(0, tableOf('audit_log'), [])]);

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'all',
          count: 3,
          changed: null,
          sequenceValue: null,
          tableRows: 3,
          values: null,
          nameInTarget: null,
          query: 'SELECT * FROM ONLY public.audit_log LIMIT 100;',
          notCounted: null
        });
        expect(await listedBy(sql, rowsOf(counted, 0).query)).toBe(3);
      });

      test('counts none of a dropped table with no row, with no query', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE sessions_old (id int)');

        const counted = await countAs(connection, [lostTable(0, tableOf('sessions_old'), [])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 0, query: null });
      });

      test('counts the own rows of an inheritance parent, never its children’s, which have findings of their own', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE ip (id int, v text)');
        await sql.query('CREATE TABLE ic () INHERITS (ip)');
        await sql.query("INSERT INTO ip VALUES (1, 'a'), (2, NULL)");
        await sql.query("INSERT INTO ic VALUES (3, 'b'), (4, 'c'), (5, 'd')");

        const counted = await countAs(connection, [
          lostTable(0, tableOf('ip'), []),
          lostValues(1, tableOf('ip'), 'v', []),
          lostTable(2, tableOf('ic'), [])
        ]);

        expect((await sql.query('SELECT count(*)::int AS n FROM ip')).rows).toEqual([{ n: 5 }]);
        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 2 });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 1, tableRows: 2 });
        expect(rowsOf(counted, 2)).toMatchObject({ count: 3, tableRows: 3 });
        expect(await listedBy(sql, rowsOf(counted, 0).query)).toBe(2);
      });

      test('sums the partitions of a dropped partitioned table, which holds no row itself', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);

        const counted = await countAs(connection, [lostTable(0, tableOf('events'), [])]);

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'all',
          count: 5,
          changed: null,
          sequenceValue: null,
          tableRows: 5,
          values: null,
          nameInTarget: null,
          query: 'SELECT * FROM public.events LIMIT 100;',
          notCounted: null
        });
        expect(counted.partitions).toEqual(new Map([[0, 2]]));
        expect(await listedBy(sql, rowsOf(counted, 0).query)).toBe(5);
      });

      test('sums the rows that hold a value in the dropped column of a partitioned table', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);

        const counted = await countAs(connection, [lostValues(0, tableOf('events'), 'kind', [])]);

        expect(rowsOf(counted, 0)).toMatchObject({
          counted: 'value',
          count: 4,
          tableRows: 5,
          query: 'SELECT * FROM public.events WHERE kind IS DISTINCT FROM NULL LIMIT 100;'
        });
        expect(counted.partitions).toEqual(new Map([[0, 2]]));
        expect(await listedBy(sql, rowsOf(counted, 0).query)).toBe(4);
      });

      test('sums a sub-partitioned table over its leaves, and a partition apart over its own', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE deep (id int, v text) PARTITION BY RANGE (id)');
        await sql.query(
          'CREATE TABLE deep_mid PARTITION OF deep FOR VALUES FROM (0) TO (100) PARTITION BY RANGE (id)'
        );
        await sql.query('CREATE TABLE deep_a PARTITION OF deep_mid FOR VALUES FROM (0) TO (50)');
        await sql.query('CREATE TABLE deep_b PARTITION OF deep_mid FOR VALUES FROM (50) TO (100)');
        await sql.query('CREATE TABLE deep_c PARTITION OF deep FOR VALUES FROM (100) TO (200)');
        await sql.query("INSERT INTO deep VALUES (1, 'a'), (60, 'b'), (61, NULL), (150, 'c')");

        const counted = await countAs(connection, [
          lostTable(0, tableOf('deep'), []),
          lostTable(1, tableOf('deep_mid'), []),
          lostTable(2, tableOf('deep_a'), [])
        ]);

        expect([0, 1, 2].map((finding) => rowsOf(counted, finding).count)).toEqual([4, 3, 1]);
        expect(counted.partitions).toEqual(
          new Map([
            [0, 3],
            [1, 2]
          ])
        );
      });

      test('leaves out a partition the change detaches first, with its rows, and gives no query', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);

        const counted = await countAs(connection, [
          lostTable(0, tableOf('events'), [tableOf('events_b')]),
          lostValues(1, tableOf('events'), 'kind', [tableOf('events_b')])
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 2, query: null });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 1, tableRows: 2, query: null });
        expect(counted.partitions).toEqual(
          new Map([
            [0, 1],
            [1, 1]
          ])
        );
      });

      test('counts a partition’s own finding beside its parent’s sum, each with its own count', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);

        const counted = await countAs(connection, [
          lostTable(0, tableOf('events'), []),
          lostTable(1, tableOf('events_b'), []),
          lostValues(2, tableOf('events_b'), 'kind', [])
        ]);

        expect([0, 1, 2].map((finding) => rowsOf(counted, finding).count)).toEqual([5, 3, 3]);
      });

      test('takes a partition whose detach is pending into a dropped table’s sum, as DROP TABLE drops it too', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);
        await sql.query('CREATE TABLE events_p PARTITION OF events FOR VALUES FROM (200) TO (300)');
        await sql.query("INSERT INTO events VALUES (250, 'p'), (251, 'q')");
        await leavePendingDetach(connection, sql, 'events', 'events_p');

        const counted = await countAs(connection, [lostTable(0, tableOf('events'), [])]);

        // The partition is gone with the table, so its rows are lost: a read through the table
        // leaves them out, so the count has no query to copy
        await sql.query('DROP TABLE events');
        const gone = await sql.query('SELECT to_regclass($1) AS found', ['events_p']);

        expect(gone.rows).toEqual([{ found: null }]);
        expect(rowsOf(counted, 0)).toMatchObject({ count: 7, tableRows: 7, query: null });
        expect(counted.partitions).toEqual(new Map([[0, 3]]));
      });

      test('leaves a partition whose detach is pending out of a dropped column’s sum, which stays on it', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);
        await sql.query('CREATE TABLE events_p PARTITION OF events FOR VALUES FROM (200) TO (300)');
        await sql.query("INSERT INTO events VALUES (250, 'p'), (251, 'q')");
        await leavePendingDetach(connection, sql, 'events', 'events_p');

        const counted = await countAs(connection, [lostValues(0, tableOf('events'), 'kind', [])]);

        await sql.query('ALTER TABLE events DROP COLUMN kind');

        expect(await columnsOf(sql, 'events_p')).toContain('kind');
        expect(rowsOf(counted, 0)).toMatchObject({
          count: 4,
          tableRows: 5,
          query: 'SELECT * FROM public.events WHERE kind IS DISTINCT FROM NULL LIMIT 100;'
        });
        expect(counted.partitions).toEqual(new Map([[0, 2]]));
      });

      test('does not count a partitioned table with a partition in a schema the gate does not compare', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);
        await sql.query('CREATE SCHEMA archive');
        await sql.query(
          'CREATE TABLE archive.events_2019 PARTITION OF events FOR VALUES FROM (300) TO (400)'
        );
        await sql.query('INSERT INTO events VALUES (350, $1)', ['old']);

        const counted = await countAs(
          connection,
          [lostTable(0, tableOf('events'), []), lostValues(1, tableOf('events'), 'kind', [])],
          { compared: ({ namespace }) => namespace === 'public' }
        );

        const words =
          'archive.events_2019 is a partition of public.events in a schema the gate does not compare';

        expect(reasonsOf(counted)).toEqual([
          [0, 'partition_not_compared'],
          [1, 'partition_not_compared']
        ]);
        expect(counted.said).toEqual(
          new Map([
            [0, words],
            [1, words]
          ])
        );
        expect(counted.leafNames.size).toBe(0);
        expect(counted.partitions.size).toBe(0);
      });

      test('counts the local partitions only, never reading a foreign one, whose server is down', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query("INSERT INTO fp VALUES (1, 'a'), (2, NULL), (3, 'b')");

        const counted = await countAs(connection, [
          lostTable(0, tableOf('fp'), []),
          lostValues(1, tableOf('fp'), 'v', [])
        ]);

        await expect(sql.query('SELECT count(*) FROM fp')).rejects.toThrow(
          'could not connect to server'
        );
        expect([rowsOf(counted, 0), rowsOf(counted, 1)]).toMatchObject([
          { count: 3, tableRows: 3, query: null, notCounted: null },
          { count: 2, tableRows: 3, query: null, notCounted: null }
        ]);
        expect(counted.partitions).toEqual(
          new Map([
            [0, 1],
            [1, 1]
          ])
        );
      });

      test('says no_read_right, naming the partition, for a role granted the parent only', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await partitionedEvents(sql);
        const login = await roleWith(
          database,
          'parent_only_drop',
          'GRANT SELECT ON events TO $role'
        );

        const counted = await countAs(connection, [lostTable(0, tableOf('events'), [])], { login });

        expect(reasonsOf(counted)).toEqual([[0, 'no_read_right']]);
        expect(counted.leafNames).toEqual(new Map([[0, 'public.events_a']]));
      });

      test('counts for a role granted the column of the table and of every partition', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await partitionedEvents(sql);
        const login = await roleWith(
          database,
          'column_reader_drop',
          'GRANT SELECT (kind) ON events TO $role',
          'GRANT SELECT (kind) ON events_a TO $role',
          'GRANT SELECT (kind) ON events_b TO $role'
        );

        const counted = await countAs(connection, [lostValues(0, tableOf('events'), 'kind', [])], {
          login
        });

        expect(rowsOf(counted, 0)).toMatchObject({ count: 4, tableRows: 5, notCounted: null });
      });

      test('says no_read_right for a plain table whose dropped column the role may not read', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await sql.query('CREATE TABLE orders (id int, nickname text)');
        const login = await roleWith(database, 'id_only', 'GRANT SELECT (id) ON orders TO $role');

        const counted = await countAs(
          connection,
          [lostValues(0, tableOf('orders'), 'nickname', [])],
          {
            login
          }
        );

        expect(reasonsOf(counted)).toEqual([[0, 'no_read_right']]);
      });

      test('says row_security, naming the partition row security applies to', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await partitionedEvents(sql);
        const login = await roleWith(
          database,
          'filtered_drop',
          'GRANT SELECT ON events, events_a, events_b TO $role'
        );
        await sql.query('ALTER TABLE events_b ENABLE ROW LEVEL SECURITY');
        await sql.query('CREATE POLICY only_one ON events_b FOR SELECT USING (id = 101)');

        const counted = await countAs(connection, [lostTable(0, tableOf('events'), [])], { login });

        expect(reasonsOf(counted)).toEqual([[0, 'row_security']]);
        expect(counted.leafNames).toEqual(new Map([[0, 'public.events_b']]));
      });

      test('says time_limit for a count that has no time left, of a table dropped or of a column', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);

        const counted = await countAs(
          connection,
          [lostTable(0, tableOf('events'), []), lostValues(1, tableOf('events'), 'kind', [])],
          { limitSeconds: 0 }
        );

        expect(reasonsOf(counted)).toEqual([
          [0, 'time_limit'],
          [1, 'time_limit']
        ]);
      });

      test('gives way to a schema change that arrives during the count of a dropped table, which then goes through', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE audit_log (id int)');
        await sql.query('INSERT INTO audit_log VALUES (1)');

        const counted = await withSession(connection, (ddl) =>
          changeWhileCounting(
            countAs(connection, [lostTable(0, tableOf('audit_log'), [])], {
              open: lingeringScans(30)
            }),
            () => asleepIn(sql),
            () => ddl.query('ALTER TABLE audit_log ADD COLUMN extra integer')
          )
        );

        expect(reasonsOf(counted)).toEqual([[0, 'gave_way']]);
        expect(await columnsOf(sql, 'audit_log')).toContain('extra');
      });

      test('gives way to a schema change that arrives during the count of a partition, naming it', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);

        const counted = await withSession(connection, (ddl) =>
          changeWhileCounting(
            countAs(connection, [lostTable(0, tableOf('events'), [])], {
              open: lingeringScans(30)
            }),
            () => asleepIn(sql),
            () => ddl.query('ALTER TABLE events_a RENAME TO events_first')
          )
        );

        expect(reasonsOf(counted)).toEqual([[0, 'gave_way']]);
        expect(counted.leafNames).toEqual(new Map([[0, 'public.events_a']]));
        expect((await sql.query("SELECT to_regclass('events_first') AS found")).rows).toEqual([
          { found: 'events_first' }
        ]);
      });

      test('gives no number for a table a view replaced since the gate looked, running none of its code', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE audit_log (id int);
          CREATE FUNCTION called() RETURNS int LANGUAGE plpgsql
            AS $$ BEGIN RAISE EXCEPTION 'the function ran'; END $$`);

        const counted = await countAs(connection, [lostTable(0, tableOf('audit_log'), [])], {
          open: changingBeforeScan(() =>
            sql.query('DROP TABLE audit_log; CREATE VIEW audit_log AS SELECT called() AS id')
          )
        });

        expect(reasonsOf(counted)).toEqual([[0, 'failed']]);
        expect(counted.said.get(0)).toContain(
          'access to non-system view "audit_log" is restricted'
        );
      });
    });

    describe('countRows, what the role may read', () => {
      test('says no_read_right for a table the role has no right on, and counts the others', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await ordersWith(sql, 5, 2);
        await sql.query('CREATE TABLE invoices (id integer, due_at timestamptz)');
        await sql.query('INSERT INTO invoices (id) VALUES (1)');
        const login = await roleWith(database, 'reader', 'GRANT SELECT ON orders TO $role');

        const counted = await countAs(
          connection,
          [nulls(0, tableOf('invoices'), 'due_at'), nulls(1, tableOf('orders'), 'shipped_at')],
          { login }
        );

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'null',
          count: null,
          changed: null,
          sequenceValue: null,
          tableRows: null,
          values: null,
          nameInTarget: null,
          query: null,
          notCounted: 'no_read_right'
        });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 2, notCounted: null });
        expect(counted.said.size).toBe(0);
      });

      test('counts over a column the role has a right on, though it has none on the table', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await ordersWith(sql, 6, 2);
        const login = await roleWith(
          database,
          'columns',
          'GRANT SELECT (id, shipped_at) ON orders TO $role'
        );

        const counted = await countAs(
          connection,
          [
            nulls(0, tableOf('orders'), 'shipped_at'),
            nulls(1, tableOf('orders'), 'note'),
            everyRow(2, tableOf('orders'))
          ],
          { login }
        );

        expect(reasonsOf(counted)).toEqual([
          [0, null],
          [1, 'no_read_right'],
          [2, null]
        ]);
        expect([0, 2].map((finding) => rowsOf(counted, finding).count)).toEqual([2, 6]);
      });

      test('says no_read_right, and never fails, for a table in a schema the role may not use', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await sql.query('CREATE SCHEMA sales');
        await sql.query('CREATE TABLE sales.orders (id integer, shipped_at timestamptz)');
        await sql.query('GRANT SELECT ON sales.orders TO PUBLIC');
        await ordersWith(sql, 3, 1);
        const login = await roleWith(database, 'outsider');

        const counted = await countAs(
          connection,
          [
            nulls(0, tableOf('orders', 'sales'), 'shipped_at'),
            nulls(1, tableOf('orders'), 'shipped_at')
          ],
          { login }
        );

        expect(reasonsOf(counted)).toEqual([
          [0, 'no_read_right'],
          [1, 'no_read_right']
        ]);
        expect(counted.said.size).toBe(0);
      });

      test('says failed, in words, for a table the target lacks, and counts the others', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);

        const counted = await countAs(connection, [
          nulls(0, tableOf('gone'), 'shipped_at'),
          nulls(1, tableOf('orders'), 'shipped_at')
        ]);

        expect(reasonsOf(counted)).toEqual([
          [0, 'failed'],
          [1, null]
        ]);
        expect(counted.said).toEqual(new Map([[0, 'public.gone is not in the database']]));
      });

      test('says failed, in words, for a column the target lacks', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);

        const counted = await countAs(connection, [
          nulls(0, tableOf('orders'), 'dropped'),
          everyRow(1, tableOf('orders'))
        ]);

        expect(reasonsOf(counted)).toEqual([
          [0, 'failed'],
          [1, null]
        ]);
        expect(counted.said).toEqual(new Map([[0, 'public.orders has no column dropped']]));
      });

      test('says failed for a name that is a view, as it is no table', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);
        await sql.query('CREATE VIEW late_orders AS SELECT * FROM orders');

        const counted = await countAs(connection, [nulls(0, tableOf('late_orders'), 'shipped_at')]);

        expect(reasonsOf(counted)).toEqual([[0, 'failed']]);
      });
    });

    describe('countRows, row security', () => {
      // A table of ten orders with a policy that shows a role the first two, which every role reads
      async function filteredOrders(sql: Client): Promise<void> {
        await ordersWith(sql, 10, 5);
        await sql.query('ALTER TABLE orders ENABLE ROW LEVEL SECURITY');
        await sql.query('CREATE POLICY first_two ON orders FOR SELECT USING (id <= 2)');
      }

      test('counts none for a role row security shows only some rows, which a count would undercount', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await filteredOrders(sql);
        const login = await roleWith(database, 'filtered', 'GRANT SELECT ON orders TO $role');

        const counted = await countAs(
          connection,
          [nulls(0, tableOf('orders'), 'shipped_at'), everyRow(1, tableOf('orders'))],
          { login }
        );

        expect(reasonsOf(counted)).toEqual([
          [0, 'row_security'],
          [1, 'row_security']
        ]);
      });

      test('counts every row for the table’s owner, whom row security does not touch', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await filteredOrders(sql);
        const login = await roleWith(database, 'owner', 'ALTER TABLE orders OWNER TO $role');

        const counted = await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')], {
          login
        });

        expect(rowsOf(counted, 0)).toMatchObject({ count: 5, tableRows: 10, notCounted: null });
      });

      test('counts none for the owner of a table that forces row security on its owner', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await filteredOrders(sql);
        await sql.query('ALTER TABLE orders FORCE ROW LEVEL SECURITY');
        const login = await roleWith(database, 'owner', 'ALTER TABLE orders OWNER TO $role');

        const counted = await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')], {
          login
        });

        expect(reasonsOf(counted)).toEqual([[0, 'row_security']]);
      });

      test('counts every row for a role that bypasses row security', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await filteredOrders(sql);
        const login = await roleWith(
          database,
          'bypass',
          'ALTER ROLE $role BYPASSRLS',
          'GRANT SELECT ON orders TO $role'
        );

        const counted = await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')], {
          login
        });

        expect(rowsOf(counted, 0)).toMatchObject({ count: 5, tableRows: 10, notCounted: null });
      });

      test('counts every row for a superuser, whom row security does not touch', async () => {
        const { connection, sql } = await freshDatabase();
        await filteredOrders(sql);

        const counted = await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 5, tableRows: 10, notCounted: null });
      });
    });

    describe('countRows, time, locks and other sessions', () => {
      test('counts the smallest table first, so the time limit leaves the largest', async () => {
        const { connection, sql } = await freshDatabase();
        await sizedTables(sql, [
          ['small', 10],
          ['medium', 200],
          ['large', 3000]
        ]);

        // The medium table is locked, so its count waits until the time is spent, as the questions
        // come in the other order, largest first
        const counted = await whileLocked(
          connection,
          'LOCK TABLE medium IN ACCESS EXCLUSIVE MODE',
          () =>
            countAs(
              connection,
              [
                nulls(0, tableOf('large'), 'at'),
                nulls(1, tableOf('medium'), 'at'),
                nulls(2, tableOf('small'), 'at')
              ],
              { limitSeconds: LIMIT_UNDER_LOCK_WAIT }
            )
        );

        expect(reasonsOf(counted)).toEqual([
          [0, 'time_limit'],
          [1, 'time_limit'],
          [2, null]
        ]);
        expect(rowsOf(counted, 2)).toMatchObject({ count: 10, tableRows: 10 });
      });

      test('says locked for a table another session holds a lock on, after the lock’s own limit', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);
        await sql.query('CREATE TABLE invoices (id integer, due_at timestamptz)');
        await sql.query('ANALYZE orders');

        const counted = await whileLocked(
          connection,
          'LOCK TABLE invoices IN ACCESS EXCLUSIVE MODE',
          () =>
            countAs(connection, [
              nulls(0, tableOf('invoices'), 'due_at'),
              nulls(1, tableOf('orders'), 'shipped_at')
            ])
        );

        expect(reasonsOf(counted)).toEqual([
          [0, 'locked'],
          [1, null]
        ]);
        expect(counted.said.size).toBe(0);
      });

      test('says time_limit for a count that has no time at all left', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);

        const counted = await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')], {
          limitSeconds: 0
        });

        expect(reasonsOf(counted)).toEqual([[0, 'time_limit']]);
      });

      test('gives way to a schema change that arrives during a count, which then goes through', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);

        // The count holds its lock on `orders` while it lingers, and the schema change queues behind
        // it from a connection of its own: it goes through only if the count gives way
        const counted = await withSession(connection, (ddl) =>
          changeWhileCounting(
            countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')], {
              open: lingeringScans(30)
            }),
            () => asleepIn(sql),
            () => ddl.query('ALTER TABLE orders ADD COLUMN extra integer')
          )
        );

        expect(reasonsOf(counted)).toEqual([[0, 'gave_way']]);
        expect(await columnsOf(sql, 'orders')).toContain('extra');
      });
    });

    describe('countRows, the duplicates of a key', () => {
      // The integer key columns `a` and `b`, of `int4_ops` and no collation
      const INTEGERS = ['a', 'b'].map((name) =>
        keyColumn(name, {
          operatorClass: namedKeyPart('operator-class', 'int4_ops'),
          collation: null
        })
      );

      // A table `pairs` of two integer columns, whose rows are the pairs given
      async function pairsWith(sql: Client, rows: string): Promise<void> {
        await sql.query('CREATE TABLE pairs (a integer, b integer)');
        await sql.query(`INSERT INTO pairs (a, b) VALUES ${rows}`);
      }

      // A btree class `public.ci_ops` for text whose equality is its own, blind to case, so not the
      // text type's: its five operators, each a function of the lowered texts, and its comparison
      async function caseBlindClass(sql: Client): Promise<void> {
        const operators = [
          ['lt', '<'],
          ['le', '<='],
          ['eq', '='],
          ['ge', '>='],
          ['gt', '>']
        ];
        for (const [name, operator] of operators) {
          await sql.query(
            `CREATE FUNCTION ci_${name}(text, text) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT lower($1) ${operator} lower($2)'`
          );
          await sql.query(
            `CREATE OPERATOR #${operator}# (LEFTARG = text, RIGHTARG = text, FUNCTION = ci_${name})`
          );
        }
        await sql.query(
          "CREATE FUNCTION ci_cmp(text, text) RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT bttextcmp(lower($1), lower($2))'"
        );
        await sql.query(
          'CREATE OPERATOR CLASS ci_ops FOR TYPE text USING btree AS OPERATOR 1 #<#, OPERATOR 2 #<=#, OPERATOR 3 #=#, OPERATOR 4 #>=#, OPERATOR 5 #>#, FUNCTION 1 ci_cmp(text, text)'
        );
      }

      test('counts the values held by more than one row, with the rows that hold them and the query', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE codes (id integer, code text)');
        await sql.query(
          "INSERT INTO codes VALUES (1, 'a'), (2, 'a'), (3, 'b'), (4, 'c'), (5, 'c'), (6, 'c'), (7, NULL), (8, NULL)"
        );

        const counted = await countAs(connection, [duplicates(0, tableOf('codes'), ['code'])]);
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        expect(rows.map(({ id }) => id).sort()).toEqual([1, 2, 4, 5, 6]);
        expect(rowsOf(counted, 0)).toEqual({
          counted: 'duplicate',
          count: 5,
          changed: null,
          sequenceValue: null,
          tableRows: 8,
          values: 2,
          nameInTarget: null,
          query:
            'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY code::text COLLATE pg_catalog."default") AS bfloo_shared FROM ONLY public.codes WHERE code IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY code::text COLLATE pg_catalog."default" LIMIT 100;\nCOMMIT;',
          notCounted: null
        });
      });

      test('counts none, with no query, when no value is held by two rows, an empty table too', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE codes (code text)');
        await sql.query("INSERT INTO codes VALUES ('a'), ('b'), (NULL), (NULL)");
        await sql.query('CREATE TABLE empty (code text)');

        const counted = await countAs(connection, [
          duplicates(0, tableOf('codes'), ['code']),
          duplicates(1, tableOf('empty'), ['code'])
        ]);

        expect([rowsOf(counted, 0), rowsOf(counted, 1)]).toMatchObject([
          { count: 0, values: 0, tableRows: 4, query: null, notCounted: null },
          { count: 0, values: 0, tableRows: 0, query: null, notCounted: null }
        ]);
      });

      test('leaves out a row with a NULL in any key column, as a unique key does', async () => {
        const { connection, sql } = await freshDatabase();
        await pairsWith(sql, '(1, NULL), (1, NULL), (1, 2), (1, 2), (NULL, NULL), (NULL, NULL)');

        const counted = await countAs(connection, [duplicates(0, tableOf('pairs'), INTEGERS)]);

        expect(rowsOf(counted, 0)).toMatchObject({ values: 1, count: 2, tableRows: 6 });

        // The key itself takes the rows once the one value counted is gone
        await sql.query('DELETE FROM pairs WHERE a = 1 AND b = 2');
        await sql.query('CREATE UNIQUE INDEX ON pairs (a, b)');
      });

      test('counts a NULL as one value under NULLS NOT DISTINCT, as the key refuses two', async () => {
        const { connection, sql } = await freshDatabase();
        await pairsWith(sql, '(1, NULL), (1, NULL), (1, 2), (1, 2), (NULL, NULL)');

        const counted = await countAs(connection, [
          duplicates(0, tableOf('pairs'), INTEGERS, { nullsNotDistinct: true })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ values: 2, count: 4, tableRows: 5 });
        expect(rowsOf(counted, 0).query).not.toContain('WHERE a IS DISTINCT');

        // The query lists exactly the rows the count holds: the two (1, NULL) and the two (1, 2)
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        expect(rows).toHaveLength(4);
        await expect(
          sql.query('CREATE UNIQUE INDEX ON pairs (a, b) NULLS NOT DISTINCT')
        ).rejects.toThrow('could not create unique index');
      });

      test('finds the values a nondeterministic collation takes as one, as the key does', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          "CREATE COLLATION ci (provider = icu, locale = 'und-u-ks-level2', deterministic = false)"
        );
        await sql.query('CREATE TABLE people (name text)');
        await sql.query(
          "INSERT INTO people VALUES ('Olena'), ('olena'), ('OLENA'), ('Ivan'), ('ivan'), ('Petro')"
        );
        const name = keyColumn('name', {
          collation: namedKeyPart('collation', 'ci', { schema: 'public' })
        });

        const counted = await countAs(connection, [duplicates(0, tableOf('people'), [name])]);

        expect(rowsOf(counted, 0)).toMatchObject({ values: 2, count: 5, tableRows: 6 });
        expect(rowsOf(counted, 0).query).toContain('PARTITION BY name::text COLLATE public.ci');

        // The query lists the five rows of the two values, under the same collation
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        expect(rows.map(({ name: shared }) => String(shared).toLowerCase())).toEqual([
          'ivan',
          'ivan',
          'olena',
          'olena',
          'olena'
        ]);
        await expect(sql.query('CREATE UNIQUE INDEX ON people (name COLLATE ci)')).rejects.toThrow(
          'could not create unique index'
        );
      });

      test('counts a key of text_pattern_ops, whose equality is the text type’s own', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE codes (code varchar(10))');
        await sql.query("INSERT INTO codes VALUES ('a'), ('a'), ('b')");
        const code = keyColumn('code', {
          operatorClass: namedKeyPart('operator-class', 'text_pattern_ops'),
          collation: namedKeyPart('collation', 'default')
        });

        const counted = await countAs(connection, [duplicates(0, tableOf('codes'), [code])]);

        expect(rowsOf(counted, 0)).toMatchObject({ values: 1, count: 2, notCounted: null });
      });

      test('counts a char(n) key by its whole value, never by its first character', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE countries (code char(2))');
        await sql.query("INSERT INTO countries VALUES ('US'), ('UK'), ('UA'), ('UA')");
        const code = keyColumn('code', {
          operatorClass: namedKeyPart('operator-class', 'bpchar_ops'),
          collation: namedKeyPart('collation', 'default')
        });

        const counted = await countAs(connection, [duplicates(0, tableOf('countries'), [code])]);
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        // Only 'UA' is held twice: cast to a bare `character`, which is `char(1)`, all four are 'U'
        expect(rowsOf(counted, 0)).toMatchObject({ values: 1, count: 2, tableRows: 4 });
        expect(rows).toHaveLength(2);
      });

      test('casts a key of an extension’s type to it by its schema, whatever the session’s path', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE EXTENSION citext');
        await sql.query('CREATE TABLE people (name citext)');
        await sql.query("INSERT INTO people VALUES ('Olena'), ('olena'), ('Ivan')");
        const name = keyColumn('name', {
          operatorClass: namedKeyPart('operator-class', 'citext_ops', { extension: 'citext' })
        });

        const counted = await countAs(connection, [duplicates(0, tableOf('people'), [name])]);

        // `public` is on the session's path, where the type would print as `citext` unless the read
        // pinned the path (`SET LOCAL search_path = pg_catalog, pg_temp`)
        expect(rowsOf(counted, 0)).toMatchObject({ values: 1, count: 2, tableRows: 3 });
        expect(rowsOf(counted, 0).query).toContain('PARTITION BY name::public.citext');
      });

      test('counts a bit(n) key by its whole value, never by its first bit', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE flags (bits bit(3))');
        await sql.query("INSERT INTO flags VALUES (B'101'), (B'100'), (B'111'), (B'111')");
        const bits = keyColumn('bits', {
          operatorClass: namedKeyPart('operator-class', 'bit_ops'),
          collation: null
        });

        const counted = await countAs(connection, [duplicates(0, tableOf('flags'), [bits])]);

        expect(rowsOf(counted, 0)).toMatchObject({ values: 1, count: 2, tableRows: 4 });
      });

      test('says operator_class for a class whose equality is not its type’s own', async () => {
        const { connection, sql } = await freshDatabase();
        await caseBlindClass(sql);
        await sql.query('CREATE TABLE codes (code text)');
        const code = keyColumn('code', {
          operatorClass: namedKeyPart('operator-class', 'ci_ops', { schema: 'public' })
        });

        const counted = await countAs(connection, [duplicates(0, tableOf('codes'), [code])]);

        expect(reasonsOf(counted)).toEqual([[0, 'operator_class']]);
        expect(counted.said.get(0)).toBe(
          'code uses public.ci_ops, whose equality the count cannot follow'
        );
      });

      test('says not_same for a class or a collation the target lacks', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE codes (code text)');
        const classless = keyColumn('code', {
          operatorClass: namedKeyPart('operator-class', 'gone_ops', { schema: 'public' })
        });
        const collationless = keyColumn('code', {
          collation: namedKeyPart('collation', 'gone', { extension: 'icu_ext' })
        });

        const counted = await countAs(connection, [
          duplicates(0, tableOf('codes'), [classless]),
          duplicates(1, tableOf('codes'), [collationless])
        ]);

        expect(reasonsOf(counted)).toEqual([
          [0, 'not_same'],
          [1, 'not_same']
        ]);
        expect([...counted.said.values()]).toEqual([
          'production has no public.gone_ops',
          'production has no gone of the extension icu_ext'
        ]);
      });

      test('says no_read_right for a role that may read one column of the key only', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await pairsWith(sql, '(1, 2), (1, 2)');
        const login = await roleWith(database, 'onekey', 'GRANT SELECT (a) ON pairs TO $role');

        const counted = await countAs(connection, [duplicates(0, tableOf('pairs'), INTEGERS)], {
          login
        });

        expect(reasonsOf(counted)).toEqual([[0, 'no_read_right']]);
      });

      test('says row_security for a role row security shows only some rows', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await pairsWith(sql, '(1, 2), (1, 2)');
        await sql.query('ALTER TABLE pairs ENABLE ROW LEVEL SECURITY');
        await sql.query('CREATE POLICY first_rows ON pairs FOR SELECT USING (a = 1)');
        const login = await roleWith(database, 'keyed', 'GRANT SELECT ON pairs TO $role');

        const counted = await countAs(connection, [duplicates(0, tableOf('pairs'), INTEGERS)], {
          login
        });

        expect(reasonsOf(counted)).toEqual([[0, 'row_security']]);
      });

      test('says locked for a key whose table another session holds a lock on', async () => {
        const { connection, sql } = await freshDatabase();
        await pairsWith(sql, '(1, 2), (1, 2)');

        const counted = await whileLocked(
          connection,
          'LOCK TABLE pairs IN ACCESS EXCLUSIVE MODE',
          () => countAs(connection, [duplicates(0, tableOf('pairs'), INTEGERS)])
        );

        expect(reasonsOf(counted)).toEqual([[0, 'locked']]);
      });

      test('gives way to a schema change that arrives during a count of duplicates', async () => {
        const { connection, sql } = await freshDatabase();
        await pairsWith(sql, '(1, 2), (1, 2)');

        const counted = await withSession(connection, (ddl) =>
          changeWhileCounting(
            countAs(connection, [duplicates(0, tableOf('pairs'), INTEGERS)], {
              open: lingeringScans(30)
            }),
            () => asleepIn(sql),
            () => ddl.query('ALTER TABLE pairs ADD COLUMN extra integer')
          )
        );

        expect(reasonsOf(counted)).toEqual([[0, 'gave_way']]);
        expect(await columnsOf(sql, 'pairs')).toContain('extra');
      });
    });

    describe('countRows, the duplicates of a key over an expression or with a condition', () => {
      // What `lower(text)` is, as the replay's print refers to it
      const LOWER: PrintedReference = {
        catalog: 'function',
        schema: 'pg_catalog',
        name: 'lower',
        signature: 'pg_catalog.lower(text)',
        candidates: [
          'pg_catalog.lower(anymultirange)',
          'pg_catalog.lower(anyrange)',
          'pg_catalog.lower(text)'
        ]
      };

      // What the function `public.normalize_email(text)` is, as the replay's print refers to it
      const NORMALIZE_EMAIL: PrintedReference = {
        catalog: 'function',
        schema: 'public',
        name: 'normalize_email',
        signature: 'public.normalize_email(text)',
        candidates: ['public.normalize_email(text)']
      };

      // A table `people` with an email and a number, whose rows are the pairs given
      async function peopleWith(sql: Client, rows: string): Promise<void> {
        await sql.query('CREATE TABLE people (email text, n integer)');
        await sql.query(`INSERT INTO people (email, n) VALUES ${rows}`);
      }

      // The key `lower(email)` as a question
      function lowered(parts: Partial<Parameters<typeof duplicates>[3]> = {}) {
        return duplicates(0, tableOf('people'), [keyExpression('lower(email)')], {
          references: [LOWER],
          reads: ['email'],
          ...parts
        });
      }

      test('counts the values an expression gives to more than one row, as the unique index would refuse them', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(
          sql,
          "('A@x', 1), ('a@x', 2), ('b@x', 3), ('c@x', 4), (NULL, 5), (NULL, 6)"
        );

        const counted = await countAs(connection, [lowered()]);
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        expect(rowsOf(counted, 0)).toMatchObject({
          counted: 'duplicate',
          count: 2,
          values: 1,
          tableRows: 6,
          notCounted: null
        });
        expect(rows.map(({ n }) => n)).toEqual([1, 2]);

        await expect(sql.query('CREATE UNIQUE INDEX ON people (lower(email))')).rejects.toThrow(
          'could not create unique index'
        );
      });

      test('counts none for an expression no two rows share, and the key itself is made', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('a@x', 1), ('b@x', 2)");

        const counted = await countAs(connection, [lowered()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, values: 0, query: null });

        await sql.query('CREATE UNIQUE INDEX ON people (lower(email))');
      });

      test('counts only the rows a condition keeps, as a partial unique index would', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('a@x', 1), ('a@x', 2), ('b@x', 0), ('b@x', 0), ('c@x', 3)");
        const question = duplicates(0, tableOf('people'), ['email'], {
          predicate: 'n > 0',
          reads: ['n']
        });

        const counted = await countAs(connection, [question]);
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, values: 1, tableRows: 5 });
        expect(rows.map(({ n }) => n)).toEqual([1, 2]);

        await expect(
          sql.query('CREATE UNIQUE INDEX ON people (email) WHERE n > 0')
        ).rejects.toThrow('could not create unique index');

        await sql.query('DELETE FROM people WHERE n = 2');
        await sql.query('CREATE UNIQUE INDEX ON people (email) WHERE n > 0');
      });

      test('never evaluates an expression on a row the condition leaves out', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('a', 5), ('b', 5), ('c', 0)");
        const question = duplicates(0, tableOf('people'), [keyExpression('(100 / n)')], {
          predicate: 'n <> 0',
          reads: ['n']
        });

        const counted = await countAs(connection, [question]);
        // The query to copy must not divide on the row of n = 0 either
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        // Both rows of n = 5 give 20; the row of n = 0 would divide by zero
        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, values: 1, notCounted: null });
        expect(rows.map(({ n }) => n)).toEqual([5, 5]);
        await expect(
          sql.query('CREATE UNIQUE INDEX ON people ((100 / n)) WHERE n <> 0')
        ).rejects.toThrow('could not create unique index');
      });

      test('says failed, by the SQLSTATE alone and with no value, for an expression that fails on a row', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('secret@x', 5), ('b', 0)");
        // The server's own message for this cast quotes the value: `"secret@x"`
        const question = duplicates(0, tableOf('people'), [keyExpression('(email::integer)')], {
          reads: ['email']
        });

        const counted = await countAs(connection, [question]);

        expect(reasonsOf(counted)).toEqual([[0, 'failed']]);
        expect(counted.said.get(0)).toBe(
          "the key's expression fails on a row (22P02, invalid text representation): the migration fails on it too"
        );
        expect(rowsOf(counted, 0).query).toBeNull();
        expect(counted.said.get(0)).not.toContain('secret');
        expect(JSON.stringify(rowsOf(counted, 0))).not.toContain('secret');
      });

      test('counts a NULL of an expression as one value under NULLS NOT DISTINCT, and the query lists it', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "(NULL, 1), (NULL, 2), ('a@x', 3), ('A@x', 4), ('b@x', 5)");

        const counted = await countAs(connection, [lowered({ nullsNotDistinct: true })]);
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        // The two NULLs are one value, and `a@x` with `A@x` is another
        expect(rowsOf(counted, 0)).toMatchObject({ count: 4, values: 2, tableRows: 5 });
        expect(rows.map(({ n }) => n).sort()).toEqual([1, 2, 3, 4]);
        await expect(
          sql.query('CREATE UNIQUE INDEX ON people (lower(email)) NULLS NOT DISTINCT')
        ).rejects.toThrow('could not create unique index');
      });

      test('says no_read_right for a role that may read the key’s column but not the condition’s', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await peopleWith(sql, "('a', 1), ('a', 2)");
        const login = await roleWith(
          database,
          'cond',
          'GRANT USAGE ON SCHEMA public TO $role',
          'GRANT SELECT (email) ON people TO $role'
        );
        const question = duplicates(0, tableOf('people'), ['email'], {
          predicate: 'n > 0',
          reads: ['n']
        });

        const counted = await countAs(connection, [question], { login });

        expect(reasonsOf(counted)).toEqual([[0, 'no_read_right']]);
      });

      test('says not_same, naming the function, for one the target lacks', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('a', 1), ('a', 2)");
        const normalize = NORMALIZE_EMAIL;
        const question = duplicates(
          0,
          tableOf('people'),
          [keyExpression('normalize_email(email)')],
          {
            references: [normalize],
            reads: ['email']
          }
        );

        const counted = await countAs(connection, [question]);

        expect(reasonsOf(counted)).toEqual([[0, 'not_same']]);
        expect(counted.said.get(0)).toBe('production has no public.normalize_email(text)');
      });

      test('says not_same for a function the target has with other overloads than the replay', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('a', 1), ('a', 2)");
        await sql.query(
          "CREATE FUNCTION normalize_email(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT lower($1)'"
        );
        await sql.query(
          "CREATE FUNCTION normalize_email(text, text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT lower($1)'"
        );
        const normalize = NORMALIZE_EMAIL;
        const question = duplicates(
          0,
          tableOf('people'),
          [keyExpression('normalize_email(email)')],
          {
            references: [normalize],
            reads: ['email']
          }
        );

        const counted = await countAs(connection, [question]);

        expect(reasonsOf(counted)).toEqual([[0, 'not_same']]);
        expect(counted.said.get(0)).toBe('production has another public.normalize_email');
      });

      test('says not_same, naming the signature, for a function the target has only with other arguments', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('a', 1), ('a', 2)");
        // The target holds `normalize_email(text, text)` alone: no `(text)` there, but a candidate
        await sql.query(
          "CREATE FUNCTION normalize_email(text, text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT lower($1)'"
        );
        const question = duplicates(
          0,
          tableOf('people'),
          [keyExpression('normalize_email(email)')],
          { references: [NORMALIZE_EMAIL], reads: ['email'] }
        );

        const counted = await countAs(connection, [question]);

        expect(reasonsOf(counted)).toEqual([[0, 'not_same']]);
        expect(counted.said.get(0)).toBe('production has no public.normalize_email(text)');
      });

      test('says not_same, naming it, for a type or a collation the target lacks', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('a', 1), ('a', 2)");
        const type: PrintedReference = {
          catalog: 'type',
          schema: 'public',
          name: 'email_t',
          signature: 'public.email_t',
          candidates: null
        };
        const collation: PrintedReference = {
          catalog: 'collation',
          schema: 'public',
          name: 'ci',
          signature: 'public.ci',
          candidates: null
        };
        const typed = duplicates(0, tableOf('people'), [keyExpression('(email::public.email_t)')], {
          references: [type],
          reads: ['email']
        });
        const collated = duplicates(
          1,
          tableOf('people'),
          [keyExpression('(email COLLATE public.ci)')],
          { references: [collation], reads: ['email'] }
        );

        const counted = await countAs(connection, [typed, collated]);

        expect(reasonsOf(counted)).toEqual([
          [0, 'not_same'],
          [1, 'not_same']
        ]);
        expect(counted.said.get(0)).toBe('production has no public.email_t');
        expect(counted.said.get(1)).toBe('production has no public.ci');
      });

      test('counts with a function of the target’s own that the replay has the same, and runs the query to copy under a pinned path', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('A@x', 1), ('a@x', 2)");
        await sql.query(
          "CREATE FUNCTION normalize_email(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT lower($1)'"
        );
        const normalize = NORMALIZE_EMAIL;
        const question = duplicates(
          0,
          tableOf('people'),
          [keyExpression('public.normalize_email(email)')],
          {
            references: [normalize],
            reads: ['email']
          }
        );

        const counted = await countAs(connection, [question]);
        const rows = await listed(sql, rowsOf(counted, 0).query ?? '');

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, values: 1, notCounted: null });
        expect(rows.map(({ n }) => n)).toEqual([1, 2]);
        expect(rowsOf(counted, 0).query).toStartWith(
          'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;'
        );
      });

      test('says not_same, naming the function, for a print that calls a volatile function of PostgreSQL’s own, and counts nothing', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('a', 1), ('a', 2)");
        const clock: PrintedReference = {
          catalog: 'function',
          schema: 'pg_catalog',
          name: 'clock_timestamp',
          signature: 'pg_catalog.clock_timestamp()',
          candidates: ['pg_catalog.clock_timestamp()']
        };
        const question = duplicates(
          0,
          tableOf('people'),
          [keyExpression('(email || clock_timestamp()::text)')],
          { references: [clock], reads: ['email'] }
        );

        const counted = await countAs(connection, [question]);

        expect(reasonsOf(counted)).toEqual([[0, 'not_same']]);
        expect(counted.said.get(0)).toBe(
          'pg_catalog.clock_timestamp() is volatile, which a count would run on every row'
        );
      });

      test('counts with a function of the target’s own that the replay has the same even when it is volatile', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('A@x', 1), ('a@x', 2)");
        await sql.query(
          "CREATE FUNCTION normalize_email(text) RETURNS text LANGUAGE sql AS 'SELECT lower($1)'"
        );
        const question = duplicates(
          0,
          tableOf('people'),
          [keyExpression('public.normalize_email(email)')],
          { references: [NORMALIZE_EMAIL], reads: ['email'] }
        );

        const counted = await countAs(connection, [question]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, values: 1, notCounted: null });
      });
    });

    describe('countRows, when it cannot count', () => {
      test('says no_watch for every question when a second connection can’t be opened, and counts nothing', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await ordersWith(sql, 5, 2);
        const login = await roleWith(
          database,
          'single',
          'GRANT SELECT ON orders TO $role',
          'ALTER ROLE $role CONNECTION LIMIT 1'
        );

        const counted = await countAs(
          connection,
          [nulls(0, tableOf('orders'), 'shipped_at'), everyRow(1, tableOf('orders'))],
          { login }
        );

        expect(reasonsOf(counted)).toEqual([
          [0, 'no_watch'],
          [1, 'no_watch']
        ]);
        expect(counted.said.size).toBe(0);
        expect(await sessionsOpen(sql)).toBe(0);
      });

      test('says failed, in words, for every question when the target can’t be reached', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);
        const port = await closedPort();

        const counted = await countAs({ ...connection, port }, [
          nulls(0, tableOf('orders'), 'shipped_at'),
          everyRow(1, tableOf('orders'))
        ]);

        expect(reasonsOf(counted)).toEqual([
          [0, 'failed'],
          [1, 'failed']
        ]);
        expect(counted.said).toEqual(
          new Map([
            [0, `127.0.0.1:${port} refused the connection`],
            [1, `127.0.0.1:${port} refused the connection`]
          ])
        );
      });

      test('leaves no session of its own on the database, whatever it counted', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);

        await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')]);
        await countAs(connection, [nulls(0, tableOf('gone'), 'shipped_at')]);

        expect(await sessionsOpen(sql)).toBe(0);
      });

      test('holds no lock on the database once it is done', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersWith(sql, 5, 2);

        await countAs(connection, [nulls(0, tableOf('orders'), 'shipped_at')]);

        const { rows } = await sql.query(
          `SELECT count(*)::int AS n FROM pg_locks
           WHERE pid <> pg_backend_pid()
             AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`
        );

        expect(rows).toEqual([{ n: 0 }]);
      });
    });

    describe('countRows, the rows a check would refuse (as of 2026-12-12)', () => {
      // The SQLSTATE PostgreSQL ends the statements with, run in a transaction that is rolled back
      // whatever they do, or null for statements that go through: the verdict each count is held
      // against
      async function verdictOf(sql: Client, statements: string[]): Promise<string | null> {
        await sql.query('BEGIN');
        try {
          for (const statement of statements) await sql.query(statement);
          return null;
        } catch (error) {
          const code = typeof error === 'object' && error !== null && 'code' in error && error.code;
          return typeof code === 'string' ? code : 'unknown';
        } finally {
          await sql.query('ROLLBACK');
        }
      }

      // The statement that adds the check `price > 0` to `products`, as the migration would
      const ADD_POSITIVE = 'ALTER TABLE products ADD CONSTRAINT price_positive CHECK (price > 0)';

      // What the function `public.positive(integer)` is, as the replay's print refers to it
      const POSITIVE: PrintedReference = {
        catalog: 'function',
        schema: 'public',
        name: 'positive',
        signature: 'public.positive(integer)',
        candidates: ['public.positive(integer)']
      };

      // The check `price > 0` of `products` as a question, over the column `price`
      function positive(parts: Partial<Parameters<typeof checking>[3]> = {}) {
        return checking(0, tableOf('products'), 'price > 0', { reads: ['price'], ...parts });
      }

      // A table `products` with a price and a stock, whose rows are the pairs given
      async function productsWith(sql: Client, rows: string): Promise<void> {
        await sql.query('CREATE TABLE products (price int, stock int)');
        await sql.query(`INSERT INTO products VALUES ${rows}`);
      }

      // A table `events` partitioned by range of `id` in two partitions, `events_a` partitioned
      // again in two, with a row in each
      async function partitionedEvents(sql: Client): Promise<void> {
        await sql.query('CREATE TABLE events (id int, kind int) PARTITION BY RANGE (id)');
        await sql.query(
          'CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100) PARTITION BY RANGE (id)'
        );
        await sql.query('CREATE TABLE events_a1 PARTITION OF events_a FOR VALUES FROM (0) TO (50)');
        await sql.query(
          'CREATE TABLE events_a2 PARTITION OF events_a FOR VALUES FROM (50) TO (100)'
        );
        await sql.query('CREATE TABLE events_b PARTITION OF events FOR VALUES FROM (100) TO (200)');
        await sql.query(
          'INSERT INTO events VALUES (1, 1), (60, 0), (101, 1), (102, 0), (103, 0), (104, NULL)'
        );
      }

      test('counts the rows whose expression is false, NULL passing, and lists them by the query', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1), (0, 2), (-3, 3), (NULL, 4), (7, 5), (-1, NULL)');

        const counted = await countAs(connection, [positive()]);
        const listedRows = await listed(sql, rowsOf(counted, 0).query ?? '');

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'failing_check',
          count: 3,
          changed: null,
          sequenceValue: null,
          tableRows: 6,
          values: null,
          nameInTarget: null,
          query:
            'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM public.products AS products WHERE (price > 0) IS FALSE LIMIT 100;\nCOMMIT;',
          notCounted: null
        });
        expect(listedRows.map(({ stock }) => stock)).toEqual([2, 3, null]);
        expect(await verdictOf(sql, [ADD_POSITIVE])).toBe('23514');
      });

      test('counts none, with no query, when every row passes, and the check is added', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1), (NULL, 2), (7, 3)');

        const counted = await countAs(connection, [positive()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 3, query: null });
        expect(await verdictOf(sql, [ADD_POSITIVE])).toBeNull();
      });

      test('counts none for an empty table', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(1, 1)');
        await sql.query('DELETE FROM products');

        const counted = await countAs(connection, [positive()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 0, query: null });
        expect(await verdictOf(sql, [ADD_POSITIVE])).toBeNull();
      });

      test('counts a check that refers to no column, as PostgreSQL does', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(1, 1), (2, 2)');

        const counted = await countAs(connection, [
          checking(0, tableOf('products'), 'false', { reads: [] })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 2 });
        expect(
          await verdictOf(sql, ['ALTER TABLE products ADD CONSTRAINT never CHECK (false)'])
        ).toBe('23514');
      });

      test('counts the rows of an inheritance child through its parent, as the new check is held on them', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1)');
        await sql.query('CREATE TABLE sale_products () INHERITS (products)');
        await sql.query('INSERT INTO sale_products VALUES (-2, 1), (-4, 2)');

        const counted = await countAs(connection, [positive()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 3, notCounted: null });
        expect(await verdictOf(sql, [ADD_POSITIVE])).toBe('23514');
      });

      test('counts a NO INHERIT check over the table’s own rows alone, which no child’s row breaks', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1)');
        await sql.query('CREATE TABLE sale_products () INHERITS (products)');
        await sql.query('INSERT INTO sale_products VALUES (-2, 1)');

        const counted = await countAs(connection, [positive({ noInherit: true })]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 1, query: null });
        expect(await verdictOf(sql, [`${ADD_POSITIVE} NO INHERIT`])).toBeNull();
      });

      test('counts a partitioned table through its partitions, sub-partitioned ones too', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);

        const counted = await countAs(connection, [
          checking(0, tableOf('events'), 'kind > 0', { reads: ['kind'] })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, tableRows: 6, notCounted: null });
        expect(
          await verdictOf(sql, ['ALTER TABLE events ADD CONSTRAINT kind_positive CHECK (kind > 0)'])
        ).toBe('23514');
      });

      test('sums the local partitions of a table with a foreign partition, which is never read', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query('INSERT INTO fp1 VALUES (1, NULL), (2, NULL), (3, $$x$$)');
        await sql.query('INSERT INTO fp1 VALUES (4, NULL)');

        const counted = await countAs(connection, [
          checking(0, tableOf('fp'), 'v IS NOT NULL', { reads: ['v'] })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({
          counted: 'failing_check',
          count: 3,
          tableRows: 4,
          query: null,
          notCounted: null
        });
        expect(counted.partitions).toEqual(new Map([[0, 1]]));
        expect(
          await verdictOf(sql, ['ALTER TABLE fp ADD CONSTRAINT has_v CHECK (v IS NOT NULL)'])
        ).toBe('23514');
      });

      test('counts none when only a foreign partition could break the check, which is never verified', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query('CREATE TABLE fp3 PARTITION OF fp FOR VALUES FROM (200) TO (300)');
        await sql.query("INSERT INTO fp1 VALUES (1, 'a'), (2, 'b')");
        await sql.query("INSERT INTO fp3 VALUES (201, 'c')");

        const counted = await countAs(connection, [
          checking(0, tableOf('fp'), 'v IS NOT NULL', { reads: ['v'] })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 3, notCounted: null });
        expect(counted.partitions).toEqual(new Map([[0, 2]]));
        expect(
          await verdictOf(sql, ['ALTER TABLE fp ADD CONSTRAINT has_v CHECK (v IS NOT NULL)'])
        ).toBeNull();
      });

      test('sums the tables of a plain table with a foreign child, its own among them, as PostgreSQL checks them', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        await productsWith(sql, '(5, 1), (-1, 2)');
        await sql.query('CREATE TABLE sale_products () INHERITS (products)');
        await sql.query('INSERT INTO sale_products VALUES (-2, 1), (3, 2)');
        await sql.query('CREATE FOREIGN TABLE far_products () INHERITS (products) SERVER far');

        const counted = await countAs(connection, [positive()]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 2,
          tableRows: 4,
          query: null,
          notCounted: null
        });
        expect(counted.tables).toEqual(new Map([[0, 2]]));
        expect(counted.partitions.size).toBe(0);
        expect(await verdictOf(sql, [ADD_POSITIVE])).toBe('23514');
      });

      test('counts none of the rows of a pending-detach partition, which the statement leaves out, and the add passes', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE events (id int, kind int) PARTITION BY RANGE (id)');
        await sql.query('CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100)');
        await sql.query('CREATE TABLE events_p PARTITION OF events FOR VALUES FROM (100) TO (200)');
        await sql.query('INSERT INTO events VALUES (1, 1), (2, 3), (101, 0), (102, 0)');
        await leavePendingDetach(connection, sql, 'events', 'events_p');

        const counted = await countAs(connection, [
          checking(0, tableOf('events'), 'kind > 0', { reads: ['kind'] })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 2, notCounted: null });
        expect(
          await verdictOf(sql, ['ALTER TABLE events ADD CONSTRAINT kind_positive CHECK (kind > 0)'])
        ).toBeNull();
      });

      test('counts the breaking row of the other partitions beside a pending-detach one, and the add fails', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE events (id int, kind int) PARTITION BY RANGE (id)');
        await sql.query('CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100)');
        await sql.query('CREATE TABLE events_p PARTITION OF events FOR VALUES FROM (100) TO (200)');
        await sql.query('INSERT INTO events VALUES (1, 1), (2, 0), (101, 0), (102, 0)');
        await leavePendingDetach(connection, sql, 'events', 'events_p');

        const counted = await countAs(connection, [
          checking(0, tableOf('events'), 'kind > 0', { reads: ['kind'] })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2, notCounted: null });
        expect(
          await verdictOf(sql, ['ALTER TABLE events ADD CONSTRAINT kind_positive CHECK (kind > 0)'])
        ).toBe('23514');
      });

      test('counts a partition as a question of its own, under its own name, a whole-row print too', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedEvents(sql);
        await sql.query('INSERT INTO events VALUES (2, NULL)');

        const counted = await countAs(connection, [
          checking(0, tableOf('events_a1'), 'events_a1.* IS NOT NULL', {
            alias: 'events_a1',
            reads: ['id', 'kind']
          }),
          checking(1, tableOf('events_a2'), 'events_a2.* IS NOT NULL', {
            alias: 'events_a2',
            reads: ['id', 'kind']
          })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2, notCounted: null });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 0, tableRows: 1, notCounted: null });
        expect(
          await verdictOf(sql, [
            'ALTER TABLE events_a1 ADD CONSTRAINT whole CHECK (events_a1 IS NOT NULL)'
          ])
        ).toBe('23514');
        expect(
          await verdictOf(sql, [
            'ALTER TABLE events_a2 ADD CONSTRAINT whole CHECK (events_a2 IS NOT NULL)'
          ])
        ).toBeNull();
      });

      test('leaves out a partition whose detach is pending, as PostgreSQL leaves it out', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE events (id int, kind int) PARTITION BY RANGE (id)');
        await sql.query('CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100)');
        await sql.query('CREATE TABLE events_p PARTITION OF events FOR VALUES FROM (100) TO (200)');
        await sql.query('INSERT INTO events VALUES (1, 1), (2, 0), (101, 0), (102, 0)');
        await unreachableServer(sql);
        await sql.query(
          'CREATE FOREIGN TABLE events_f PARTITION OF events FOR VALUES FROM (200) TO (300) SERVER far'
        );
        await leavePendingDetach(connection, sql, 'events', 'events_p');

        const counted = await countAs(connection, [
          checking(0, tableOf('events'), 'kind > 0', { reads: ['kind'] })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2, notCounted: null });
        expect(
          await verdictOf(sql, ['ALTER TABLE events ADD CONSTRAINT kind_positive CHECK (kind > 0)'])
        ).toBe('23514');
      });

      test('counts the rows that break a check made valid after it was added NOT VALID', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1), (-1, 2)');
        await sql.query(`${ADD_POSITIVE} NOT VALID`);

        const counted = await countAs(connection, [positive()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(
          await verdictOf(sql, ['ALTER TABLE products VALIDATE CONSTRAINT price_positive'])
        ).toBe('23514');
      });

      test('counts the check of a table renamed by its earlier name, a whole-row reference under the head’s', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE old_w (a int, b int)');
        await sql.query('INSERT INTO old_w VALUES (1, 2), (1, NULL), (NULL, NULL)');

        const counted = await countAs(connection, [
          checking(0, tableOf('old_w'), 'w.* IS NOT NULL', {
            alias: 'w',
            reads: ['a', 'b'],
            nameInTarget: 'public.old_w'
          })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 2,
          tableRows: 3,
          nameInTarget: 'public.old_w',
          notCounted: null
        });
        expect(
          await verdictOf(sql, [
            'ALTER TABLE old_w RENAME TO w',
            'ALTER TABLE w ADD CONSTRAINT whole CHECK (w IS NOT NULL)'
          ])
        ).toBe('23514');
      });

      test('counts a whole-row check of a leaf under its parent’s name, as PostgreSQL checks the parent’s tables', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        const whole = 'ALTER TABLE w ADD CONSTRAINT whole CHECK (w IS NOT NULL)';
        await sql.query('CREATE TABLE w (a int, b text)');
        await sql.query("INSERT INTO w VALUES (1, 'x'), (2, NULL), (3, NULL)");
        // PostgreSQL's verdict, asked before the table has a child: it reads the table's name again
        // in each child, where it is no column (42703), so a whole-row check cannot be added to a
        // table that has any
        const verdict = await verdictOf(sql, [whole]);
        await sql.query('CREATE TABLE w_local () INHERITS (w)');
        await sql.query('CREATE FOREIGN TABLE w_far () INHERITS (w) SERVER far');
        await sql.query("INSERT INTO w_local VALUES (4, 'y')");

        const counted = await countAs(connection, [
          checking(0, tableOf('w'), 'w.* IS NOT NULL', { reads: ['a', 'b'] })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 4, notCounted: null });
        expect(counted.tables).toEqual(new Map([[0, 2]]));
        expect(verdict).toBe('23514');
        expect(await verdictOf(sql, [whole])).toBe('42703');
      });

      test('counts a check that calls a function of public, which the target has as the head does', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1), (-1, 2), (-2, 3)');
        await sql.query(
          'CREATE FUNCTION positive(int) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT $1 > 0 $$'
        );

        const counted = await countAs(connection, [
          checking(0, tableOf('products'), 'public.positive(price)', {
            reads: ['price'],
            references: [POSITIVE]
          })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 3, notCounted: null });
        expect(
          await verdictOf(sql, [
            'ALTER TABLE products ADD CONSTRAINT p CHECK (public.positive(price))'
          ])
        ).toBe('23514');
      });

      test('says not_same for a check that calls a function the target lacks, and counts no row', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1), (-1, 2)');

        const counted = await countAs(connection, [
          checking(0, tableOf('products'), 'public.positive(price)', {
            reads: ['price'],
            references: [POSITIVE]
          })
        ]);

        expect(reasonsOf(counted)).toEqual([[0, 'not_same']]);
        expect(counted.said.size).toBe(1);
        expect(
          await verdictOf(sql, [
            'ALTER TABLE products ADD CONSTRAINT p CHECK (public.positive(price))'
          ])
        ).toBe('42883');
      });

      test('says failed by the SQLSTATE alone for a check that errors on a row, as PostgreSQL does', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 0), (1, 2)');

        const counted = await countAs(connection, [
          checking(0, tableOf('products'), '10 / stock > 1', { reads: ['stock'] })
        ]);

        expect(reasonsOf(counted)).toEqual([[0, 'failed']]);
        expect(counted.said).toEqual(
          new Map([
            [0, 'the check fails on a row (22012, division by zero): the migration fails on it too']
          ])
        );
        expect(
          await verdictOf(sql, ['ALTER TABLE products ADD CONSTRAINT e CHECK (10 / stock > 1)'])
        ).toBe('22012');
      });

      test('says no_read_right for a column the role may not read, and no other count is lost', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await productsWith(sql, '(5, 1), (-1, 2)');
        const login = await roleWith(
          database,
          'one_column',
          'GRANT SELECT (stock) ON products TO $role'
        );

        const counted = await countAs(
          connection,
          [positive(), checking(1, tableOf('products'), 'stock > 1', { reads: ['stock'] })],
          { login }
        );

        expect(reasonsOf(counted)).toEqual([
          [0, 'no_read_right'],
          [1, null]
        ]);
        expect(rowsOf(counted, 1)).toMatchObject({ count: 1, tableRows: 2 });
      });

      test('says row_security for a role that row security shows only some rows', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await productsWith(sql, '(5, 1), (-1, 2)');
        const login = await roleWith(
          database,
          'filtered_check',
          'GRANT SELECT ON products TO $role'
        );
        await sql.query('ALTER TABLE products ENABLE ROW LEVEL SECURITY');
        await sql.query('CREATE POLICY only_one ON products FOR SELECT USING (stock = 1)');

        const counted = await countAs(connection, [positive()], { login });

        expect(reasonsOf(counted)).toEqual([[0, 'row_security']]);
      });

      test('says time_limit for a count that has no time left', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1)');

        const counted = await countAs(connection, [positive()], { limitSeconds: 0 });

        expect(reasonsOf(counted)).toEqual([[0, 'time_limit']]);
      });

      test('gives way to a schema change that arrives during the count, which then goes through', async () => {
        const { connection, sql } = await freshDatabase();
        await productsWith(sql, '(5, 1)');

        const counted = await withSession(connection, (ddl) =>
          changeWhileCounting(
            countAs(connection, [positive()], { open: lingeringScans(30) }),
            () => asleepIn(sql),
            () => ddl.query('ALTER TABLE products ADD COLUMN extra integer')
          )
        );

        expect(reasonsOf(counted)).toEqual([[0, 'gave_way']]);
        expect(await columnsOf(sql, 'products')).toContain('extra');
      });
    });

    describe('countRows, the rows a foreign key would refuse (as of 2026-12-12)', () => {
      // The SQLSTATE PostgreSQL ends the statements with, run in a transaction that is rolled back
      // whatever they do, or null for statements that go through: the verdict each count is held
      // against
      async function verdictOf(sql: Client, statements: string[]): Promise<string | null> {
        await sql.query('BEGIN');
        try {
          for (const statement of statements) await sql.query(statement);
          return null;
        } catch (error) {
          const code = typeof error === 'object' && error !== null && 'code' in error && error.code;
          return typeof code === 'string' ? code : 'unknown';
        } finally {
          await sql.query('ROLLBACK');
        }
      }

      // What PostgreSQL says to adding the key of `orders.customer_id` to `customers (id)`
      const ADD_KEY =
        'ALTER TABLE orders ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers (id)';

      // The equality of an integer key as the snapshot prints it, whichever its types
      function equal(
        column: string,
        referenced: string | null,
        referencing: string | null
      ): ForeignKeyEquality {
        return equalityOf(column, { referencedType: referenced, referencingType: referencing });
      }

      // The key of `orders.customer_id` to `customers.id`, both integers, as a question, or what
      // else the parts say
      function orphaning(parts: Partial<ForeignKeyQuestion> = {}): ForeignKeyQuestion {
        return pointing(0, tableOf('orders'), ['customer_id'], tableOf('customers'), {
          referenced: {
            added: false,
            table: tableOf('customers'),
            compared: true,
            equalities: [equal('id', 'integer', 'integer')]
          },
          ...parts
        });
      }

      // The tables `customers` of the ids 1 to 3 and `orders` of the customers given, NULL for none
      async function ordersOf(sql: Client, customers: string): Promise<void> {
        await sql.query('CREATE TABLE customers (id integer PRIMARY KEY)');
        await sql.query('INSERT INTO customers VALUES (1), (2), (3)');
        await sql.query('CREATE TABLE orders (id serial, customer_id integer)');
        await sql.query(
          `INSERT INTO orders (customer_id) SELECT c FROM unnest(ARRAY[${customers}]::integer[]) AS c`
        );
      }

      test('counts the rows whose key matches no row, NULL passing, and lists them by the query', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 2, 9, NULL, 3, 8, NULL');

        const counted = await countAs(connection, [orphaning()]);
        const listedRows = await listed(sql, rowsOf(counted, 0).query ?? '');

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'orphan',
          count: 2,
          changed: null,
          sequenceValue: null,
          tableRows: 7,
          values: null,
          nameInTarget: null,
          query:
            'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT f.* FROM ONLY public.orders AS f WHERE f.customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ONLY public.customers AS r WHERE r.id::integer OPERATOR(pg_catalog.=) f.customer_id::integer) LIMIT 100;\nCOMMIT;',
          notCounted: null
        });
        expect(counted.referenced).toEqual(
          new Map([[0, { table: 'public.customers', added: false }]])
        );
        expect(listedRows.map(({ customer_id: id }) => id)).toEqual([9, 8]);
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test('counts none, with no query, when every key matches, and the key is added', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 2, NULL, 3, 3');

        const counted = await countAs(connection, [orphaning()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 5, query: null });
        expect(await verdictOf(sql, [ADD_KEY])).toBeNull();
      });

      test('counts none for an empty table, and every key of a table whose referenced table is empty', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 2');
        await sql.query('DELETE FROM orders');

        const empty = await countAs(connection, [orphaning()]);

        expect(rowsOf(empty, 0)).toMatchObject({ count: 0, tableRows: 0, query: null });
        expect(await verdictOf(sql, [ADD_KEY])).toBeNull();

        await sql.query('INSERT INTO orders (customer_id) VALUES (1), (NULL)');
        await sql.query('DELETE FROM customers');
        const unmatched = await countAs(connection, [orphaning()]);

        expect(rowsOf(unmatched, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test.each([
        ['simple', 2],
        ['full', 4]
      ] as const)(
        'counts a key of two columns MATCH %s as PostgreSQL does: %s rows, mixed NULLs included for FULL',
        async (match, expected) => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE customers (a integer, b integer, PRIMARY KEY (a, b))');
          await sql.query('INSERT INTO customers VALUES (1, 1), (2, 2)');
          await sql.query('CREATE TABLE orders (id serial, a integer, b integer)');
          await sql.query(
            `INSERT INTO orders (a, b) VALUES (1, 1), (NULL, NULL), (1, NULL), (NULL, 2), (1, 2), (9, 9)`
          );
          const question = pointing(0, tableOf('orders'), ['a', 'b'], tableOf('customers'), {
            match,
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('a', 'integer', 'integer'), equal('b', 'integer', 'integer')]
            }
          });
          const statement = `ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (a, b) REFERENCES customers (a, b) MATCH ${match.toUpperCase()}`;

          const counted = await countAs(connection, [question]);

          // SIMPLE refuses the rows (1, 2) and (9, 9); FULL those and (1, NULL) and (NULL, 2)
          expect(rowsOf(counted, 0)).toMatchObject({ count: expected, tableRows: 6 });
          expect(await verdictOf(sql, [statement])).toBe('23503');
        }
      );

      test.each([
        ['simple', 0, null],
        ['full', 2, '23503']
      ] as const)(
        'counts a key of two columns MATCH %s with only mixed NULLs among its rows: %s, as PostgreSQL does',
        async (match, expected, verdict) => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE customers (a integer, b integer, PRIMARY KEY (a, b))');
          await sql.query('INSERT INTO customers VALUES (1, 1)');
          await sql.query('CREATE TABLE orders (id serial, a integer, b integer)');
          await sql.query(
            'INSERT INTO orders (a, b) VALUES (1, 1), (1, NULL), (NULL, 2), (NULL, NULL)'
          );
          const question = pointing(0, tableOf('orders'), ['a', 'b'], tableOf('customers'), {
            match,
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('a', 'integer', 'integer'), equal('b', 'integer', 'integer')]
            }
          });
          const statement = `ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (a, b) REFERENCES customers (a, b) MATCH ${match.toUpperCase()}`;

          const counted = await countAs(connection, [question]);

          // A row of NULLs passes both; SIMPLE passes a mix of NULL and a value, FULL refuses it
          expect(rowsOf(counted, 0)).toMatchObject({ count: expected, tableRows: 4 });
          expect(await verdictOf(sql, [statement])).toBe(verdict);
        }
      );

      test('counts a key of an integer to a bigint, each side cast to the operator’s input', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE customers (id bigint PRIMARY KEY)');
        await sql.query('INSERT INTO customers VALUES (1), (4294967297)');
        await sql.query('CREATE TABLE orders (id serial, customer_id integer)');
        await sql.query('INSERT INTO orders (customer_id) VALUES (1), (2147483647), (NULL)');

        const counted = await countAs(connection, [
          orphaning({
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('id', 'bigint', 'integer')]
            }
          })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 3 });
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test('counts a key of varchar to text, as text', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE customers (id text PRIMARY KEY)');
        await sql.query("INSERT INTO customers VALUES ('a'), ('b')");
        await sql.query('CREATE TABLE orders (id serial, customer_id varchar(10))');
        await sql.query("INSERT INTO orders (customer_id) VALUES ('a'), ('c'), (NULL)");

        const counted = await countAs(connection, [
          orphaning({
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('id', 'text', 'text')]
            }
          })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 3 });
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test('counts a key of an enum, whose equality has no type to cast to', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE tier AS ENUM ('free', 'paid', 'trial')");
        await sql.query('CREATE TABLE customers (id tier PRIMARY KEY)');
        await sql.query("INSERT INTO customers VALUES ('free'), ('paid')");
        await sql.query('CREATE TABLE orders (id serial, customer_id tier)');
        await sql.query("INSERT INTO orders (customer_id) VALUES ('free'), ('trial'), (NULL)");

        const counted = await countAs(connection, [
          orphaning({
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('id', null, null)]
            }
          })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 3 });
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test('counts a key of char(n) with every character, as the snapshot prints its type without the length', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE customers (id char(3) PRIMARY KEY)');
        await sql.query("INSERT INTO customers VALUES ('abc'), ('xyz')");
        await sql.query('CREATE TABLE orders (id serial, customer_id char(3))');
        await sql.query("INSERT INTO orders (customer_id) VALUES ('abc'), ('abd')");

        const counted = await countAs(connection, [
          orphaning({
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('id', 'character', 'character')]
            }
          })
        ]);

        // Cast to `char(1)`, `abd` would match `abc`: it is the cast to `bpchar` that finds it
        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test('compares under the referenced column’s collation, as PostgreSQL does where it takes the key', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          "CREATE COLLATION ci (provider = icu, locale = 'und-u-ks-level2', deterministic = false)"
        );
        await sql.query('CREATE TABLE customers (id text COLLATE ci PRIMARY KEY)');
        await sql.query("INSERT INTO customers VALUES ('Olena')");
        await sql.query('CREATE TABLE orders (id serial, customer_id text)');
        await sql.query("INSERT INTO orders (customer_id) VALUES ('olena'), ('ivan')");

        const counted = await countAs(connection, [
          orphaning({
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('id', 'text', 'text')]
            }
          })
        ]);

        // `olena` finds `Olena` under the referenced column's collation, `ivan` finds nothing
        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(rowsOf(counted, 0).query).toContain('COLLATE public.ci');
        // PostgreSQL 18 refuses a key whose referenced column is nondeterministic and the
        // referencing one is not, before it reads a row
        expect(await verdictOf(sql, [ADD_KEY])).toBe(
          forMajor(connection, { 15: '23503', 16: '23503', 17: '23503', 18: '42P21' })
        );
      });

      test('counts none where only a value another case of the referenced column’s collation finds is among the rows', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          "CREATE COLLATION ci (provider = icu, locale = 'und-u-ks-level2', deterministic = false)"
        );
        await sql.query('CREATE TABLE customers (id text COLLATE ci PRIMARY KEY)');
        await sql.query("INSERT INTO customers VALUES ('Olena')");
        await sql.query('CREATE TABLE orders (id serial, customer_id text)');
        await sql.query("INSERT INTO orders (customer_id) VALUES ('olena')");

        const counted = await countAs(connection, [
          orphaning({
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('id', 'text', 'text')]
            }
          })
        ]);

        // Under the referenced column's collation `olena` is `Olena`; the key passes where 15 to 17
        // take it, and 18 refuses it for the referenced column's collation, before reading a row
        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 1, query: null });
        expect(await verdictOf(sql, [ADD_KEY])).toBe(
          forMajor(connection, { 15: null, 16: null, 17: null, 18: '42P21' })
        );
      });

      test('reads an inheritance parent’s own rows alone, the key never reaching its children', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 2');
        await sql.query('CREATE TABLE orders_old () INHERITS (orders)');
        await sql.query('INSERT INTO orders_old (customer_id) VALUES (9), (8)');

        const counted = await countAs(connection, [orphaning()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 2 });
        expect(await verdictOf(sql, [ADD_KEY])).toBeNull();
      });

      test('finds a key only an inheritance child of the referenced table holds an orphan, as the key reads it ONLY', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 7');
        await sql.query('CREATE TABLE customers_old () INHERITS (customers)');
        await sql.query('INSERT INTO customers_old VALUES (7)');

        const counted = await countAs(connection, [orphaning()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test('reads a partitioned table through its partitions at any depth', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE customers (id integer PRIMARY KEY)');
        await sql.query('INSERT INTO customers VALUES (1)');
        await sql.query(
          'CREATE TABLE orders (id integer, customer_id integer) PARTITION BY RANGE (id)'
        );
        await sql.query(
          'CREATE TABLE orders_a PARTITION OF orders FOR VALUES FROM (0) TO (100) PARTITION BY RANGE (id)'
        );
        await sql.query('CREATE TABLE orders_a1 PARTITION OF orders_a FOR VALUES FROM (0) TO (50)');
        await sql.query(
          'CREATE TABLE orders_a2 PARTITION OF orders_a FOR VALUES FROM (50) TO (100)'
        );
        await sql.query('CREATE TABLE orders_b PARTITION OF orders FOR VALUES FROM (100) TO (200)');
        await sql.query('INSERT INTO orders VALUES (1, 1), (2, 9), (60, NULL), (101, 8), (102, 1)');

        const counted = await countAs(connection, [orphaning()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 5 });
        expect(rowsOf(counted, 0).query).toContain('FROM public.orders AS f');
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test('says foreign_partition for a partitioned table with a foreign partition, which takes no key', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query('CREATE TABLE refs (id integer PRIMARY KEY)');

        const counted = await countAs(connection, [
          pointing(0, tableOf('fp'), ['id'], tableOf('refs'), {
            referenced: {
              added: false,
              compared: true,
              table: tableOf('refs'),
              equalities: [equal('id', 'integer', 'integer')]
            }
          })
        ]);

        expect(reasonsOf(counted)).toEqual([[0, 'foreign_partition']]);
        expect(
          await verdictOf(sql, ['ALTER TABLE fp ADD FOREIGN KEY (id) REFERENCES refs (id)'])
        ).not.toBeNull();
      });

      test('finds a key only a partition of the referenced table whose detach is pending holds an orphan', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE customers (id integer PRIMARY KEY) PARTITION BY RANGE (id)');
        await sql.query(
          'CREATE TABLE customers_1 PARTITION OF customers FOR VALUES FROM (0) TO (100)'
        );
        await sql.query(
          'CREATE TABLE customers_2 PARTITION OF customers FOR VALUES FROM (100) TO (200)'
        );
        await sql.query('INSERT INTO customers VALUES (1), (150)');
        await sql.query('CREATE TABLE orders (id serial, customer_id integer)');
        await sql.query('INSERT INTO orders (customer_id) VALUES (1), (150)');
        await leavePendingDetach(connection, sql, 'customers', 'customers_2');

        const counted = await countAs(connection, [orphaning()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(rowsOf(counted, 0).query).toContain('FROM public.customers AS r');
        expect(await verdictOf(sql, [ADD_KEY])).toBe('23503');
      });

      test('reads a referenced table of a schema the role may read, named by the schema', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE SCHEMA auth');
        await sql.query('CREATE TABLE auth.users (id integer PRIMARY KEY)');
        await sql.query('INSERT INTO auth.users VALUES (1)');
        await sql.query('CREATE TABLE orders (id serial, customer_id integer)');
        await sql.query('INSERT INTO orders (customer_id) VALUES (1), (2)');
        const question = pointing(0, tableOf('orders'), ['customer_id'], tableOf('users', 'auth'), {
          referenced: {
            added: false,
            table: tableOf('users', 'auth'),
            compared: false,
            equalities: [equal('id', 'integer', 'integer')]
          }
        });

        const counted = await countAs(connection, [question]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(counted.referenced.get(0)).toEqual({ table: 'auth.users', added: false });
        expect(
          await verdictOf(sql, [
            'ALTER TABLE orders ADD FOREIGN KEY (customer_id) REFERENCES auth.users (id)'
          ])
        ).toBe('23503');
      });

      test('says no_read_right, naming the referenced table, for one the role may not read', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await ordersOf(sql, '1, 9');
        const login = await roleWith(
          database,
          'orders_only',
          'GRANT SELECT ON orders TO $role',
          'REVOKE ALL ON customers FROM PUBLIC'
        );

        const counted = await countAs(connection, [orphaning()], { login });

        expect(reasonsOf(counted)).toEqual([[0, 'no_read_right']]);
        expect(counted.said).toEqual(
          new Map([[0, "the gate's role may not read public.customers"]])
        );
      });

      test('says no_read_right, with no table named, for a key column of its own table the role may not read', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await ordersOf(sql, '1, 9');
        const login = await roleWith(
          database,
          'customers_only',
          'GRANT SELECT ON customers TO $role',
          'GRANT SELECT (id) ON orders TO $role'
        );

        const counted = await countAs(connection, [orphaning()], { login });

        expect(reasonsOf(counted)).toEqual([[0, 'no_read_right']]);
        expect(counted.said.get(0)).toBeUndefined();
      });

      test('says row_security, naming the referenced table, when row security shows the role only some of it', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await ordersOf(sql, '1, 9');
        const login = await roleWith(
          database,
          'filtered_key',
          'GRANT SELECT ON orders, customers TO $role'
        );
        await sql.query('ALTER TABLE customers ENABLE ROW LEVEL SECURITY');
        await sql.query('CREATE POLICY only_one ON customers FOR SELECT USING (id = 1)');

        const counted = await countAs(connection, [orphaning()], { login });

        expect(reasonsOf(counted)).toEqual([[0, 'row_security']]);
        expect(counted.said).toEqual(
          new Map([[0, 'row security on public.customers shows the role only some rows']])
        );
      });

      test('counts the rows that have a key for a table the change adds, as an empty table would refuse them', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE orders (id serial, shop_id integer)');
        await sql.query('INSERT INTO orders (shop_id) VALUES (1), (NULL), (2)');
        const question = pointing(0, tableOf('orders'), ['shop_id'], tableOf('shops'), {
          referenced: { added: true, table: tableOf('shops') }
        });

        const counted = await countAs(connection, [question]);

        expect(rowsOf(counted, 0)).toMatchObject({ counted: 'orphan', count: 2, tableRows: 3 });
        expect(counted.referenced.get(0)).toEqual({ table: 'public.shops', added: true });
        expect(
          await verdictOf(sql, [
            'CREATE TABLE shops (id integer PRIMARY KEY)',
            'ALTER TABLE orders ADD FOREIGN KEY (shop_id) REFERENCES shops (id)'
          ])
        ).toBe('23503');
      });

      test('counts no row of a table the change adds when none has a key, and the key is added', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE orders (id serial, shop_id integer)');
        await sql.query('INSERT INTO orders (shop_id) VALUES (NULL), (NULL)');
        const question = pointing(0, tableOf('orders'), ['shop_id'], tableOf('shops'), {
          referenced: { added: true, table: tableOf('shops') }
        });

        const counted = await countAs(connection, [question]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 2, query: null });
        expect(
          await verdictOf(sql, [
            'CREATE TABLE shops (id integer PRIMARY KEY)',
            'ALTER TABLE orders ADD FOREIGN KEY (shop_id) REFERENCES shops (id)'
          ])
        ).toBeNull();
      });

      test.each([
        ['DEFERRABLE INITIALLY DEFERRED', [`${ADD_KEY} DEFERRABLE INITIALLY DEFERRED`]],
        [
          'NOT VALID, then validated',
          [`${ADD_KEY} NOT VALID`, 'ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_id_fkey']
        ]
      ])('counts what PostgreSQL refuses of a key added %s', async (_, statements) => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 9');

        const counted = await countAs(connection, [orphaning()]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(await verdictOf(sql, statements)).toBe('23503');
      });

      test('gives the name the target has for a table the change renamed', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE customers (id integer PRIMARY KEY)');
        await sql.query('CREATE TABLE old_orders (id serial, customer_id integer)');
        await sql.query('INSERT INTO old_orders (customer_id) VALUES (5)');

        const counted = await countAs(connection, [
          orphaning({ table: tableOf('old_orders'), nameInTarget: 'public.old_orders' })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 1,
          tableRows: 1,
          nameInTarget: 'public.old_orders'
        });
      });

      test('counts the keys of two tables, each under its own finding, in one run', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 9');
        await sql.query('CREATE TABLE returns (id serial, customer_id integer)');
        await sql.query('INSERT INTO returns (customer_id) VALUES (1), (2), (3)');

        const counted = await countAs(connection, [
          orphaning(),
          pointing(1, tableOf('returns'), ['customer_id'], tableOf('customers'), {
            referenced: {
              added: false,
              compared: true,
              table: tableOf('customers'),
              equalities: [equal('id', 'integer', 'integer')]
            }
          })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 0, tableRows: 3 });
      });

      test('says time_limit for a count that has no time left', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 9');

        const counted = await countAs(connection, [orphaning()], { limitSeconds: 0 });

        expect(reasonsOf(counted)).toEqual([[0, 'time_limit']]);
      });

      test('gives way to a schema change that arrives during the count, which then goes through', async () => {
        const { connection, sql } = await freshDatabase();
        await ordersOf(sql, '1, 9');

        const counted = await withSession(connection, (ddl) =>
          changeWhileCounting(
            countAs(connection, [orphaning()], { open: lingeringScans(30) }),
            () => asleepIn(sql),
            () => ddl.query('ALTER TABLE orders ADD COLUMN extra integer')
          )
        );

        expect(reasonsOf(counted)).toEqual([[0, 'gave_way']]);
        expect(await columnsOf(sql, 'orders')).toContain('extra');
      });
    });

    describe('countRows, the rows that hold an enum label the change removes (as of 2026-12-18)', () => {
      // The SQLSTATE PostgreSQL ends the statements with, run in a transaction that is rolled back
      // whatever they do, or null for statements that go through: the verdict each count is held
      // against. The conversion is the one every tool makes: the type again without the label, and
      // each column cast through its text
      async function verdictOf(sql: Client, statements: string[]): Promise<string | null> {
        await sql.query('BEGIN');
        try {
          for (const statement of statements) await sql.query(statement);
          return null;
        } catch (error) {
          const code = typeof error === 'object' && error !== null && 'code' in error && error.code;
          return typeof code === 'string' ? code : 'unknown';
        } finally {
          await sql.query('ROLLBACK');
        }
      }

      // The statements that make the type `mood` again as `mood_new` without the label `sad`, and
      // convert the plain columns given, each a table and a column
      function convertingTo(...columns: [table: string, column: string][]): string[] {
        return [
          "CREATE TYPE mood_new AS ENUM ('happy', 'meh')",
          ...columns.map(
            ([table, column]) =>
              `ALTER TABLE ${table} ALTER COLUMN ${column} TYPE mood_new USING ${column}::text::mood_new`
          )
        ];
      }

      // The rows of the statements a count gives to copy, which hold no transaction of their own
      async function listedRows(sql: Client, query: string): Promise<Record<string, unknown>[]> {
        const result = await sql.query(query);
        return (Array.isArray(result) ? result : [result]).flatMap(({ rows }) => rows);
      }

      // The type `mood`, and a table `people` of an id and a mood, with a row for each mood given
      async function peopleWith(sql: Client, moods: string): Promise<void> {
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE people (id serial, m mood)');
        await sql.query(`INSERT INTO people (m) VALUES ${moods}`);
      }

      // The question about the label `sad` of `mood`, over the columns given
      function sad(...converted: [table: string, column: string][]) {
        return labelled(0, 'mood', 'sad', converted);
      }

      test('counts the rows that hold the label in a plain column, and lists them by the query', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('happy'), ('sad'), ('sad'), (NULL), ('meh')");

        const counted = await countAs(connection, [sad(['people', 'm'])]);

        expect(rowsOf(counted, 0)).toEqual({
          counted: 'label',
          count: 2,
          changed: null,
          sequenceValue: null,
          tableRows: 5,
          values: null,
          nameInTarget: null,
          query: "SELECT * FROM ONLY public.people WHERE m::pg_catalog.text = E'sad' LIMIT 100;",
          notCounted: null
        });
        expect(counted.labels.get(0)).toEqual({
          entries: [{ name: 'people.m', count: 2, partitions: undefined }],
          none: null
        });
        expect((await listedRows(sql, rowsOf(counted, 0).query ?? '')).map(({ id }) => id)).toEqual(
          [2, 3]
        );
        expect(await verdictOf(sql, convertingTo(['people', 'm']))).toBe('22P02');
      });

      test('counts none, with no query, when no row holds the label, and the conversion goes through', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('happy'), (NULL), ('meh')");

        const counted = await countAs(connection, [sad(['people', 'm'])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 3, query: null });
        expect(counted.labels.get(0)?.entries).toEqual([
          { name: 'people.m', count: 0, partitions: undefined }
        ]);
        expect(await verdictOf(sql, convertingTo(['people', 'm']))).toBeNull();
      });

      test('counts the rows that hold the label in an array, in every dimension', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE people (id serial, one mood[], two mood[][])');
        await sql.query(
          `INSERT INTO people (one, two) VALUES
             ('{happy,sad}', NULL),
             ('{happy}', '{{happy,meh},{meh,sad}}'),
             ('{}', '{{happy,meh},{meh,meh}}'),
             (NULL, NULL)`
        );

        const counted = await countAs(connection, [sad(['people', 'one'], ['people', 'two'])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 4, notCounted: null });
        expect(counted.labels.get(0)?.entries).toEqual([
          { name: 'people.one', count: 1, partitions: undefined },
          { name: 'people.two', count: 1, partitions: undefined }
        ]);
        expect(
          await verdictOf(sql, [
            "CREATE TYPE mood_new AS ENUM ('happy', 'meh')",
            'ALTER TABLE people ALTER COLUMN one TYPE mood_new[] USING one::text[]::mood_new[]'
          ])
        ).toBe('22P02');
        expect(
          await verdictOf(sql, [
            "CREATE TYPE mood_new AS ENUM ('happy', 'meh')",
            'ALTER TABLE people ALTER COLUMN two TYPE mood_new[] USING two::text[]::mood_new[]'
          ])
        ).toBe('22P02');
      });

      test('counts a domain over the type, a domain over a domain, a domain over an array and an array of a domain', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE DOMAIN mood_d AS mood');
        await sql.query('CREATE DOMAIN mood_dd AS mood_d');
        await sql.query('CREATE DOMAIN mood_da AS mood[]');
        await sql.query(
          'CREATE TABLE people (id serial, a mood_d, b mood_dd, c mood_da, d mood_d[])'
        );
        await sql.query(
          `INSERT INTO people (a, b, c, d) VALUES
             ('sad', NULL, NULL, NULL),
             (NULL, 'sad', NULL, NULL),
             (NULL, NULL, '{happy,sad}', NULL),
             (NULL, NULL, NULL, '{sad,meh}'),
             ('happy', 'meh', '{meh}', '{happy}')`
        );

        const counted = await countAs(connection, [
          sad(['people', 'a'], ['people', 'b'], ['people', 'c'], ['people', 'd'])
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 4, tableRows: 5, notCounted: null });
        expect(counted.labels.get(0)?.entries.map(({ name, count }) => [name, count])).toEqual([
          ['people.a', 1],
          ['people.b', 1],
          ['people.c', 1],
          ['people.d', 1]
        ]);
        expect(
          await verdictOf(sql, [
            "CREATE TYPE mood_new AS ENUM ('happy', 'meh')",
            'CREATE DOMAIN mood_d_new AS mood_new',
            'ALTER TABLE people ALTER COLUMN a TYPE mood_d_new USING a::text::mood_d_new'
          ])
        ).toBe('22P02');
      });

      test('counts a row once when two of its columns hold the label', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE people (a mood, b mood)');
        await sql.query(
          "INSERT INTO people VALUES ('sad', 'sad'), ('sad', 'happy'), ('meh', 'sad')"
        );

        const counted = await countAs(connection, [sad(['people', 'a'], ['people', 'b'])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, tableRows: 3 });
        expect(counted.labels.get(0)?.entries).toEqual([
          { name: 'people.a', count: 2, partitions: undefined },
          { name: 'people.b', count: 2, partitions: undefined }
        ]);
        expect(rowsOf(counted, 0).query).toBe(
          "SELECT * FROM ONLY public.people WHERE a::pg_catalog.text = E'sad' OR b::pg_catalog.text = E'sad' LIMIT 100;"
        );
      });

      test('sums the tables, names the query of each one that holds the label, and reads a label that needs escaping', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE mood AS ENUM ('happy', 'it''s \\ odd')`);
        await sql.query('CREATE TABLE people (m mood)');
        await sql.query('CREATE TABLE pets (m mood)');
        await sql.query('CREATE TABLE tools (m mood)');
        await sql.query(`INSERT INTO people VALUES ('it''s \\ odd'), ('happy')`);
        await sql.query(`INSERT INTO pets VALUES ('it''s \\ odd'), ('it''s \\ odd')`);
        await sql.query(`INSERT INTO tools VALUES ('happy')`);

        const counted = await countAs(connection, [
          labelled(0, 'mood', "it's \\ odd", [
            ['people', 'm'],
            ['pets', 'm'],
            ['tools', 'm']
          ])
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, tableRows: 5, notCounted: null });
        expect(rowsOf(counted, 0).query).toBe(
          "SELECT * FROM ONLY public.people WHERE m::pg_catalog.text = E'it''s \\\\ odd' LIMIT 100; " +
            "SELECT * FROM ONLY public.pets WHERE m::pg_catalog.text = E'it''s \\\\ odd' LIMIT 100;"
        );
        expect(await listedRows(sql, rowsOf(counted, 0).query ?? '')).toHaveLength(3);
      });

      test('names a partitioned table’s column once, by its root, over its partitions', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE events (id int, m mood) PARTITION BY RANGE (id)');
        await sql.query('CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100)');
        await sql.query('CREATE TABLE events_b PARTITION OF events FOR VALUES FROM (100) TO (200)');
        await sql.query(
          "INSERT INTO events VALUES (1, 'sad'), (2, 'happy'), (101, 'sad'), (102, 'sad')"
        );

        const counted = await countAs(connection, [sad(['events_a', 'm'], ['events_b', 'm'])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, tableRows: 4, notCounted: null });
        expect(counted.labels.get(0)?.entries).toEqual([
          { name: 'events.m', count: 3, partitions: 2 }
        ]);
        expect(rowsOf(counted, 0).query).toBe(
          "SELECT * FROM ONLY public.events_a WHERE m::pg_catalog.text = E'sad' LIMIT 100; " +
            "SELECT * FROM ONLY public.events_b WHERE m::pg_catalog.text = E'sad' LIMIT 100;"
        );
        expect(await verdictOf(sql, convertingTo(['events', 'm']))).toBe('22P02');
      });

      test('leaves out a partition whose detach is pending, which the conversion through the parent never reaches', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE events (id int, m mood) PARTITION BY RANGE (id)');
        await sql.query('CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100)');
        await sql.query('CREATE TABLE events_b PARTITION OF events FOR VALUES FROM (100) TO (200)');
        await sql.query("INSERT INTO events VALUES (1, 'happy'), (101, 'sad'), (102, 'sad')");
        await leavePendingDetach(connection, sql, 'events', 'events_b');

        const counted = await countAs(connection, [sad(['events_a', 'm'], ['events_b', 'm'])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 1, notCounted: null });
        expect(counted.labels.get(0)?.entries).toEqual([
          { name: 'events.m', count: 0, partitions: 1 }
        ]);
        expect(await verdictOf(sql, convertingTo(['events', 'm']))).toBeNull();
      });

      test('reads an inheritance parent’s own rows and its child’s as two columns', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE people (m mood)');
        await sql.query('CREATE TABLE kids () INHERITS (people)');
        await sql.query("INSERT INTO people VALUES ('sad'), ('happy')");
        await sql.query("INSERT INTO kids VALUES ('sad'), ('sad'), ('meh')");

        const counted = await countAs(connection, [sad(['people', 'm'], ['kids', 'm'])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, tableRows: 5, notCounted: null });
        expect(counted.labels.get(0)?.entries).toEqual([
          { name: 'kids.m', count: 2, partitions: undefined },
          { name: 'people.m', count: 1, partitions: undefined }
        ]);
      });

      test('never reads a foreign table, a view or a temporary table of the type', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE people (m mood)');
        await sql.query("INSERT INTO people VALUES ('sad')");
        await sql.query('CREATE FOREIGN TABLE far_people (m mood) SERVER far');
        await sql.query('CREATE VIEW people_view AS SELECT m FROM people');
        await sql.query('CREATE TEMPORARY TABLE scratch (m mood)');
        await sql.query("INSERT INTO scratch VALUES ('sad')");

        const counted = await countAs(connection, [sad(['people', 'm'])]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 1, notCounted: null });
        expect(counted.labels.get(0)?.entries).toEqual([
          { name: 'people.m', count: 1, partitions: undefined }
        ]);
      });

      test('counts none of none when no column of the target uses the type, or none the change keeps converting', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query("CREATE TYPE feel AS ENUM ('good', 'bad')");
        await sql.query('CREATE TABLE people (m mood)');
        await sql.query("INSERT INTO people VALUES ('sad')");

        const counted = await countAs(connection, [
          labelled(0, 'feel', 'bad', []),
          labelled(1, 'mood', 'sad', [])
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 0, tableRows: 0, query: null });
        expect(counted.labels.get(0)).toEqual({ entries: [], none: 'target' });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 0, tableRows: 0, query: null });
        expect(counted.labels.get(1)).toEqual({ entries: [], none: 'kept' });
      });

      test('says failed, naming the type, when the target does not have it', async () => {
        const { connection } = await freshDatabase();

        const counted = await countAs(connection, [sad()]);

        expect(reasonsOf(counted)).toEqual([[0, 'failed']]);
        expect(counted.said.get(0)).toBe('public.mood is not in the database');
      });

      test('says nested_type, naming the column, for a range or a composite the migration converts, and counts one the change drops', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TYPE mood_range AS RANGE (subtype = mood)');
        await sql.query('CREATE TYPE pair AS (a mood, b int)');
        await sql.query('CREATE TABLE people (m mood, span mood_range, both_of pair)');
        await sql.query("INSERT INTO people (m) VALUES ('sad')");

        const counted = await countAs(connection, [
          labelled(0, 'mood', 'sad', [['people', 'm']], {
            nested: [{ namespace: 'public', table: 'people', column: 'span', kind: 'range' }]
          }),
          labelled(1, 'mood', 'sad', [['people', 'm']], {
            nested: [{ namespace: 'public', table: 'people', column: 'both_of', kind: 'composite' }]
          }),
          labelled(2, 'mood', 'sad', [['people', 'm']])
        ]);

        expect(reasonsOf(counted)).toEqual([
          [0, 'nested_type'],
          [1, 'nested_type'],
          [2, null]
        ]);
        expect(counted.said.get(0)).toBe(
          'people.span holds mood inside a range, which the count does not read'
        );
        expect(counted.said.get(1)).toBe(
          'people.both_of holds mood inside a composite type, which the count does not read'
        );
      });

      test('says nested_type for a column of a table’s row type that holds the type', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE people (m mood)');
        await sql.query('CREATE TABLE groups (lead people)');
        await sql.query("INSERT INTO people VALUES ('sad')");

        const counted = await countAs(connection, [
          labelled(0, 'mood', 'sad', [['people', 'm']], {
            nested: [{ namespace: 'public', table: 'groups', column: 'lead', kind: 'composite' }]
          })
        ]);

        expect(reasonsOf(counted)).toEqual([[0, 'nested_type']]);
        expect(counted.said.get(0)).toBe(
          'groups.lead holds mood inside a composite type, which the count does not read'
        );
      });

      test('says column_not_compared, naming the first column in a schema the gate does not compare', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE SCHEMA audit');
        await sql.query('CREATE TABLE people (m mood)');
        await sql.query('CREATE TABLE audit.log (m mood)');
        await sql.query('CREATE TABLE audit.old_log (mood_ mood[])');

        const counted = await countAs(connection, [sad(['people', 'm'])], {
          compared: ({ namespace }) => namespace !== 'audit'
        });

        expect(reasonsOf(counted)).toEqual([[0, 'column_not_compared']]);
        expect(counted.said.get(0)).toBe(
          'audit.log.m uses mood, in a schema the gate does not compare'
        );
      });

      test('says no_read_right, naming the table, when the role may not read a column, and row_security for a filtered table', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query('CREATE TABLE people (m mood)');
        await sql.query('CREATE TABLE pets (m mood)');
        await sql.query("INSERT INTO people VALUES ('sad')");
        const unreadable = await roleWith(
          database,
          'label_rights',
          'GRANT USAGE ON TYPE mood TO $role',
          'GRANT SELECT ON people TO $role'
        );
        await sql.query('ALTER TABLE people ENABLE ROW LEVEL SECURITY');
        await sql.query('CREATE POLICY none_of_it ON people FOR SELECT USING (false)');

        const noRight = await countAs(connection, [sad(['people', 'm'], ['pets', 'm'])], {
          login: unreadable
        });
        const filtered = await countAs(connection, [sad(['people', 'm'])], { login: unreadable });

        expect(reasonsOf(noRight)).toEqual([[0, 'no_read_right']]);
        expect(noRight.leafNames).toEqual(new Map([[0, 'public.pets']]));
        expect(reasonsOf(filtered)).toEqual([[0, 'row_security']]);
        expect(filtered.leafNames).toEqual(new Map([[0, 'public.people']]));
      });

      test('says time_limit for a count that has no time left', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('sad')");

        const counted = await countAs(connection, [sad(['people', 'm'])], { limitSeconds: 0 });

        expect(reasonsOf(counted)).toEqual([[0, 'time_limit']]);
      });

      test('gives way to a schema change that arrives during the count, naming the table, which then goes through', async () => {
        const { connection, sql } = await freshDatabase();
        await peopleWith(sql, "('sad')");

        const counted = await withSession(connection, (ddl) =>
          changeWhileCounting(
            countAs(connection, [sad(['people', 'm'])], { open: lingeringScans(30) }),
            () => asleepIn(sql),
            () => ddl.query('ALTER TABLE people ADD COLUMN extra integer')
          )
        );

        expect(reasonsOf(counted)).toEqual([[0, 'gave_way']]);
        expect(counted.leafNames).toEqual(new Map([[0, 'public.people']]));
        expect(await columnsOf(sql, 'people')).toContain('extra');
      });

      test('counts the labels of two types in one pass over a table they share', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('happy', 'sad', 'meh')");
        await sql.query("CREATE TYPE feel AS ENUM ('good', 'bad')");
        await sql.query('CREATE TABLE people (m mood, f feel)');
        await sql.query(
          "INSERT INTO people VALUES ('sad', 'good'), ('happy', 'bad'), ('sad', 'bad')"
        );

        const counted = await countAs(connection, [
          sad(['people', 'm']),
          labelled(1, 'feel', 'bad', [['people', 'f']])
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 3 });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 2, tableRows: 3 });
      });
    });

    describe('countRows, the values a narrower type would not fit (as of 2026-12-20)', () => {
      // What PostgreSQL ends a conversion with when a value does not fit, by the kind of the pair:
      // out of range or out of digits (22003), not an integer's text (22P02), too long (22001), and
      // for a numeric made an integer type also its NaN (0A000), which fits none of them
      function sqlstatesOf(narrowing: Narrowing): string[] {
        if (narrowing.kind === 'text') return ['22P02'];
        if (narrowing.kind === 'length') return ['22001'];
        if (narrowing.kind === 'range' && narrowing.rounds) return ['22003', '0A000'];
        return ['22003'];
      }

      // A pair of types, the values a column of the first holds, and what each count must come to:
      // the rows the conversion fails on (`'by cast'`: each value cast to integer on its own, which
      // the server's own parsing settles) and the rows it changes without failing
      interface Pair {
        before: string;
        after: string;
        using?: string;
        values: string[];
        failing: number | 'by cast';
        changed: number;
        compare: 'numeric' | 'text' | 'integer';
      }

      // Every pair a narrowing is made of, with values on each side of each bound
      const PAIRS: Pair[] = [
        {
          before: 'bigint',
          after: 'integer',
          values: ['0', '2147483647', '-2147483648', '2147483648', '-2147483649'],
          failing: 2,
          changed: 0,
          compare: 'numeric'
        },
        {
          before: 'bigint',
          after: 'smallint',
          values: ['32767', '-32768', '32768', '-32769', '0'],
          failing: 2,
          changed: 0,
          compare: 'numeric'
        },
        {
          before: 'integer',
          after: 'smallint',
          values: ['32767', '-32768', '32768', '-32769', '0'],
          failing: 2,
          changed: 0,
          compare: 'numeric'
        },
        {
          before: 'numeric',
          after: 'integer',
          values: [
            '0.5',
            '2147483647.4',
            '2147483647.5',
            '-2147483648.5',
            'NaN',
            'Infinity',
            '-Infinity',
            '7'
          ],
          failing: 5,
          changed: 2,
          compare: 'numeric'
        },
        {
          before: 'numeric(10,2)',
          after: 'smallint',
          values: ['1.50', '32767.49', '32767.50', '-32768.49', '-32768.50', '0.00'],
          failing: 2,
          changed: 3,
          compare: 'numeric'
        },
        {
          before: 'numeric',
          after: 'bigint',
          values: [
            '9223372036854775807',
            '9223372036854775807.5',
            '9223372036854775808',
            '-9223372036854775808',
            '-9223372036854775808.4',
            '0.4'
          ],
          failing: 2,
          changed: 2,
          compare: 'numeric'
        },
        {
          before: 'text',
          after: 'integer',
          using: 'v::integer',
          values: ['1', '-5', ' 42 ', 'abc', '1.5', '', '99999999999', '0x1F', '1_000', '+7'],
          failing: 'by cast',
          changed: 0,
          compare: 'integer'
        },
        {
          before: 'character varying(20)',
          after: 'character varying(3)',
          values: ['abc', 'ab', 'abcd', 'abc   ', 'abcd  ', 'abc\t', 'abc\u00a0'],
          failing: 4,
          changed: 1,
          compare: 'text'
        },
        {
          before: 'text',
          after: 'character varying(3)',
          values: ['abc', 'ab', 'abcd', 'abc   ', 'abcd  ', 'abc\t', 'abc\u00a0'],
          failing: 4,
          changed: 1,
          compare: 'text'
        },
        {
          before: 'character varying',
          after: 'character varying(3)',
          values: ['abc', 'abcd', 'abc  '],
          failing: 1,
          changed: 1,
          compare: 'text'
        },
        {
          before: 'numeric',
          after: 'numeric(3,2)',
          values: [
            '9.995',
            '9.99',
            '0.005',
            '1.234',
            'NaN',
            'Infinity',
            '-9.995',
            '-9.99',
            '0',
            '1.2'
          ],
          failing: 3,
          changed: 2,
          compare: 'numeric'
        },
        {
          before: 'numeric(10,2)',
          after: 'numeric(5,2)',
          values: ['999.99', '1000.00', '-1000.00', '0.01'],
          failing: 2,
          changed: 0,
          compare: 'numeric'
        },
        {
          before: 'numeric(10,2)',
          after: 'numeric(8,0)',
          values: ['123456.50', '99999999.50', '99999999.49', '0.00', '5.00'],
          failing: 1,
          changed: 2,
          compare: 'numeric'
        },
        {
          before: 'numeric(10,2)',
          after: 'numeric(10,1)',
          values: ['1.25', '1.20', '99999999.95', '0.04'],
          failing: 0,
          changed: 3,
          compare: 'numeric'
        },
        {
          before: 'numeric(5,2)',
          after: 'numeric(4,2)',
          values: ['99.99', '100.00', '1.5'],
          failing: 1,
          changed: 0,
          compare: 'numeric'
        },
        {
          before: 'numeric',
          after: 'numeric(1000,0)',
          values: [
            '9'.repeat(1000),
            `1${'0'.repeat(1000)}`,
            '0.5',
            'NaN',
            'Infinity',
            '-Infinity',
            '12'
          ],
          failing: 3,
          changed: 1,
          compare: 'numeric'
        }
      ];

      // What a bigint made an integer narrows to
      const BIGINT_TO_INTEGER: Narrowing = {
        kind: 'range',
        type: 'integer',
        min: '-2147483648',
        max: '2147483647',
        rounds: false
      };

      // The SQLSTATE PostgreSQL ends the statements with, or null when they go through, rolled
      // back either way
      async function verdictOf(sql: Client, statements: string[]): Promise<string | null> {
        await sql.query('BEGIN');
        try {
          for (const statement of statements) await sql.query(statement);
          return null;
        } catch (error) {
          const code = typeof error === 'object' && error !== null && 'code' in error && error.code;
          return typeof code === 'string' ? code : 'unknown';
        } finally {
          await sql.query('ROLLBACK');
        }
      }

      // The ids a query to copy lists, run as written
      async function idsOf(sql: Client, query: string | null): Promise<number[]> {
        const rows = await listed(sql, query ?? 'BEGIN;COMMIT;');
        return rows.map(({ id }) => Number(id));
      }

      // How many values a cast to integer refuses, each on its own, as the server parses text
      async function refusedAsInteger(sql: Client, values: string[]): Promise<number> {
        let refused = 0;
        for (const value of values) {
          try {
            await sql.query('SELECT $1::text::integer', [value]);
          } catch {
            refused += 1;
          }
        }
        return refused;
      }

      // The table `t` of an id and a `v` of the given type, holding the values, one row each
      async function tableHolding(sql: Client, type: string, values: string[]): Promise<void> {
        await sql.query(`CREATE TABLE t (id serial PRIMARY KEY, v ${type})`);
        for (const value of values) await sql.query('INSERT INTO t (v) VALUES ($1)', [value]);
      }

      // How many rows the conversion changes without failing, when it goes through: the table `t`
      // converted in a transaction that is rolled back, each value compared with the one before
      async function rowsChangedBy(sql: Client, pair: Pair): Promise<number> {
        // A text made an integer is compared as the integer its text reads as
        const changedWhere =
          pair.compare === 'integer'
            ? 't.v IS DISTINCT FROM b.v::integer'
            : `t.v::${pair.compare} IS DISTINCT FROM b.v::${pair.compare}`;
        const using = pair.using === undefined ? '' : ` USING ${pair.using}`;
        await sql.query('BEGIN');
        try {
          await sql.query('CREATE TEMP TABLE before_change AS SELECT id, v FROM t');
          await sql.query(`ALTER TABLE t ALTER COLUMN v TYPE ${pair.after}${using}`);
          const { rows } = await sql.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM t JOIN before_change b USING (id)
             WHERE ${changedWhere}`
          );
          return rows[0]?.n ?? -1;
        } finally {
          await sql.query('ROLLBACK');
        }
      }

      // Holds a pair's count to the real conversion (steps 1 to 3 below), on a table of its own
      async function holdsToConversion(
        connection: DatabaseConnection,
        sql: Client,
        pair: Pair
      ): Promise<void> {
        await tableHolding(sql, pair.before, pair.values);
        const narrowing = narrowingOf(pair.before, pair.after);
        if (narrowing === null)
          throw new Error(`No narrowing for ${pair.before} to ${pair.after}.`);

        // PostgreSQL 15 has no safe test of text: the pair is told so, and nothing else is held
        if (narrowing.kind === 'text' && connection.major === 15) {
          const told = await countAs(connection, [notFitting(0, tableOf('t'), 'v', narrowing)]);

          expect(reasonsOf(told)).toEqual([[0, 'no_safe_test']]);

          return;
        }
        const failing =
          pair.failing === 'by cast' ? await refusedAsInteger(sql, pair.values) : pair.failing;
        const using = pair.using === undefined ? '' : ` USING ${pair.using}`;
        const alter = `ALTER TABLE t ALTER COLUMN v TYPE ${pair.after}${using}`;

        // 1. The count, and the conversion's own verdict on the same rows, the SQLSTATE of the
        // pair's own kind
        const counted = await countAs(connection, [notFitting(0, tableOf('t'), 'v', narrowing)]);
        const rows = rowsOf(counted, 0);
        const verdict = await verdictOf(sql, [alter]);

        expect(rows).toMatchObject({
          counted: 'not_fitting',
          count: failing,
          changed: narrowing.kind === 'text' ? 0 : pair.changed,
          tableRows: pair.values.length,
          notCounted: null
        });

        if (failing > 0) expect(sqlstatesOf(narrowing)).toContain(verdict ?? '');
        else expect(verdict).toBeNull();

        // 2. The query to copy lists the rows that fail, or else those it changes, as written
        const listedIds = await idsOf(sql, rows.query);

        expect(listedIds).toHaveLength(failing > 0 ? failing : pair.changed);

        // 3. Without the rows that fail the conversion goes through, and changes as many rows as
        // counted
        if (failing > 0) await sql.query('DELETE FROM t WHERE id = ANY($1)', [listedIds]);

        expect(await verdictOf(sql, [alter])).toBeNull();
        expect(await rowsChangedBy(sql, pair)).toBe(pair.changed);
      }

      test.each(PAIRS)(
        'counts, as the real conversion goes, $before to $after',
        async (pair) => {
          const { connection, sql } = await freshDatabase();

          await expect(holdsToConversion(connection, sql, pair)).resolves.toBeUndefined();
        },
        120_000
      );

      // Holds what a text made an integer is counted as on the server's major: no_safe_test on 15,
      // the count the cast gives from 16, and the NULLs of the column counted either way
      async function holdsTextToInteger(
        connection: DatabaseConnection,
        sql: Client
      ): Promise<void> {
        const values = ['1', 'abc', '0x1F'];
        await tableHolding(sql, 'text', values);

        const counted = await countAs(connection, [
          notFitting(0, tableOf('t'), 'v', { kind: 'text', type: 'integer' }),
          nulls(1, tableOf('t'), 'v')
        ]);

        if (connection.major === 15) {
          expect(reasonsOf(counted)).toEqual([
            [0, 'no_safe_test'],
            [1, null]
          ]);
          expect(counted.said.get(0)).toBe(
            'PostgreSQL 15 cannot test whether text converts to integer'
          );
        } else {
          expect(rowsOf(counted, 0)).toMatchObject({
            count: await refusedAsInteger(sql, values),
            changed: 0
          });
        }

        expect(rowsOf(counted, 1)).toMatchObject({ count: 0, tableRows: 3 });
      }

      test('says no_safe_test on PostgreSQL 15 for a text made an integer and counts it from 16, the rest counted either way', async () => {
        const { connection, sql } = await freshDatabase();

        await expect(holdsTextToInteger(connection, sql)).resolves.toBeUndefined();
      });

      test('counts a column renamed in the same change by the name the target has, and says that name', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE orders (id serial, old_paid bigint)');
        await sql.query('INSERT INTO orders (old_paid) VALUES (1), (3000000000)');

        const counted = await countAs(connection, [
          notFitting(0, tableOf('orders'), 'old_paid', BIGINT_TO_INTEGER, 'public.orders.old_paid')
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 1,
          tableRows: 2,
          nameInTarget: 'public.orders.old_paid'
        });
        expect(
          await verdictOf(sql, ['ALTER TABLE orders ALTER COLUMN old_paid TYPE integer'])
        ).toBe('22003');
      });

      test('counts a stored generated column by the values it stores, as the conversion goes', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          'CREATE TABLE g (id serial, n bigint, v bigint GENERATED ALWAYS AS (n * 2) STORED)'
        );
        await sql.query('INSERT INTO g (n) VALUES (1), (1500000000), (-1500000000)');

        const counted = await countAs(connection, [
          notFitting(0, tableOf('g'), 'v', BIGINT_TO_INTEGER)
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, changed: 0, tableRows: 3 });
        expect(await verdictOf(sql, ['ALTER TABLE g ALTER COLUMN v TYPE integer'])).toBe('22003');

        await sql.query('DELETE FROM g WHERE n <> 1');

        expect(await verdictOf(sql, ['ALTER TABLE g ALTER COLUMN v TYPE integer'])).toBeNull();
      });

      test('counts a partitioned table through its parent, at any depth', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE p (id integer, v bigint) PARTITION BY RANGE (id)');
        await sql.query('CREATE TABLE p1 PARTITION OF p FOR VALUES FROM (0) TO (100)');
        await sql.query(
          'CREATE TABLE p2 PARTITION OF p FOR VALUES FROM (100) TO (200) PARTITION BY RANGE (id)'
        );
        await sql.query('CREATE TABLE p21 PARTITION OF p2 FOR VALUES FROM (100) TO (200)');
        await sql.query(
          'INSERT INTO p VALUES (1, 5), (2, 3000000000), (150, 3000000001), (151, -3000000000)'
        );

        const counted = await countAs(connection, [
          notFitting(0, tableOf('p'), 'v', BIGINT_TO_INTEGER)
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, changed: 0, tableRows: 4 });
        expect(await verdictOf(sql, ['ALTER TABLE p ALTER COLUMN v TYPE integer'])).toBe('22003');
      });

      test('counts the local leaves of a table with a foreign partition, never reading the foreign one', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedWithForeign(sql);
        await sql.query("INSERT INTO fp VALUES (1, 'abcd'), (2, 'abc  '), (3, 'ab')");

        const counted = await countAs(connection, [
          notFitting(0, tableOf('fp'), 'v', { kind: 'length', limit: 3 })
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 1,
          changed: 1,
          tableRows: 3,
          query: null,
          notCounted: null
        });
      });

      test('counts an inheritance parent with its children, as the conversion changes them', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE par (id serial, v bigint)');
        await sql.query('CREATE TABLE kid () INHERITS (par)');
        await sql.query('INSERT INTO par (v) VALUES (1), (3000000000)');
        await sql.query('INSERT INTO kid (v) VALUES (2), (3000000001), (-3000000001)');

        const counted = await countAs(connection, [
          notFitting(0, tableOf('par'), 'v', BIGINT_TO_INTEGER)
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 3, tableRows: 5 });
        expect(await verdictOf(sql, ['ALTER TABLE par ALTER COLUMN v TYPE integer'])).toBe('22003');
      });

      test('counts NULLs and a narrower type of the same column in one scan', async () => {
        const { connection, sql } = await freshDatabase();
        await tableHolding(sql, 'bigint', ['1', '3000000000']);
        await sql.query('INSERT INTO t (v) VALUES (NULL)');

        const counted = await countAs(connection, [
          nulls(0, tableOf('t'), 'v'),
          notFitting(1, tableOf('t'), 'v', BIGINT_TO_INTEGER)
        ]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 3 });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 1, changed: 0, tableRows: 3 });
      });

      test('counts as the catalog’s functions do, whatever functions the role’s path puts first', async () => {
        const database = await freshDatabase();
        const { connection, sql } = database;
        await tableHolding(sql, 'numeric', ['2.5', '99999999999.5', '1.2']);
        await sql.query('CREATE TABLE s (id serial PRIMARY KEY, v text)');
        await sql.query("INSERT INTO s (v) VALUES ('abcd'), ('abc  '), ('ab')");
        await sql.query(
          'CREATE FUNCTION public.round(numeric) RETURNS numeric LANGUAGE sql AS $$ SELECT 0::numeric $$'
        );
        await sql.query(
          'CREATE FUNCTION public.char_length(text) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$'
        );
        const login = await roleWith(
          database,
          'path',
          'GRANT USAGE ON SCHEMA public TO $role',
          'GRANT SELECT ON ALL TABLES IN SCHEMA public TO $role',
          'ALTER ROLE $role SET search_path = public, pg_catalog'
        );

        const counted = await countAs(
          connection,
          [
            notFitting(0, tableOf('t'), 'v', {
              kind: 'range',
              type: 'integer',
              min: '-2147483648',
              max: '2147483647',
              rounds: true
            }),
            notFitting(1, tableOf('s'), 'v', { kind: 'length', limit: 3 })
          ],
          { login }
        );

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, changed: 2 });
        expect(rowsOf(counted, 1)).toMatchObject({ count: 1, changed: 1 });
      });

      describe('the sequence of an identity column', () => {
        // The range of integer, which the sequence of a column made an integer has to stay in
        const INTEGER_RANGE = { min: '-2147483648', max: '2147483647' };

        // The ALTER of the change under test, on the `id` of the given table
        const alter = (table: string, type = 'integer') =>
          `ALTER TABLE ${table} ALTER COLUMN id TYPE ${type}`;

        // A table of the given name with an identity `id` of the given type and three rows, whose
        // sequence is `<table>_id_seq`
        async function identityTable(
          sql: Client,
          table: string,
          options: { type?: string; kind?: string; sequence?: string } = {}
        ): Promise<void> {
          const { type = 'bigint', kind = 'ALWAYS', sequence = '' } = options;
          await sql.query(
            `CREATE TABLE ${table} (id ${type} GENERATED ${kind} AS IDENTITY ${sequence} PRIMARY KEY, note text)`
          );
          await sql.query(`INSERT INTO ${table} (note) SELECT 'n' FROM generate_series(1, 3)`);
        }

        // The question about the `id` of a table, with the sequence it reads when the column is
        // an identity
        function asked(
          table: string,
          narrowing: Narrowing = BIGINT_TO_INTEGER,
          range: { min: string; max: string } | null = INTEGER_RANGE,
          finding = 0
        ): RowQuestion {
          return notFitting(finding, tableOf(table), 'id', narrowing, null, undefined, range);
        }

        test('says a sequence past the type, which fails the ALTER though every row fits, and nothing once it is set lower', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users');
          await sql.query("SELECT setval('users_id_seq', 3000000000)");

          const counted = await countAs(connection, [asked('users')]);

          expect(rowsOf(counted, 0)).toMatchObject({
            counted: 'not_fitting',
            count: 0,
            changed: 0,
            sequenceValue: '3000000000',
            tableRows: 3,
            notCounted: null
          });
          expect(await verdictOf(sql, [alter('users')])).toBe('22023');

          await sql.query('ALTER TABLE users ALTER COLUMN id RESTART WITH 10');
          const again = await countAs(connection, [asked('users')]);

          expect(rowsOf(again, 0)).toMatchObject({ count: 0, sequenceValue: null });
          expect(await verdictOf(sql, [alter('users')])).toBeNull();
        });

        test('reads the last value of a sequence nothing was taken from since it was set, as the ALTER does', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users');
          await sql.query("SELECT setval('users_id_seq', 3000000000, false)");

          const counted = await countAs(connection, [asked('users')]);

          expect(rowsOf(counted, 0)).toMatchObject({ count: 0, sequenceValue: '3000000000' });
          expect(await verdictOf(sql, [alter('users')])).toBe('22023');
        });

        test('says nothing for a sequence exactly at the greatest value of the type, which the ALTER lets through', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users');
          await sql.query("SELECT setval('users_id_seq', 2147483647)");

          const counted = await countAs(connection, [asked('users')]);

          expect(rowsOf(counted, 0)).toMatchObject({ count: 0, sequenceValue: null });
          expect(await verdictOf(sql, [alter('users')])).toBeNull();
        });

        test('says a sequence one past the greatest value of the type', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users');
          await sql.query("SELECT setval('users_id_seq', 2147483648)");

          const counted = await countAs(connection, [asked('users')]);

          expect(rowsOf(counted, 0)).toMatchObject({ sequenceValue: '2147483648' });
          expect(await verdictOf(sql, [alter('users')])).toBe('22023');
        });

        test('says a descending sequence below the least value of the type', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users', {
            sequence: '(INCREMENT BY -1 MAXVALUE -1 START WITH -1)'
          });
          await sql.query("SELECT setval('users_id_seq', -3000000000)");

          const counted = await countAs(connection, [asked('users')]);

          expect(rowsOf(counted, 0)).toMatchObject({ sequenceValue: '-3000000000' });
          expect(await verdictOf(sql, [alter('users')])).toBe('22023');

          await sql.query("SELECT setval('users_id_seq', -5)");

          expect(rowsOf(await countAs(connection, [asked('users')]), 0)).toMatchObject({
            sequenceValue: null
          });
          expect(await verdictOf(sql, [alter('users')])).toBeNull();
        });

        test('holds the sequence of a smallint to the range of smallint', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users');
          await sql.query("SELECT setval('users_id_seq', 40000)");
          const smallint: Narrowing = {
            kind: 'range',
            type: 'smallint',
            min: '-32768',
            max: '32767',
            rounds: false
          };
          const range = { min: '-32768', max: '32767' };

          const counted = await countAs(connection, [asked('users', smallint, range)]);

          expect(rowsOf(counted, 0)).toMatchObject({ count: 0, sequenceValue: '40000' });
          expect(await verdictOf(sql, [alter('users', 'smallint')])).toBe('22023');
          expect(await verdictOf(sql, [alter('users')])).toBeNull();
        });

        test('reads a sequence that was renamed, by the column it belongs to', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users');
          await sql.query('ALTER SEQUENCE users_id_seq RENAME TO unrelated_name');
          await sql.query("SELECT setval('unrelated_name', 3000000000)");

          const counted = await countAs(connection, [asked('users')]);

          expect(rowsOf(counted, 0)).toMatchObject({ count: 0, sequenceValue: '3000000000' });
        });

        test('reads the sequence by the names the target has when the change renames the table and the column', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            'CREATE TABLE accounts (uid bigint GENERATED ALWAYS AS IDENTITY, note text)'
          );
          await sql.query("INSERT INTO accounts (note) VALUES ('n')");
          await sql.query("SELECT setval('accounts_uid_seq', 3000000000)");
          const question = notFitting(
            0,
            tableOf('accounts'),
            'uid',
            BIGINT_TO_INTEGER,
            'public.accounts.uid',
            undefined,
            INTEGER_RANGE
          );

          const counted = await countAs(connection, [question]);

          expect(rowsOf(counted, 0)).toMatchObject({
            count: 0,
            sequenceValue: '3000000000',
            notCounted: null
          });
          expect(await verdictOf(sql, ['ALTER TABLE accounts ALTER COLUMN uid TYPE integer'])).toBe(
            '22023'
          );
        });

        test('reads the sequence of a table in another schema, and one whose names need quoting', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE SCHEMA "Odd Schema"');
          await sql.query(
            'CREATE TABLE "Odd Schema"."User Table" (id bigint GENERATED ALWAYS AS IDENTITY, note text)'
          );
          await sql.query('INSERT INTO "Odd Schema"."User Table" (note) VALUES (\'n\')');
          await sql.query(
            'SELECT setval(pg_get_serial_sequence(\'"Odd Schema"."User Table"\', \'id\'), 3000000000)'
          );
          const question = notFitting(
            0,
            { namespace: 'Odd Schema', name: 'User Table' },
            'id',
            BIGINT_TO_INTEGER,
            null,
            undefined,
            INTEGER_RANGE
          );

          const counted = await countAs(connection, [question]);

          expect(rowsOf(counted, 0)).toMatchObject({ count: 0, sequenceValue: '3000000000' });
        });

        test('adds the sequence to the rows that fail, which count as they did', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users', { kind: 'BY DEFAULT' });
          await sql.query("INSERT INTO users (id, note) VALUES (3000000000, 'big')");
          await sql.query("SELECT setval('users_id_seq', 3000000001)");

          const counted = await countAs(connection, [asked('users')]);

          expect(rowsOf(counted, 0)).toMatchObject({
            count: 1,
            sequenceValue: '3000000001',
            tableRows: 4
          });
        });

        test('reads no sequence of a serial column, whose ALTER leaves the sequence alone', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE users (id bigserial PRIMARY KEY, note text)');
          await sql.query("INSERT INTO users (note) VALUES ('a')");
          await sql.query("SELECT setval('users_id_seq', 3000000000)");

          const counted = await countAs(connection, [asked('users', BIGINT_TO_INTEGER, null)]);

          expect(rowsOf(counted, 0)).toMatchObject({ count: 0, sequenceValue: null });
          expect(await verdictOf(sql, [alter('users')])).toBeNull();
        });

        test('counts a column that is BY DEFAULT as well as one that is ALWAYS', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users', { kind: 'BY DEFAULT' });
          await sql.query("SELECT setval('users_id_seq', 3000000000)");

          const counted = await countAs(connection, [asked('users')]);

          expect(rowsOf(counted, 0)).toMatchObject({ sequenceValue: '3000000000' });
          expect(await verdictOf(sql, [alter('users')])).toBe('22023');
        });

        test('reads the sequence of each question of two tables, the one outside the type alone giving a value', async () => {
          const { connection, sql } = await freshDatabase();
          await identityTable(sql, 'users');
          await identityTable(sql, 'orders');
          await sql.query("SELECT setval('users_id_seq', 3000000000)");

          const counted = await countAs(connection, [
            asked('users', BIGINT_TO_INTEGER, INTEGER_RANGE, 0),
            asked('orders', BIGINT_TO_INTEGER, INTEGER_RANGE, 1)
          ]);

          expect(rowsOf(counted, 0)).toMatchObject({ sequenceValue: '3000000000' });
          expect(rowsOf(counted, 1)).toMatchObject({ sequenceValue: null, count: 0 });
        });

        test('says no_read_right for a sequence the role may not read, counting the table’s other questions, and counts it once the role may', async () => {
          const database = await freshDatabase();
          const { connection, sql } = database;
          await identityTable(sql, 'users');
          await sql.query("SELECT setval('users_id_seq', 3000000000)");
          const login = await roleWith(
            database,
            'sequence',
            'GRANT USAGE ON SCHEMA public TO $role',
            'GRANT SELECT ON users TO $role'
          );
          const questions = [asked('users'), nulls(1, tableOf('users'), 'note')];

          const refused = await countAs(connection, questions, { login });

          expect(reasonsOf(refused)).toEqual([
            [0, 'no_read_right'],
            [1, null]
          ]);
          expect(refused.said.get(0)).toBe(
            "the gate's role may not read the sequence public.users_id_seq"
          );
          expect(rowsOf(refused, 0)).toMatchObject({ count: null, sequenceValue: null });
          expect(rowsOf(refused, 1)).toMatchObject({ count: 0, tableRows: 3 });

          await sql.query('GRANT SELECT ON SEQUENCE users_id_seq TO "' + login.user + '"');
          const allowed = await countAs(connection, questions, { login });

          expect(reasonsOf(allowed)).toEqual([
            [0, null],
            [1, null]
          ]);
          expect(rowsOf(allowed, 0)).toMatchObject({ count: 0, sequenceValue: '3000000000' });
        });
      });
    });
  },
  { versions: 'every' }
);

describePostgres(
  "the run's server, from PostgreSQL 17",
  () => {
    // PostgreSQL 17 is the first that lets a partitioned table have an identity column
    describe('countRows, the sequence of an identity column of a partitioned table (as of 2026-12-20)', () => {
      // The ALTER of the change under test, which gives the table's sequence the new type too
      const ALTER = 'ALTER TABLE users ALTER COLUMN id TYPE integer';

      // The question about `users.id`, a bigint made an integer, whose sequence is to be read
      const INTEGER_RANGE = { min: '-2147483648', max: '2147483647' };
      const QUESTION = notFitting(
        0,
        tableOf('users'),
        'id',
        { kind: 'range', type: 'integer', ...INTEGER_RANGE, rounds: false },
        null,
        undefined,
        INTEGER_RANGE
      );

      // A partitioned table `users` with an identity `id`, whose sequence is past integer
      async function partitionedUsers(sql: Client): Promise<void> {
        await sql.query(
          'CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY, region integer) PARTITION BY RANGE (region)'
        );
        await sql.query("SELECT setval('users_id_seq', 3000000000)");
      }

      test('says a sequence past the type with the rows of the partitions', async () => {
        const { connection, sql } = await freshDatabase();
        await partitionedUsers(sql);
        await sql.query('CREATE TABLE users_1 PARTITION OF users FOR VALUES FROM (0) TO (10)');
        await sql.query(
          'INSERT INTO users (id, region) OVERRIDING SYSTEM VALUE VALUES (1, 1), (2, 2)'
        );

        const counted = await countAs(connection, [QUESTION]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 0,
          sequenceValue: '3000000000',
          tableRows: 2
        });
        await expect(sql.query(ALTER)).rejects.toMatchObject({ code: '22023' });
      });

      test('says it for a table whose every partition is foreign, which has no row to count', async () => {
        const { connection, sql } = await freshDatabase();
        await unreachableServer(sql);
        await partitionedUsers(sql);
        await sql.query(
          'CREATE FOREIGN TABLE users_far PARTITION OF users FOR VALUES FROM (0) TO (10) SERVER far'
        );

        const counted = await countAs(connection, [QUESTION]);

        expect(rowsOf(counted, 0)).toMatchObject({
          count: 0,
          sequenceValue: '3000000000',
          tableRows: 0,
          notCounted: null
        });
        await expect(sql.query(ALTER)).rejects.toMatchObject({ code: '22023' });
      });
    });
  },
  { versions: 'every', from: 17 }
);

describePostgres(
  "the run's server, from PostgreSQL 18",
  () => {
    describe('countRows, a foreign key made enforced or added NOT VALID on a partitioned table (as of 2026-12-12)', () => {
      // The SQLSTATE PostgreSQL ends the statements with, or null when they go through, rolled
      // back either way
      async function verdictOf(sql: Client, statements: string[]): Promise<string | null> {
        await sql.query('BEGIN');
        try {
          for (const statement of statements) await sql.query(statement);
          return null;
        } catch (error) {
          const code = typeof error === 'object' && error !== null && 'code' in error && error.code;
          return typeof code === 'string' ? code : 'unknown';
        } finally {
          await sql.query('ROLLBACK');
        }
      }

      // The key of `orders.customer_id` to `customers.id`, both integers, as a question
      const KEY = pointing(0, tableOf('orders'), ['customer_id'], tableOf('customers'), {
        referenced: {
          added: false,
          compared: true,
          table: tableOf('customers'),
          equalities: [equalityOf('id', { referencedType: 'integer', referencingType: 'integer' })]
        }
      });

      test('counts what making a key NOT ENFORCED enforced refuses', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE customers (id integer PRIMARY KEY)');
        await sql.query('INSERT INTO customers VALUES (1)');
        await sql.query('CREATE TABLE orders (id serial, customer_id integer)');
        await sql.query('INSERT INTO orders (customer_id) VALUES (1), (9)');
        await sql.query(
          'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id) NOT ENFORCED'
        );

        const counted = await countAs(connection, [KEY]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 1, tableRows: 2 });
        expect(await verdictOf(sql, ['ALTER TABLE orders ALTER CONSTRAINT k ENFORCED'])).toBe(
          '23503'
        );
      });

      test('counts what validating a key added NOT VALID to a partitioned table refuses', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE customers (id integer PRIMARY KEY)');
        await sql.query('INSERT INTO customers VALUES (1)');
        await sql.query(
          'CREATE TABLE orders (id integer, customer_id integer) PARTITION BY RANGE (id)'
        );
        await sql.query('CREATE TABLE orders_a PARTITION OF orders FOR VALUES FROM (0) TO (100)');
        await sql.query('INSERT INTO orders VALUES (1, 1), (2, 9), (3, 8)');
        await sql.query(
          'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID'
        );

        const counted = await countAs(connection, [KEY]);

        expect(rowsOf(counted, 0)).toMatchObject({ count: 2, tableRows: 3 });
        expect(await verdictOf(sql, ['ALTER TABLE orders VALIDATE CONSTRAINT k'])).toBe('23503');
      });
    });
  },
  { versions: 'every', from: 18 }
);
