// `questionsOf` over two real snapshots of a generated column (as of 2026-12-12): a VIRTUAL one
// (PostgreSQL 18, so on 18 only) stores nothing, so dropping it, or dropping it and adding it
// again, asks the target nothing, while a STORED one holds values and is asked about like any
// other column, on every major; and, as of 2026-12-12, of a check: its print, the columns it reads
// and what it refers to (a function), a whole-row check of a partition, `NO INHERIT`, NOT VALID;
// and, as of 2026-12-12, of a foreign key: its columns and the equality the server chose for each
// (the operator and the types, an enum's with none), MATCH FULL, NOT VALID then validated, a table
// and a column renamed by the change, a table the change adds, a table of a schema the gate does
// not hold, a partitioned table, and the key counted against the same database

import { expect, test } from 'bun:test';
import type { Client } from 'pg';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { diffSnapshots } from '../diff/compare.ts';
import { findingsOf } from '../findings/rules.ts';
import type { Snapshot } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { countRows } from './count.ts';
import { isCheckQuestion, isDropQuestion, isForeignKeyQuestion } from './question-guards.ts';
import { questionsOf } from './questions.ts';
import type { RowQuestion } from './types.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// The SQLSTATE PostgreSQL ends the statements with, run in a transaction that is rolled back
// whatever they do, or null for statements that go through: the verdict a count is held against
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

// What a gate asks of the target between two snapshots of one database, in the findings' order
function questionsBetween(before: Snapshot, after: Snapshot): RowQuestion[] {
  const changes = diffSnapshots(before, after, { sameDatabase: true });
  return questionsOf({
    findings: findingsOf(changes),
    changes,
    deployed: before,
    head: after
  });
}

// What counting the questions on a database gives, as the gate counts them: the role is the
// database's own, the environment is `production` and the time is plenty
function countedOn(connection: DatabaseConnection, questions: RowQuestion[]) {
  return countRows({
    settings: settingsOf(connection),
    environment: 'production',
    questions,
    compared: () => true,
    limitSeconds: 60
  });
}

// What a gate asks of the target between two snapshots of one database: the kind of each
// question's count and the column it counts, in the findings' order
function askedBetween(before: Snapshot, after: Snapshot): [string, string | null][] {
  return questionsBetween(before, after).map((question) => [
    question.counted,
    'column' in question ? question.column : null
  ]);
}

// What a gate asks about drops between two snapshots: each question's kind, its table and the
// partitions its count leaves out, in the findings' order
function leftOutBetween(before: Snapshot, after: Snapshot): [string, string, string[]][] {
  return questionsBetween(before, after).flatMap((question) => {
    if (!isDropQuestion(question)) return [];
    return [[question.counted, question.table.name, question.detached.map(({ name }) => name)]];
  });
}

// What a gate asks about checks between two snapshots: each question's table, the name it is read
// under, print and the columns it reads, in the findings' order
function aliasedChecksBetween(
  before: Snapshot,
  after: Snapshot
): [string, string, string, string[]][] {
  return questionsBetween(before, after).flatMap((question) => {
    if (!isCheckQuestion(question)) return [];
    return [[question.table.name, question.alias, question.expression, question.reads]];
  });
}

// What the first check asked between two snapshots refers to, as `[catalog, signature]` pairs
function referencesBetween(before: Snapshot, after: Snapshot): [string, string][] {
  const asked = questionsBetween(before, after).find(isCheckQuestion);
  return asked ? asked.references.map(({ catalog, signature }) => [catalog, signature]) : [];
}

// A virtual column exists from PostgreSQL 18, so this suite runs on 18 and later only
describePostgres(
  'the questions of a virtual generated column, from two snapshots',
  () => {
    test('asks nothing of a virtual column dropped, as it stores no value', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders DROP COLUMN total');
      const after = await snapshotOf(connection);

      expect(askedBetween(before, after)).toEqual([]);
    });

    test('asks nothing of a virtual column dropped and added again', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query(`ALTER TABLE orders DROP COLUMN total;
      ALTER TABLE orders ADD COLUMN total int GENERATED ALWAYS AS (a + 2) VIRTUAL`);
      const after = await snapshotOf(connection);

      expect(askedBetween(before, after)).toEqual([]);
    });
  },
  { versions: 'every', from: 18 }
);

