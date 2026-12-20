// What `findingsOf` says of two real snapshots of a generated column, read from PostgreSQL and
// compared (as of 2026-11-26). A VIRTUAL one (PostgreSQL 18) stores nothing, so it is told as it
// is: dropped is a warning and not a danger, dropped and added again the same is a note, a changed
// expression is `generated-changed`, a type change loses nothing and rewrites nothing, and one
// that narrows is a warning for the reads that fail afterwards. A generated column of either kind
// added NOT NULL is `not-null-added`, on every major, as its expression fills nothing. What
// PostgreSQL does with each statement is told in `snapshot/postgres-18.integration.spec.ts`.

import { describe, expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { changesAcross } from '../diff/across.fixtures.ts';
import { diffSnapshots } from '../diff/compare.ts';
import type { Snapshot } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { findingsOf } from './rules.ts';
import type { Finding } from './types.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// The findings of the diff between two snapshots of one database
function findingsBetween(before: Snapshot, after: Snapshot): Finding[] {
  return findingsOf(diffSnapshots(before, after, { sameDatabase: true }));
}

// The code, severity and column of each finding of the diff between two snapshots of one database
function toldBetween(before: Snapshot, after: Snapshot): [string, string, string | null][] {
  return findingsBetween(before, after).map((found) => [
    found.code,
    found.severity,
    'column' in found ? found.column : null
  ]);
}

// A virtual column exists from PostgreSQL 18, so this suite runs on 18 and later only
describePostgres(
  'the findings of a virtual generated column, from two snapshots',
  () => {
    test('tells a virtual column dropped as a warning, not a danger: it stores no data', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders DROP COLUMN total');
      const after = await snapshotOf(connection);

      expect(toldBetween(before, after)).toEqual([['column-dropped', 'warning', 'total']]);
    });

    test('tells a virtual column dropped and added again the same as a note', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query(`ALTER TABLE orders DROP COLUMN total;
      ALTER TABLE orders ADD COLUMN total int GENERATED ALWAYS AS (a + 1) VIRTUAL`);
      const after = await snapshotOf(connection);

      expect(toldBetween(before, after)).toEqual([['column-replaced', 'note', 'total']]);
    });

    test('tells a virtual column dropped and added again with another expression as a warning', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query(`ALTER TABLE orders DROP COLUMN total;
      ALTER TABLE orders ADD COLUMN total int GENERATED ALWAYS AS (a + 2) VIRTUAL`);
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['column-replaced', 'warning', 'total']]);
      expect(found?.facts).toMatchObject({
        virtual: true,
        afterVirtual: true,
        beforeExpression: '(a + 1)',
        afterExpression: '(a + 2)'
      });
    });

    test('tells a virtual column dropped and added again as a stored one as a warning', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query(`ALTER TABLE orders DROP COLUMN total;
      ALTER TABLE orders ADD COLUMN total int GENERATED ALWAYS AS (a + 1) STORED`);
      const after = await snapshotOf(connection);

      expect(toldBetween(before, after)).toEqual([['column-replaced', 'warning', 'total']]);
    });

    test('tells a stored column dropped and added again as a danger, as before', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) STORED)`);
      const before = await snapshotOf(connection);

      await sql.query(`ALTER TABLE orders DROP COLUMN total;
      ALTER TABLE orders ADD COLUMN total int GENERATED ALWAYS AS (a + 1) VIRTUAL`);
      const after = await snapshotOf(connection);

      expect(toldBetween(before, after)).toEqual([['column-replaced', 'danger', 'total']]);
    });

    test('tells SET EXPRESSION on a virtual column as the note generated-changed', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders ALTER COLUMN total SET EXPRESSION AS (a * 2)');
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['generated-changed', 'note', 'total']]);
      expect(found?.facts).toEqual({ before: '(a + 1)', after: '(a * 2)', notNull: false });
    });

    test('tells SET EXPRESSION on a virtual column that is NOT NULL as a warning', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL NOT NULL)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders ALTER COLUMN total SET EXPRESSION AS (a * 2)');
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['generated-changed', 'warning', 'total']]);
      expect(found?.facts).toMatchObject({ notNull: true });
    });

    test('tells a narrowing type change of a virtual column as a warning that a read can fail', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders ALTER COLUMN total TYPE smallint');
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['type-changed', 'warning', 'total']]);
      expect(found?.facts).toEqual({
        before: 'integer',
        after: 'smallint',
        beforeOver: null,
        afterOver: null,
        rewrites: false,
        canLoseData: false,
        virtual: true,
        readsCanFail: true,
        notNull: false
      });
    });

    test('tells a virtual column whose type differs between two databases, text to integer, as a warning that a read can fail', async () => {
      // PostgreSQL refuses this change in one database (42804, and USING is refused for a
      // generated column), so only two databases can differ so
      const withText = await freshDatabase();
      await withText.sql.query(`CREATE TABLE orders (id int, a int,
        total text GENERATED ALWAYS AS (a::text) VIRTUAL)`);
      const before = await snapshotOf(withText.connection);
      const withInteger = await freshDatabase();
      await withInteger.sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a) VIRTUAL)`);
      const after = await snapshotOf(withInteger.connection);

      const found = findingsOf(changesAcross(before, after)).find(
        (one) => one.code === 'type-changed'
      );

      expect(found?.severity).toBe('warning');
      expect(found?.facts).toEqual({
        before: 'text',
        after: 'integer',
        beforeOver: null,
        afterOver: null,
        rewrites: false,
        canLoseData: false,
        virtual: true,
        readsCanFail: true,
        notNull: false
      });
    });

    test('tells a widening type change of a virtual column as a note', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders ALTER COLUMN total TYPE bigint');
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['type-changed', 'note', 'total']]);
      expect(found?.facts).toMatchObject({ virtual: true, readsCanFail: false });
    });

    test('tells a virtual column added NOT NULL as not-null-added, naming its expression', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE orders (id int, a int)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD COLUMN total int GENERATED ALWAYS AS (a + 1) VIRTUAL NOT NULL'
      );
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['not-null-added', 'danger', 'total']]);
      expect(found?.facts).toEqual({ expression: '(a + 1)' });
    });

    test('tells SET NOT NULL on a virtual column as not-null-added, naming its expression', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders ALTER COLUMN total SET NOT NULL');
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['not-null-added', 'danger', 'total']]);
      expect(found?.facts).toEqual({ expression: '(a + 1)' });
    });

    describe('with a NOT NULL added NOT VALID', () => {
      test('tells a virtual column given NOT NULL NOT VALID as a note that names its expression', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE orders (id int, a int,
          total int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
        const before = await snapshotOf(connection);

        await sql.query(
          'ALTER TABLE orders ADD CONSTRAINT orders_total_nn NOT NULL total NOT VALID'
        );
        const after = await snapshotOf(connection);

        const [found] = findingsBetween(before, after);

        expect(toldBetween(before, after)).toEqual([['not-null-added-not-valid', 'note', 'total']]);
        expect(found?.facts).toEqual({ expression: '(a + 1)' });
      });
    });
  },
  { versions: 'every', from: 18 }
);

