// `questionsOf` over two real snapshots of a generated column (as of 2026-12-12): a VIRTUAL one
// (PostgreSQL 18, so on 18 only) stores nothing, so dropping it, or dropping it and adding it
// again, asks the target nothing, while a STORED one holds values and is asked about like any
// other column, on every major; and, as of 2026-12-12, of a check: its print, the columns it reads
// and what it refers to (a function), a whole-row check of a partition, `NO INHERIT`, NOT VALID

import { expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { diffSnapshots } from '../diff/compare.ts';
import { findingsOf } from '../findings/rules.ts';
import type { Snapshot } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { isCheckQuestion, isDropQuestion } from './question-guards.ts';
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