// A stored generated column exists on every major the gate supports, so this suite runs on each
describePostgres(
  'the questions of a stored generated column, from two snapshots',
  () => {
    test('asks for the values of a stored generated column dropped, as it holds them', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) STORED)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders DROP COLUMN total');
      const after = await snapshotOf(connection);

      expect(askedBetween(before, after)).toEqual([['value', 'total']]);
    });
  },
  { versions: 'every' }
);

// What the diff and the findings make of a partitioned table's drops, which the questions are read
// from, so the partitions a dropped column's count leaves out are the ones the change drops
describePostgres(
  'the questions of a column dropped from a partitioned table, from two snapshots',
  () => {
    test('leaves out of the column’s count a partition the change drops as a table, which has its own line', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE events (id int, kind text) PARTITION BY RANGE (id)');
      await sql.query('CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100)');
      await sql.query('CREATE TABLE events_b PARTITION OF events FOR VALUES FROM (100) TO (200)');
      const before = await snapshotOf(connection);

      await sql.query('DROP TABLE events_b');
      await sql.query('ALTER TABLE events DROP COLUMN kind');
      const after = await snapshotOf(connection);

      const asked = leftOutBetween(before, after);

      expect(asked).toContainEqual(['value', 'events', ['events_b']]);
      expect(asked).toContainEqual(['all', 'events_b', []]);
    });
  },
  { versions: 'every' }
);

// What a gate asks about a check, between two snapshots: each question's table, constraint, print
// and the columns it reads, in the findings' order
function checksBetween(before: Snapshot, after: Snapshot): [string, string, string, string[]][] {
  return questionsBetween(before, after).flatMap((question) =>
    question.counted === 'failing_check'
      ? [[question.table.name, question.constraint, question.expression, question.reads]]
      : []
  );
}

// Whether each check a gate asks about between two snapshots is `NO INHERIT`, in the findings'
// order
function noInheritBetween(before: Snapshot, after: Snapshot): boolean[] {
  return questionsBetween(before, after).flatMap((question) =>
    question.counted === 'failing_check' ? [question.noInherit] : []
  );
}

