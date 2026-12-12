// `questionsOf` over two real snapshots of a generated column (as of 2026-12-12): a VIRTUAL one
// (PostgreSQL 18, so on 18 only) stores nothing, so dropping it, or dropping it and adding it
// again, asks the target nothing, while a STORED one holds values and is asked about like any
// other column, on every major

import { expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { diffSnapshots } from '../diff/compare.ts';
import { findingsOf } from '../findings/rules.ts';
import type { Snapshot } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { isDropQuestion } from './question-guards.ts';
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
