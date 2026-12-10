// `countRows` against the run's PostgreSQL, on every major, with real roles and sessions: NULLs
// found and none, the rows of a table (an empty one too), the names of a renamed column and a
// table as the question gives them, names that need quotes and a partitioned table, what the role
// may read (no right, a right on a column only, no use of the schema), row security (a filtered
// role, the owner, a table that forces it on its owner, a role that bypasses it), a table or column
// the target lacks, the time limit (the smallest table counted first), a table another session
// locked, a count that gives way to a schema change, a second connection that can't be opened,
// a target that can't be reached, and every connection ended on every path

import { describe, expect, test } from 'bun:test';
import { Client } from 'pg';

import { closedPort, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  type TestDatabase,
  testRole
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import type { FindingRows, NotCountedReason } from '../review/types.ts';
import { countRows } from './count.ts';
import { changeWhileCounting, everyRow, lingeringScans, nulls, tableOf } from './rows.fixtures.ts';
import type { RowQuestion } from './types.ts';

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
  } = {}
) {
  const counted = await countRows({
    settings: settingsOf(connection, undefined, options.login),
    questions,
    limitSeconds: options.limitSeconds ?? 60,
    ...(options.open === undefined ? {} : { open: options.open })
  });
  return {
    rows: counted.rows,
    said: new Map([...counted.problems].map(([finding, words]) => [finding, plain(words)]))
  };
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
  },
  { versions: 'every' }
);