// The questions of a check, read from the replay's own print and the stored tree of the head's
// snapshot, on every major
describePostgres(
  'the questions of a check, from two snapshots',
  () => {
    test('asks for a check added, by the print the server made and the column it reads', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE products (id int, price int, stock int)');
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE products ADD CONSTRAINT price_positive CHECK (price > 0)');
      const after = await snapshotOf(connection);

      expect(checksBetween(before, after)).toEqual([
        ['products', 'price_positive', 'price > 0', ['price']]
      ]);
    });

    test('asks for a whole-row check, which reads every column, by the table’s own name', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE w (a int, b int)');
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE w ADD CONSTRAINT whole CHECK (w IS NOT NULL)');
      const after = await snapshotOf(connection);

      expect(checksBetween(before, after)).toEqual([['w', 'whole', 'w.* IS NOT NULL', ['a', 'b']]]);
    });

    test('asks for a check validated, and nothing of one added NOT VALID', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE products (id int, price int)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE products ADD CONSTRAINT price_positive CHECK (price > 0) NOT VALID'
      );
      const notValid = await snapshotOf(connection);
      await sql.query('ALTER TABLE products VALIDATE CONSTRAINT price_positive');
      const validated = await snapshotOf(connection);

      expect(checksBetween(before, notValid)).toEqual([]);
      expect(checksBetween(notValid, validated)).toEqual([
        ['products', 'price_positive', 'price > 0', ['price']]
      ]);
    });

    test('asks for the parent and the partitions of a check added to a partitioned table', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE events (id int, kind int) PARTITION BY RANGE (id)');
      await sql.query('CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100)');
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE events ADD CONSTRAINT kind_positive CHECK (kind > 0)');
      const after = await snapshotOf(connection);

      expect(checksBetween(before, after)).toEqual([
        ['events', 'kind_positive', 'kind > 0', ['kind']],
        ['events_a', 'kind_positive', 'kind > 0', ['kind']]
      ]);
    });

    test('asks for a check that calls a function, with the print and the function it refers to', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE FUNCTION public.positive(v int) RETURNS boolean
        LANGUAGE sql IMMUTABLE AS 'SELECT v > 0'`);
      await sql.query('CREATE TABLE products (id int, price int)');
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE products ADD CONSTRAINT price_positive CHECK (positive(price))');
      const after = await snapshotOf(connection);

      const [asked] = questionsBetween(before, after);

      expect(asked).toMatchObject({
        counted: 'failing_check',
        expression: 'public.positive(price)',
        reads: ['price']
      });

      expect(referencesBetween(before, after)).toContainEqual([
        'function',
        'public.positive(integer)'
      ]);
    });

    test('asks for the whole-row check of a partition under the partition’s own name', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE w (a int, b int) PARTITION BY RANGE (a)');
      await sql.query('CREATE TABLE w_1 PARTITION OF w FOR VALUES FROM (0) TO (100)');
      const before = await snapshotOf(connection);

      // The parent's own whole-row check cannot be made on a partition (its name is no column
      // there), so the check is the partition's alone
      await sql.query('ALTER TABLE w_1 ADD CONSTRAINT whole CHECK (w_1 IS NOT NULL)');
      const after = await snapshotOf(connection);

      expect(aliasedChecksBetween(before, after)).toEqual([
        ['w_1', 'w_1', 'w_1.* IS NOT NULL', ['a', 'b']]
      ]);
    });

    test('reads a NO INHERIT check as one of the table alone', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE products (id int, price int)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE products ADD CONSTRAINT price_positive CHECK (price > 0) NO INHERIT'
      );
      const after = await snapshotOf(connection);

      expect(noInheritBetween(before, after)).toEqual([true]);
    });
  },
  { versions: 'every' }
);

// What a gate asks about foreign keys between two snapshots: each question's table, the columns of
// its key, the table it points at, and for each column the referenced column, the operator by its
// schema and name and the two types, in the findings' order
function keysBetween(
  before: Snapshot,
  after: Snapshot
): [string, string[], string, [string, string, string | null, string | null][]][] {
  return questionsBetween(before, after).flatMap((question) => {
    if (!isForeignKeyQuestion(question)) return [];
    const { referenced } = question;
    return [
      [
        question.table.name,
        question.columns,
        referenced.table.name,
        referenced.added
          ? []
          : referenced.equalities.map(({ column, operator, referencedType, referencingType }) => [
              column,
              `${operator.schema}.${operator.name}`,
              referencedType,
              referencingType
            ])
      ]
    ];
  });
}

// The questions of a foreign key, read from the replay's own print of its equality and the head's
// snapshot, on every major
describePostgres(
  'the questions of a foreign key, from two snapshots',
  () => {
    test('asks for a key added, by the columns of both tables and the equality the server chose', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE customers (id int PRIMARY KEY)');
      await sql.query('CREATE TABLE orders (id int, customer_id int)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT orders_customer_fkey FOREIGN KEY (customer_id) REFERENCES customers (id)'
      );
      const after = await snapshotOf(connection);

      expect(keysBetween(before, after)).toEqual([
        ['orders', ['customer_id'], 'customers', [['id', 'pg_catalog.=', 'integer', 'integer']]]
      ]);
    });

    test.each([
      ['an integer to a bigint', 'bigint', 'int', ['bigint', 'integer']],
      ['varchar to text', 'text', 'varchar(10)', ['text', 'text']],
      [
        'char(n) to char(n), printed without its length',
        'char(3)',
        'char(3)',
        ['character', 'character']
      ]
    ])('says the types of a key of %s as the operator takes them', async (_, pk, fk, types) => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE customers (id ${pk} PRIMARY KEY)`);
      await sql.query(`CREATE TABLE orders (id int, customer_id ${fk})`);
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id)'
      );
      const after = await snapshotOf(connection);

      expect(keysBetween(before, after)).toEqual([
        [
          'orders',
          ['customer_id'],
          'customers',
          [['id', 'pg_catalog.=', types[0] ?? '', types[1] ?? '']]
        ]
      ]);
    });

    test('names the operator of an enum key, which has no type to cast to', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query("CREATE TYPE tier AS ENUM ('free', 'paid')");
      await sql.query('CREATE TABLE customers (id tier PRIMARY KEY)');
      await sql.query('CREATE TABLE orders (id int, customer_id tier)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id)'
      );
      const after = await snapshotOf(connection);

      expect(keysBetween(before, after)).toEqual([
        ['orders', ['customer_id'], 'customers', [['id', 'pg_catalog.=', null, null]]]
      ]);
    });

    test('asks for each column of a key of two, in the key’s order, with its match', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE customers (a int, b text, PRIMARY KEY (a, b))');
      await sql.query('CREATE TABLE orders (id int, x text, y int)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (y, x) REFERENCES customers (a, b) MATCH FULL'
      );
      const after = await snapshotOf(connection);

      expect(keysBetween(before, after)).toEqual([
        [
          'orders',
          ['y', 'x'],
          'customers',
          [
            ['a', 'pg_catalog.=', 'integer', 'integer'],
            ['b', 'pg_catalog.=', 'text', 'text']
          ]
        ]
      ]);
      expect(questionsBetween(before, after)).toMatchObject([{ match: 'full' }]);
    });

    test('asks for a key validated, and nothing of one added NOT VALID', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE customers (id int PRIMARY KEY)');
      await sql.query('CREATE TABLE orders (id int, customer_id int)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID'
      );
      const notValid = await snapshotOf(connection);
      await sql.query('ALTER TABLE orders VALIDATE CONSTRAINT k');
      const validated = await snapshotOf(connection);

      expect(keysBetween(before, notValid)).toEqual([]);
      expect(keysBetween(notValid, validated)).toEqual([
        ['orders', ['customer_id'], 'customers', [['id', 'pg_catalog.=', 'integer', 'integer']]]
      ]);
    });

    test('asks for the table and the column a key points at under the names the target has, as the change renames both', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE customers (id int PRIMARY KEY)');
      await sql.query('CREATE TABLE orders (id int, customer_id int)');
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE customers RENAME TO clients');
      await sql.query('ALTER TABLE clients RENAME COLUMN id TO ident');
      await sql.query('ALTER TABLE orders RENAME COLUMN customer_id TO client_id');
      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (client_id) REFERENCES clients (ident)'
      );
      const after = await snapshotOf(connection);

      expect(keysBetween(before, after)).toEqual([
        ['orders', ['customer_id'], 'customers', [['id', 'pg_catalog.=', 'integer', 'integer']]]
      ]);

      // The target is the database before the change: the names put back, the key not yet made,
      // and a row the key would refuse, which PostgreSQL's own ADD fails on
      await sql.query('ALTER TABLE orders DROP CONSTRAINT k');
      await sql.query('ALTER TABLE orders RENAME COLUMN client_id TO customer_id');
      await sql.query('ALTER TABLE clients RENAME COLUMN ident TO id');
      await sql.query('ALTER TABLE clients RENAME TO customers');
      await sql.query('INSERT INTO customers VALUES (1)');
      await sql.query('INSERT INTO orders VALUES (1, 1), (2, 9), (3, NULL)');

      // The key is the one finding that asks, after the findings of the renames
      const questions = questionsBetween(before, after);
      const counted = await countedOn(connection, questions);

      expect(counted.rows.get(questions[0]?.finding ?? -1)).toMatchObject({
        counted: 'orphan',
        count: 1,
        tableRows: 3
      });
      expect(
        await verdictOf(sql, [
          'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id)'
        ])
      ).toBe('23503');
    });

    test('counts the rows that have a key for a table the change adds', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE orders (id int, shop_id int)');
      const before = await snapshotOf(connection);

      await sql.query('CREATE TABLE shops (id int PRIMARY KEY)');
      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (shop_id) REFERENCES shops (id)'
      );
      const after = await snapshotOf(connection);

      expect(questionsBetween(before, after)).toMatchObject([
        {
          counted: 'orphan',
          columns: ['shop_id'],
          referenced: { added: true, table: { namespace: 'public', name: 'shops' } },
          unasked: null
        }
      ]);
    });

    test('asks for a key to a table of a schema the gate does not hold, by the head’s names', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA auth');
      await sql.query('CREATE TABLE auth.users (id int PRIMARY KEY)');
      await sql.query('CREATE TABLE orders (id int, user_id int)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (user_id) REFERENCES auth.users (id)'
      );
      const after = await snapshotOf(connection);

      expect(questionsBetween(before, after)).toMatchObject([
        {
          counted: 'orphan',
          columns: ['user_id'],
          referenced: { added: false, table: { namespace: 'auth', name: 'users' } },
          unasked: null
        }
      ]);
    });

    test('asks for the key of a partitioned table once, and for a key a partition holds of its own, as the diff tells them', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE customers (id int PRIMARY KEY)');
      await sql.query('CREATE TABLE orders (id int, customer_id int) PARTITION BY RANGE (id)');
      await sql.query('CREATE TABLE orders_a PARTITION OF orders FOR VALUES FROM (0) TO (100)');
      const before = await snapshotOf(connection);

      // The parent's key is cloned onto each partition, a clone no snapshot keeps as a constraint
      // of its own; the partition's own key is a constraint of its table
      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id)'
      );
      await sql.query(
        'ALTER TABLE orders_a ADD CONSTRAINT own FOREIGN KEY (customer_id) REFERENCES customers (id)'
      );
      const after = await snapshotOf(connection);

      expect(keysBetween(before, after).map(([table]) => table)).toEqual(['orders', 'orders_a']);
    });

    test('is counted against the same database as the rows its key would refuse, end to end', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE customers (id int PRIMARY KEY)');
      await sql.query('CREATE TABLE orders (id int, customer_id int)');
      await sql.query('INSERT INTO customers VALUES (1)');
      await sql.query('INSERT INTO orders VALUES (1, 1), (3, NULL)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id)'
      );
      const after = await snapshotOf(connection);

      // The target holds a row the key would refuse, as the database a migration runs on may: the
      // key's triggers are off for the insert
      await sql.query('ALTER TABLE orders DISABLE TRIGGER ALL');
      await sql.query('INSERT INTO orders VALUES (2, 9)');
      await sql.query('ALTER TABLE orders ENABLE TRIGGER ALL');

      const counted = await countedOn(connection, questionsBetween(before, after));

      expect(counted.rows.get(0)).toMatchObject({ counted: 'orphan', count: 1, tableRows: 3 });
      expect(counted.referenced.get(0)).toEqual({ table: 'public.customers', added: false });

      // The key made again on the rows the target holds is the verdict the count is held against
      expect(
        await verdictOf(sql, [
          'ALTER TABLE orders DROP CONSTRAINT k',
          'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (customer_id) REFERENCES customers (id)'
        ])
      ).toBe('23503');
    });

    test('counts a key over an enum column and an array column, each operator named as the snapshot names it, against the verdict', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query("CREATE TYPE tier AS ENUM ('free', 'paid')");
      await sql.query('CREATE TABLE customers (m tier, l int[], PRIMARY KEY (m, l))');
      await sql.query('CREATE TABLE orders (id int, m tier, l int[])');
      await sql.query("INSERT INTO customers VALUES ('free', '{1}'), ('paid', '{2,3}')");
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (m, l) REFERENCES customers (m, l)'
      );
      const after = await snapshotOf(connection);

      // Rows the key refuses and rows it passes: a key with a NULL passes, as MATCH SIMPLE says
      await sql.query('ALTER TABLE orders DISABLE TRIGGER ALL');
      await sql.query(`INSERT INTO orders VALUES (1, 'free', '{1}'), (2, 'paid', '{9}'),
        (3, 'free', '{4}'), (4, NULL, '{4}'), (5, 'paid', NULL)`);
      await sql.query('ALTER TABLE orders ENABLE TRIGGER ALL');

      const counted = await countedOn(connection, questionsBetween(before, after));

      // Both columns' operators take a pseudo-type on each side, which signatures cannot tell apart
      expect(counted.rows.get(0)).toMatchObject({ counted: 'orphan', count: 2, tableRows: 5 });
      expect(
        await verdictOf(sql, [
          'ALTER TABLE orders DROP CONSTRAINT k',
          'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (m, l) REFERENCES customers (m, l)'
        ])
      ).toBe('23503');
    });
  },
  { versions: 'every' }
);