// A stored generated column exists on every major, and so does what its NOT NULL does
describePostgres(
  'the findings of a stored generated column added NOT NULL, from two snapshots',
  () => {
    test('tells a stored column added NOT NULL as not-null-added, naming its expression', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE orders (id int, a int)');
      const before = await snapshotOf(connection);

      await sql.query(
        'ALTER TABLE orders ADD COLUMN total int GENERATED ALWAYS AS (a + 1) STORED NOT NULL'
      );
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['not-null-added', 'danger', 'total']]);
      expect(found?.facts).toEqual({ expression: '(a + 1)' });
    });

    test('tells SET NOT NULL on a stored column as not-null-added, naming its expression', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) STORED)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders ALTER COLUMN total SET NOT NULL');
      const after = await snapshotOf(connection);

      const [found] = findingsBetween(before, after);

      expect(toldBetween(before, after)).toEqual([['not-null-added', 'danger', 'total']]);
      expect(found?.facts).toEqual({ expression: '(a + 1)' });
    });

    test('tells a stored column dropped as a danger, as a column that holds data', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, a int,
        total int GENERATED ALWAYS AS (a + 1) STORED)`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders DROP COLUMN total');
      const after = await snapshotOf(connection);

      expect(toldBetween(before, after)).toEqual([['column-dropped', 'danger', 'total']]);
    });
  },
  { versions: 'every' }
);
