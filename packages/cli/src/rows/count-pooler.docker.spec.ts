// `countRows` through PgBouncer in transaction mode, against the real docker: a count of a table
// through the pooler gives what a count straight on PostgreSQL gives, and a count that holds its
// lock on a table gives way to a schema change that queues behind it, the watcher cancelling the
// read through the pooler. Each test starts a pooler of its own, which is removed as the test ends
// (test/pooler.fixtures.ts)

import { expect, test } from 'bun:test';

import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { describePostgres } from '@bfloo/test-harness';

import { queryOn, startPooler } from '../test/pooler.fixtures.ts';
import { countRows } from './count.ts';
import {
  changeWhileCounting,
  equalityOf,
  lingeringScans,
  nulls,
  pointing,
  tableOf
} from './rows.fixtures.ts';

// The time a test that starts a pooler may take: the pull of an image the first time, two servers
// starting, and what the test does
const START = 180_000;

// The questions of the tests: the rows of `orders` that hold NULL in `shipped_at`
const SHIPPED = [nulls(0, tableOf('orders'), 'shipped_at')];

describePostgres('a count of rows, through PgBouncer in transaction mode', () => {
  test(
    'counts the rows of a table as it does straight on PostgreSQL',
    async () => {
      const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
      const { direct, pooled } = await pooler.newDatabase();
      await queryOn(direct, 'CREATE TABLE orders (id integer PRIMARY KEY, shipped_at timestamptz)');
      await queryOn(
        direct,
        `INSERT INTO orders (id, shipped_at)
         SELECT n, CASE WHEN n <= 3 THEN NULL ELSE now() END FROM generate_series(1, 10) AS n`
      );

      const through = await countRows({
        settings: settingsOf(pooled),
        environment: 'production',
        questions: SHIPPED,
        compared: () => true,
        limitSeconds: 60
      });
      const straight = await countRows({
        settings: settingsOf(direct),
        environment: 'production',
        questions: SHIPPED,
        compared: () => true,
        limitSeconds: 60
      });

      const pools = await pooler.admin('SHOW POOLS');

      expect(through.rows.get(0)).toMatchObject({ count: 3, tableRows: 10, notCounted: null });
      expect(through).toEqual(straight);
      // The pooler has a pool for the database, so the first count went through it
      expect(pools.map((pool) => pool.database)).toContain(pooled.database);
    },
    START
  );

  test(
    'counts the rows a foreign key would refuse as it does straight on PostgreSQL (as of 2026-12-12)',
    async () => {
      const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
      const { direct, pooled } = await pooler.newDatabase();
      await queryOn(direct, 'CREATE TABLE customers (id integer PRIMARY KEY)');
      await queryOn(direct, 'INSERT INTO customers VALUES (1), (2)');
      await queryOn(direct, 'CREATE TABLE orders (id serial, customer_id integer)');
      await queryOn(direct, 'INSERT INTO orders (customer_id) VALUES (1), (9), (NULL), (2), (8)');
      const key = [
        pointing(0, tableOf('orders'), ['customer_id'], tableOf('customers'), {
          referenced: {
            added: false,
            table: tableOf('customers'),
            compared: true,
            equalities: [
              equalityOf('id', { referencedType: 'integer', referencingType: 'integer' })
            ]
          }
        })
      ];

      const through = await countRows({
        settings: settingsOf(pooled),
        environment: 'production',
        questions: key,
        compared: () => true,
        limitSeconds: 60
      });
      const straight = await countRows({
        settings: settingsOf(direct),
        environment: 'production',
        questions: key,
        compared: () => true,
        limitSeconds: 60
      });

      expect(through.rows.get(0)).toMatchObject({
        counted: 'orphan',
        count: 2,
        tableRows: 5,
        notCounted: null
      });
      expect(through).toEqual(straight);
    },
    START
  );

  test(
    'gives way to a schema change that queues behind its lock, which then goes through',
    async () => {
      const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
      const { direct, pooled } = await pooler.newDatabase();
      await queryOn(direct, 'CREATE TABLE orders (id integer PRIMARY KEY, shipped_at timestamptz)');
      await queryOn(direct, 'INSERT INTO orders (id) SELECT n FROM generate_series(1, 10) AS n');

      // The count's scan sleeps in its transaction, holding its lock on `orders`; the schema
      // change, made straight on PostgreSQL, queues behind it and goes through only once the
      // watcher has cancelled the read, which it does through the pooler
      const counted = await changeWhileCounting(
        countRows({
          settings: settingsOf(pooled),
          environment: 'production',
          questions: SHIPPED,
          compared: () => true,
          limitSeconds: 60,
          open: lingeringScans(30)
        }),
        async () => {
          const rows = await pooler.query(
            `SELECT count(*)::int AS asleep FROM pg_stat_activity
             WHERE datname = $1 AND wait_event = 'PgSleep'`,
            [pooled.database]
          );
          return Number(rows[0]?.asleep);
        },
        () => queryOn(direct, 'ALTER TABLE orders ADD COLUMN extra integer')
      );
      const columns = await queryOn(
        direct,
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'orders'`
      );

      expect(counted.rows.get(0)).toMatchObject({ count: null, notCounted: 'gave_way' });
      expect(counted.problems.size).toBe(0);
      expect(columns.map((column) => column.column_name)).toContain('extra');
    },
    START
  );

  test(
    'leaves no transaction open and no lock on the table behind it, whatever the pooler keeps of its connections',
    async () => {
      const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
      const { direct, pooled } = await pooler.newDatabase();
      await queryOn(direct, 'CREATE TABLE orders (id integer PRIMARY KEY, shipped_at timestamptz)');

      await countRows({
        settings: settingsOf(pooled),
        environment: 'production',
        questions: SHIPPED,
        compared: () => true,
        limitSeconds: 60
      });
      const left = await pooler.query(
        `SELECT
           (SELECT count(*)::int FROM pg_stat_activity
            WHERE datname = current_database() AND state LIKE 'idle in transaction%') AS open,
           (SELECT count(*)::int FROM pg_locks
            WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database())
              AND relation = 'orders'::regclass) AS locks`,
        [],
        pooled.database
      );

      expect(left).toEqual([{ open: 0, locks: 0 }]);
    },
    START
  );
});