// A key over a period exists from PostgreSQL 18, so this suite runs on 18 and later only
describePostgres(
  'the count of a foreign key over a period, from two snapshots',
  () => {
    test('is not counted, as PostgreSQL covers a row’s period by the referenced ranges where an overlap is no match', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE EXTENSION btree_gist');
      await sql.query(`CREATE TABLE rooms (id int, during daterange,
        PRIMARY KEY (id, during WITHOUT OVERLAPS))`);
      await sql.query('CREATE TABLE bookings (id int, room_id int, during daterange)');
      const before = await snapshotOf(connection);

      await sql.query(`ALTER TABLE bookings ADD CONSTRAINT bookings_room_fkey
        FOREIGN KEY (room_id, PERIOD during) REFERENCES rooms (id, PERIOD during)`);
      const after = await snapshotOf(connection);

      // The booking overlaps the room's range without being covered by it
      await sql.query('ALTER TABLE bookings DROP CONSTRAINT bookings_room_fkey');
      await sql.query(`INSERT INTO rooms VALUES (1, '[2026-01-01,2026-01-10)')`);
      await sql.query(`INSERT INTO bookings VALUES (1, 1, '[2026-01-05,2026-01-15)')`);
      const counted = await countedOn(connection, questionsBetween(before, after));

      expect(counted.rows.get(0)).toMatchObject({
        counted: 'orphan',
        count: null,
        notCounted: 'operator_class'
      });
      expect(plain(counted.problems.get(0) ?? [])).toBe(
        'bookings.bookings_room_fkey is over a period, whose ranges the gate does not compare'
      );

      // Counting the overlap as a match would give 0 where the migration fails
      expect(
        await verdictOf(sql, [
          `ALTER TABLE bookings ADD CONSTRAINT bookings_room_fkey
            FOREIGN KEY (room_id, PERIOD during) REFERENCES rooms (id, PERIOD during)`
        ])
      ).toBe('23503');
    });
  },
  { versions: 'every', from: 18 }
);

