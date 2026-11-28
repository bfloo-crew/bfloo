// What `findingsOf` says of two real snapshots of a NOT NULL added NOT VALID and validated later,
// read from PostgreSQL 18 and compared (as of 2026-11-25): the first is the note
// `not-null-added-not-valid` and never also the danger `not-null-added`, a plain SET NOT NULL stays
// the danger, and a validation is the warning `not-null-validated`. What PostgreSQL does with each
// statement is `snapshot/postgres-18.integration.spec.ts`'s

import { describe, expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { diffSnapshots } from '../diff/compare.ts';
import type { Snapshot } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { findingsOf } from './rules.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// The code and column of each finding of the diff between two snapshots of one database
function findingsBetween(before: Snapshot, after: Snapshot): [string, string | null][] {
  const changes = diffSnapshots(before, after, { sameDatabase: true });
  return findingsOf(changes).map((found) => [found.code, 'column' in found ? found.column : null]);
}

// The NOT NULL forms exist from PostgreSQL 18, so the suite runs on 18 and later only
describePostgres(
  'the findings of a NOT NULL added NOT VALID, from two snapshots',
  () => {
    test('tells a NOT NULL added NOT VALID as a note, and not also as the danger', async () => {
      const { connection, sql } = await freshDatabase();
      // A table whose column holds NULL, so the NOT NULL could not be added validated
      await sql.query(`CREATE TABLE orders (id int, total int);
      INSERT INTO orders VALUES (1, NULL)`);
      const before = await snapshotOf(connection);

      // The column's NOT NULL added without checking the row that holds NULL
      await sql.query('ALTER TABLE orders ADD CONSTRAINT orders_total_nn NOT NULL total NOT VALID');
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([['not-null-added-not-valid', 'total']]);
    });

    test('tells a later VALIDATE CONSTRAINT as a warning', async () => {
      const { connection, sql } = await freshDatabase();
      // The column's NOT NULL added NOT VALID before the first snapshot
      await sql.query(`CREATE TABLE orders (id int, total int);
      INSERT INTO orders VALUES (1, NULL);
      ALTER TABLE orders ADD CONSTRAINT orders_total_nn NOT NULL total NOT VALID`);
      const before = await snapshotOf(connection);

      // The NULL filled, then the constraint validated
      await sql.query(`UPDATE orders SET total = 0 WHERE total IS NULL;
      ALTER TABLE orders VALIDATE CONSTRAINT orders_total_nn`);
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([['not-null-validated', 'total']]);
    });

    test('tells a SET NOT NULL that validates a NOT VALID one as the same warning', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, total int);
      INSERT INTO orders VALUES (1, 5);
      ALTER TABLE orders ADD CONSTRAINT orders_total_nn NOT NULL total NOT VALID`);
      const before = await snapshotOf(connection);

      // The snapshots cannot tell this from VALIDATE CONSTRAINT
      await sql.query('ALTER TABLE orders ALTER COLUMN total SET NOT NULL');
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([['not-null-validated', 'total']]);
    });

    test('tells a plain SET NOT NULL as the danger it is', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, total int);
      INSERT INTO orders VALUES (1, 5)`);
      const before = await snapshotOf(connection);

      // The NOT NULL added validated: every row is checked
      await sql.query('ALTER TABLE orders ALTER COLUMN total SET NOT NULL');
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([['not-null-added', 'total']]);
    });

    test('tells a column added with its NOT NULL NOT VALID in one statement as the note', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int);
      INSERT INTO orders VALUES (1)`);
      const before = await snapshotOf(connection);

      // The column and its NOT NULL NOT VALID, with nothing to fill the row already there
      await sql.query(`ALTER TABLE orders ADD COLUMN total int,
        ADD CONSTRAINT orders_total_nn NOT NULL total NOT VALID`);
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([['not-null-added-not-valid', 'total']]);
    });

    describe('a NOT NULL that stays as it is', () => {
      test('is no finding while it stays NOT VALID', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE orders (id int, total int);
        ALTER TABLE orders ADD CONSTRAINT orders_total_nn NOT NULL total NOT VALID`);
        const before = await snapshotOf(connection);

        // A column added beside it, which changes nothing of the NOT NULL
        await sql.query('ALTER TABLE orders ADD COLUMN note text');
        const after = await snapshotOf(connection);

        expect(findingsBetween(before, after)).toEqual([]);
      });
    });
  },
  { versions: 'every', from: 18 }
);
