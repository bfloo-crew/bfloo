// What `findingsOf` says of two real snapshots of a constraint added or turned NOT ENFORCED and
// enforced again, read from PostgreSQL 18 and compared (as of 2026-11-26): a check added NOT
// ENFORCED is the note `constraint-added-not-enforced` and never also `constraint-added`, a foreign
// key turned NOT ENFORCED is the note `constraint-not-enforced`, and one enforced again is the
// warning `constraint-enforced`. What PostgreSQL does with each, and its locks, is in
// `snapshot/postgres-18.integration.spec.ts`

import { expect, test } from 'bun:test';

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

// The code and constraint of each finding of the diff between two snapshots of one database
function findingsBetween(before: Snapshot, after: Snapshot): [string, string | null][] {
  const changes = diffSnapshots(before, after, { sameDatabase: true });
  return findingsOf(changes).map((found) => [
    found.code,
    'constraint' in found ? found.constraint : null
  ]);
}

// NOT ENFORCED exists from PostgreSQL 18, so the suite runs on 18 and later only
describePostgres(
  'the findings of a constraint NOT ENFORCED, from two snapshots',
  () => {
    test('tells a check added NOT ENFORCED as a note, and not also as an added check', async () => {
      const { connection, sql } = await freshDatabase();
      // A table that holds a row the check would refuse, so it could not be added enforced
      await sql.query(`CREATE TABLE orders (id int, total int);
      INSERT INTO orders VALUES (1, -5)`);
      const before = await snapshotOf(connection);

      // The check added without checking any row
      await sql.query('ALTER TABLE orders ADD CONSTRAINT positive CHECK (total > 0) NOT ENFORCED');
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([
        ['constraint-added-not-enforced', 'positive']
      ]);
    });

    test('tells a foreign key added NOT ENFORCED, even over a column added with it, as a note', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE teams (id int PRIMARY KEY);
      CREATE TABLE orders (id int)`);
      const before = await snapshotOf(connection);

      // The column and its key together: a NOT VALID key over it would be no finding, but a NOT
      // ENFORCED one checks no new row either
      await sql.query(`ALTER TABLE orders ADD COLUMN team_id int,
        ADD CONSTRAINT orders_team_fk FOREIGN KEY (team_id) REFERENCES teams (id) NOT ENFORCED`);
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([
        ['constraint-added-not-enforced', 'orders_team_fk']
      ]);
    });

    test('tells a foreign key turned NOT ENFORCED as a note, and enforced again as a warning', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE teams (id int PRIMARY KEY);
      CREATE TABLE orders (id int, team_id int,
        CONSTRAINT orders_team_fk FOREIGN KEY (team_id) REFERENCES teams (id))`);
      const enforced = await snapshotOf(connection);

      // The key turned off
      await sql.query('ALTER TABLE orders ALTER CONSTRAINT orders_team_fk NOT ENFORCED');
      const off = await snapshotOf(connection);

      // The key turned on again: PostgreSQL checks every row, and it holds
      await sql.query('ALTER TABLE orders ALTER CONSTRAINT orders_team_fk ENFORCED');
      const on = await snapshotOf(connection);

      expect(findingsBetween(enforced, off)).toEqual([
        ['constraint-not-enforced', 'orders_team_fk']
      ]);
      expect(findingsBetween(off, on)).toEqual([['constraint-enforced', 'orders_team_fk']]);
    });

    test('tells a foreign key that was NOT VALID and is turned NOT ENFORCED as a note', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE teams (id int PRIMARY KEY);
      CREATE TABLE orders (id int, team_id int);
      ALTER TABLE orders ADD CONSTRAINT orders_team_fk
        FOREIGN KEY (team_id) REFERENCES teams (id) NOT VALID`);
      const before = await snapshotOf(connection);

      await sql.query('ALTER TABLE orders ALTER CONSTRAINT orders_team_fk NOT ENFORCED');
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([
        ['constraint-not-enforced', 'orders_team_fk']
      ]);
    });

    test('tells a check dropped and made again enforced as a warning, one made NOT ENFORCED as a note', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, total int);
      ALTER TABLE orders ADD CONSTRAINT positive CHECK (total > 0)`);
      const enforced = await snapshotOf(connection);

      // A check cannot be turned off in place, so it is made again NOT ENFORCED
      await sql.query(`ALTER TABLE orders DROP CONSTRAINT positive;
      ALTER TABLE orders ADD CONSTRAINT positive CHECK (total > 0) NOT ENFORCED`);
      const off = await snapshotOf(connection);

      // And made again enforced
      await sql.query(`ALTER TABLE orders DROP CONSTRAINT positive;
      ALTER TABLE orders ADD CONSTRAINT positive CHECK (total > 0)`);
      const on = await snapshotOf(connection);

      expect(findingsBetween(enforced, off)).toEqual([['constraint-not-enforced', 'positive']]);
      expect(findingsBetween(off, on)).toEqual([['constraint-enforced', 'positive']]);
    });

    test('tells a check NOT ENFORCED dropped and made again NOT ENFORCED as no finding', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE orders (id int, total int,
        CONSTRAINT positive CHECK (total > 0) NOT ENFORCED)`);
      const before = await snapshotOf(connection);

      // The same rule under the same name, made again in the same state
      await sql.query(`ALTER TABLE orders DROP CONSTRAINT positive;
      ALTER TABLE orders ADD CONSTRAINT positive CHECK (total > 0) NOT ENFORCED`);
      const after = await snapshotOf(connection);

      expect(findingsBetween(before, after)).toEqual([]);
    });
  },
  { versions: 'every', from: 18 }
);