// The target's own types of a table the gate does not compare, held against the replay's
describePostgres(
  'the count of a foreign key to a table the gate does not compare, from two snapshots',
  () => {
    // The questions of a key to `auth.users (id)` made in a replay where the column has one type,
    // and the target, a database of its own where it has another, with its own `orders`
    async function keyOfUsers(replayType: string, targetType: string) {
      // The snapshots leave `auth` out, as a gate whose config lists no such schema reads them
      const withoutAuth = async (connection: DatabaseConnection): Promise<Snapshot> => {
        const snapshot = await snapshotOf(connection);
        return {
          ...snapshot,
          tables: snapshot.tables.filter(({ namespace }) => namespace !== 'auth')
        };
      };
      const replay = await freshDatabase();
      await replay.sql.query('CREATE SCHEMA auth');
      await replay.sql.query(`CREATE TABLE auth.users (id ${replayType} PRIMARY KEY)`);
      await replay.sql.query(`CREATE TABLE orders (id int, user_id ${replayType})`);
      const before = await withoutAuth(replay.connection);
      await replay.sql.query(
        'ALTER TABLE orders ADD CONSTRAINT k FOREIGN KEY (user_id) REFERENCES auth.users (id)'
      );
      const after = await withoutAuth(replay.connection);

      const target = await freshDatabase();
      await target.sql.query('CREATE SCHEMA auth');
      await target.sql.query(`CREATE TABLE auth.users (id ${targetType} PRIMARY KEY)`);
      await target.sql.query(`CREATE TABLE orders (id int, user_id ${targetType})`);
      return { questions: questionsBetween(before, after), target };
    }

    test('says not_same for a key column the target types otherwise than the replay, naming both', async () => {
      const { questions, target } = await keyOfUsers('text', 'uuid');

      const counted = await countedOn(target.connection, questions);

      expect(counted.rows.get(0)).toMatchObject({ count: null, notCounted: 'not_same' });
      expect(plain(counted.problems.get(0) ?? [])).toBe(
        'auth.users.id is uuid on production, text in the replay'
      );
    });

    test('counts a key column of the type the replay had, a varchar read as the text it compares as', async () => {
      const { questions, target } = await keyOfUsers('varchar(20)', 'text');
      await target.sql.query("INSERT INTO auth.users VALUES ('a')");
      await target.sql.query("INSERT INTO orders VALUES (1, 'a'), (2, 'z')");

      const counted = await countedOn(target.connection, questions);

      expect(counted.rows.get(0)).toMatchObject({ count: 1, tableRows: 2, notCounted: null });
    });
  },
  { versions: 'every' }
);

