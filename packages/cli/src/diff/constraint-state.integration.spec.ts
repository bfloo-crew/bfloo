// `diffSnapshots` across two real databases whose foreign key differs only by its state, read from
// PostgreSQL and compared as two databases are (as of 2026-11-27): PostgreSQL prints the state
// inside the definition (` NOT ENFORCED`, ` NOT VALID` at its end), and the diff tells it once,
// by `enforced` or `validated`, never also as `definition`

import { expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import type { Snapshot } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { diffSnapshots } from './compare.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// The printed definition of the foreign key `orders_team_fk` in a snapshot, or the test fails
function keyDefinitionOf(snapshot: Snapshot): string {
  const table = snapshot.tables.find((candidate) => candidate.name === 'orders');
  const key = table?.constraints.find((candidate) => candidate.name === 'orders_team_fk');
  if (key === undefined) throw new Error('the snapshot holds no orders_team_fk');
  return key.definition;
}

// Two databases that hold the same two tables, and the foreign key `orders_team_fk` made with the
// words after `REFERENCES teams (id)`: the first as the first database has it, the second as the
// second does. Returns the key's printed definition in each, and the fields each change of the diff
// between them lists, in order
async function compareKeys(
  first: string,
  second: string
): Promise<{ definitions: [string, string]; fields: string[][] }> {
  const tables = `CREATE TABLE teams (id int PRIMARY KEY);
    CREATE TABLE orders (id int, team_id int)`;
  const key = (words: string) =>
    `ALTER TABLE orders ADD CONSTRAINT orders_team_fk
      FOREIGN KEY (team_id) REFERENCES teams (id) ${words}`;

  // 1. Each database with the tables and its key
  const one = await freshDatabase();
  await one.sql.query(`${tables};${key(first)}`);
  const other = await freshDatabase();
  await other.sql.query(`${tables};${key(second)}`);

  // 2. The two snapshots, compared as two databases
  const before = await snapshotOf(one.connection);
  const after = await snapshotOf(other.connection);
  const changes = diffSnapshots(before, after, { sameDatabase: false });

  // 3. The key's definitions, and the fields of each constraint change
  return {
    definitions: [keyDefinitionOf(before), keyDefinitionOf(after)],
    fields: changes.map((change) => (change.type === 'constraint-changed' ? change.fields : []))
  };
}

// NOT ENFORCED exists from PostgreSQL 18, so the suite runs on 18 and later only
describePostgres(
  'the diff of a foreign key NOT ENFORCED on one of two databases',
  () => {
    test('lists only enforced', async () => {
      const added = await compareKeys('', 'NOT ENFORCED');
      const removed = await compareKeys('NOT ENFORCED', '');

      // PostgreSQL prints the state on the side that has it, so the guard is exercised
      expect(added.definitions[1]).toEndWith(' NOT ENFORCED');
      expect(removed.definitions[0]).toEndWith(' NOT ENFORCED');
      expect(added.fields).toEqual([['enforced']]);
      expect(removed.fields).toEqual([['enforced']]);
    });
  },
  { versions: 'every', from: 18 }
);

// NOT VALID exists on every supported major
describePostgres(
  'the diff of a foreign key NOT VALID on one of two databases',
  () => {
    test('lists only validated', async () => {
      const added = await compareKeys('', 'NOT VALID');
      const removed = await compareKeys('NOT VALID', '');

      // PostgreSQL prints the state on the side that has it, so the guard is exercised
      expect(added.definitions[1]).toEndWith(' NOT VALID');
      expect(removed.definitions[0]).toEndWith(' NOT VALID');
      expect(added.fields).toEqual([['validated']]);
      expect(removed.fields).toEqual([['validated']]);
    });
  },
  { versions: 'every' }
);