// A constraint's rule replaced under its name, as a test makes it: the tables it holds, the rule
// before and after (what follows `ADD CONSTRAINT <name>`), and the rows the target holds, which
// pass the rule before
interface Replacement {
  tables: string;
  table: string;
  name: string;
  before: string;
  after: string;
  rows: string;
}

// What replacing the rule does, as a gate sees it: the database with the rule before gives the
// first snapshot, the same with the rule after the second, and the target holds the rule before and
// the rows given. The question of the `constraint-replaced` finding (undefined when none is asked),
// its count as the gate makes it, and the SQLSTATE PostgreSQL gives the very statements a
// migration would run
async function replacedBy(replacement: Replacement) {
  const { tables, table, name, before, after, rows } = replacement;
  const { connection, sql } = await freshDatabase();
  const drop = `ALTER TABLE ${table} DROP CONSTRAINT ${name}`;
  const swap = [drop, `ALTER TABLE ${table} ADD CONSTRAINT ${name} ${after}`];

  // 1. The replay with the rule before, then with the rule after
  await sql.query(tables);
  await sql.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} ${before}`);
  const first = await snapshotOf(connection);
  for (const statement of swap) await sql.query(statement);
  const second = await snapshotOf(connection);

  // 2. The target: the rule before, and the rows
  await sql.query(drop);
  await sql.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} ${before}`);
  await sql.query(rows);

  // 3. The finding of the replacement, its question and its count, then the migration's verdict
  const changes = diffSnapshots(first, second, { sameDatabase: true });
  const findings = findingsOf(changes);
  const questions = questionsOf({ findings, changes, deployed: first, head: second });
  const question = questions.find(
    ({ finding }) => findings[finding]?.code === 'constraint-replaced'
  );
  const counted = await countedOn(connection, questions);
  return {
    codes: findings.map(({ code }) => code),
    question,
    counted: question === undefined ? undefined : counted.rows.get(question.finding),
    verdict: await verdictOf(sql, swap)
  };
}

// What a rule replaced is counted as on each major, each count held against PostgreSQL's own
// verdict: a count above 0 fails the statements, 0 passes them
describePostgres(
  'the count of a constraint replaced, from two snapshots and the target’s rows',
  () => {
    test('counts the rows a check replaced by a stricter one would refuse, against the verdict', async () => {
      const replaced = await replacedBy({
        tables: 'CREATE TABLE products (id int, price int)',
        table: 'products',
        name: 'price_ok',
        before: 'CHECK (price >= 0)',
        after: 'CHECK (price > 0)',
        rows: 'INSERT INTO products VALUES (1, 5), (2, 0), (3, 0), (4, NULL)'
      });

      expect(replaced.codes).toEqual(['constraint-replaced']);
      expect(replaced.counted).toMatchObject({ counted: 'failing_check', count: 2, tableRows: 4 });
      expect(replaced.verdict).toBe('23514');
    });

    test('counts none for a check replaced by one the rows pass, which the statements pass', async () => {
      const replaced = await replacedBy({
        tables: 'CREATE TABLE products (id int, price int)',
        table: 'products',
        name: 'price_ok',
        before: 'CHECK (price >= 0)',
        after: 'CHECK (price > 0)',
        rows: 'INSERT INTO products VALUES (1, 5), (2, 7)'
      });

      expect(replaced.counted).toMatchObject({ counted: 'failing_check', count: 0, tableRows: 2 });
      expect(replaced.verdict).toBeNull();
    });

    test('counts the rows a foreign key replaced by one to another table would refuse, against the verdict', async () => {
      const replaced = await replacedBy({
        tables: `CREATE TABLE customers (id int PRIMARY KEY);
          CREATE TABLE regions (id int PRIMARY KEY);
          CREATE TABLE orders (id int, customer_id int);
          INSERT INTO customers VALUES (1), (2);
          INSERT INTO regions VALUES (1)`,
        table: 'orders',
        name: 'orders_fkey',
        before: 'FOREIGN KEY (customer_id) REFERENCES customers (id)',
        after: 'FOREIGN KEY (customer_id) REFERENCES regions (id)',
        rows: 'INSERT INTO orders VALUES (1, 1), (2, 2), (3, NULL)'
      });

      expect(replaced.codes).toEqual(['constraint-replaced']);
      expect(replaced.counted).toMatchObject({ counted: 'orphan', count: 1, tableRows: 3 });
      expect(replaced.verdict).toBe('23503');
    });

    test('counts the rows a unique key replaced by one over other columns would refuse, against the verdict', async () => {
      const replaced = await replacedBy({
        tables: 'CREATE TABLE accounts (id int, email text, region text)',
        table: 'accounts',
        name: 'accounts_key',
        before: 'UNIQUE (id)',
        after: 'UNIQUE (region)',
        rows: "INSERT INTO accounts VALUES (1, 'a', 'eu'), (2, 'b', 'eu'), (3, 'c', 'us')"
      });

      expect(replaced.codes).toEqual(['constraint-replaced']);
      expect(replaced.counted).toMatchObject({ counted: 'duplicate', count: 2, tableRows: 3 });
      expect(replaced.verdict).toBe('23505');
    });

    test('counts the rows a primary key replaced by one over other columns would refuse, against the verdict', async () => {
      const replaced = await replacedBy({
        tables: 'CREATE TABLE accounts (id int NOT NULL, region text NOT NULL)',
        table: 'accounts',
        name: 'accounts_pkey',
        before: 'PRIMARY KEY (id)',
        after: 'PRIMARY KEY (region)',
        rows: "INSERT INTO accounts VALUES (1, 'eu'), (2, 'eu'), (3, 'us')"
      });

      expect(replaced.codes).toEqual(['constraint-replaced']);
      expect(replaced.counted).toMatchObject({ counted: 'duplicate', count: 2, tableRows: 3 });
      expect(replaced.verdict).toBe('23505');
    });

    test('asks, and counts none, of a foreign key replaced by only another ON DELETE action', async () => {
      const replaced = await replacedBy({
        tables: `CREATE TABLE customers (id int PRIMARY KEY);
          CREATE TABLE orders (id int, customer_id int);
          INSERT INTO customers VALUES (1), (2)`,
        table: 'orders',
        name: 'orders_fkey',
        before: 'FOREIGN KEY (customer_id) REFERENCES customers (id)',
        after: 'FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE',
        rows: 'INSERT INTO orders VALUES (1, 1), (2, 2), (3, NULL)'
      });

      expect(replaced.codes).toEqual(['constraint-replaced']);
      expect(replaced.question?.finding).toBe(0);
      expect(replaced.counted).toMatchObject({ counted: 'orphan', count: 0, tableRows: 3 });
      expect(replaced.verdict).toBeNull();
    });

    test('reads the head’s index of a unique key replaced by only NULLS NOT DISTINCT', async () => {
      const replaced = await replacedBy({
        tables: 'CREATE TABLE accounts (id int, region text)',
        table: 'accounts',
        name: 'accounts_key',
        before: 'UNIQUE (region)',
        after: 'UNIQUE NULLS NOT DISTINCT (region)',
        rows: "INSERT INTO accounts VALUES (1, NULL), (2, NULL), (3, 'us')"
      });

      expect(replaced.codes).toEqual(['constraint-replaced']);
      expect(replaced.counted).toMatchObject({ counted: 'duplicate', count: 2, tableRows: 3 });
      expect(replaced.verdict).toBe('23505');
    });

    test('counts the orphans of a NOT VALID foreign key replaced by a validated one over the same columns', async () => {
      const replaced = await replacedBy({
        tables: `CREATE TABLE customers (id int PRIMARY KEY);
          CREATE TABLE orders (id int, customer_id int);
          INSERT INTO customers VALUES (1)`,
        table: 'orders',
        name: 'orders_fkey',
        before: 'FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID',
        after: 'FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE',
        // A NOT VALID key still checks the rows it is added before, so the orphans go in with it off
        rows: `ALTER TABLE orders DROP CONSTRAINT orders_fkey;
          INSERT INTO orders VALUES (1, 1), (2, 9), (3, 8);
          ALTER TABLE orders ADD CONSTRAINT orders_fkey FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID`
      });

      expect(replaced.codes).toEqual(['constraint-replaced']);
      expect(replaced.counted).toMatchObject({ counted: 'orphan', count: 2, tableRows: 3 });
      expect(replaced.verdict).toBe('23503');
    });

    test('asks nothing of a check replaced by one that is NOT VALID, which checks no row', async () => {
      const replaced = await replacedBy({
        tables: 'CREATE TABLE products (id int, price int)',
        table: 'products',
        name: 'price_ok',
        before: 'CHECK (price >= 0)',
        after: 'CHECK (price > 0) NOT VALID',
        rows: 'INSERT INTO products VALUES (1, 0)'
      });

      expect(replaced.codes).toEqual(['constraint-replaced']);
      expect(replaced.question).toBeUndefined();
      expect(replaced.verdict).toBeNull();
    });
  },
  { versions: 'every' }
);
