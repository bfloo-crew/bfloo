// What `findingsOf` says of two real snapshots of partitioned tables changed, on every PostgreSQL
// major: a change made on a partitioned table is told once, with its partitions listed, while what a
// partition says on its own stays its own (as of 2026-12-18)

import { expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { diffSnapshots } from '../diff/compare.ts';
import { steadyParentOf } from '../diff/partition-parents.ts';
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

// The findings of the diff between two snapshots of one database, with partitions folded as the
// pipeline does
function findingsBetween(before: Snapshot, after: Snapshot): Finding[] {
  const changes = diffSnapshots(before, after, { sameDatabase: true });
  return findingsOf(
    changes,
    () => false,
    (table) => steadyParentOf(before, after, table)
  );
}

// What each finding is, in a line: its code, table, column, constraint or index, and the
// partitions folded into it
function summary(findings: Finding[]): [string, string, string, string[]][] {
  return findings.map((found) => {
    if ('enumType' in found) return [found.code, found.enumType.name, '', []];
    const object =
      'constraint' in found ? found.constraint : 'index' in found ? found.index : found.column;
    return [
      found.code,
      found.table.name,
      object ?? '',
      found.partitions.map((partition) => partition.name)
    ];
  });
}

// The tables before the change: a tree of partitions under `events`, `orders` with four leaves and a
// table with a child that inherits, which is no partition
const TABLES = `
  CREATE TABLE events (id int, d date NOT NULL, k text NOT NULL) PARTITION BY RANGE (d);
  CREATE TABLE events_2026 PARTITION OF events
    FOR VALUES FROM ('2026-01-01') TO ('2027-01-01') PARTITION BY LIST (k);
  CREATE TABLE events_2026_a PARTITION OF events_2026 FOR VALUES IN ('a');
  CREATE TABLE events_2026_b PARTITION OF events_2026 FOR VALUES IN ('b');
  CREATE TABLE events_2027 PARTITION OF events FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');
  CREATE TABLE events_2028 PARTITION OF events FOR VALUES FROM ('2028-01-01') TO ('2029-01-01');

  CREATE TABLE orders (id int, region text NOT NULL, payload text, note text, qty integer, extra text)
    PARTITION BY LIST (region);
  CREATE TABLE orders_eu PARTITION OF orders FOR VALUES IN ('eu');
  CREATE TABLE orders_us PARTITION OF orders FOR VALUES IN ('us');
  CREATE TABLE orders_asia PARTITION OF orders FOR VALUES IN ('asia');
  CREATE TABLE orders_old PARTITION OF orders FOR VALUES IN ('old');

  CREATE TABLE logs (a int, b int);
  CREATE TABLE logs_child (b int) INHERITS (logs)`;

describePostgres(
  'the findings of a partitioned table changed, from two snapshots',
  () => {
    test('tells a change of a partitioned table once, and what a partition says of its own apart', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(TABLES);
      const before = await snapshotOf(connection);

      // Changes made on the partitioned tables, each PostgreSQL makes on every partition; two of a
      // partition's own; a partition dropped alone; a table with a child that inherits
      await sql.query(`DROP TABLE events;
        ALTER TABLE orders DROP COLUMN payload;
        ALTER TABLE orders ALTER COLUMN note SET NOT NULL;
        ALTER TABLE orders ADD CONSTRAINT orders_qty_positive CHECK (qty > 0);
        ALTER TABLE orders ALTER COLUMN qty TYPE smallint;
        ALTER TABLE orders_eu ALTER COLUMN extra SET NOT NULL;
        ALTER TABLE orders_eu ADD CONSTRAINT eu_only CHECK (id > 0);
        DROP TABLE orders_old;
        ALTER TABLE logs DROP COLUMN b`);
      const after = await snapshotOf(connection);

      expect(summary(findingsBetween(before, after))).toEqual([
        [
          'table-dropped',
          'events',
          '',
          ['events_2026', 'events_2026_a', 'events_2026_b', 'events_2027', 'events_2028']
        ],
        ['column-dropped', 'logs', 'b', []],
        ['column-dropped', 'orders', 'payload', ['orders_asia', 'orders_eu', 'orders_us']],
        ['not-null-added', 'orders', 'note', ['orders_asia', 'orders_eu', 'orders_us']],
        ['type-changed', 'orders', 'qty', ['orders_asia', 'orders_eu', 'orders_us']],
        [
          'constraint-added',
          'orders',
          'orders_qty_positive',
          ['orders_asia', 'orders_eu', 'orders_us']
        ],
        ['not-null-added', 'orders_eu', 'extra', []],
        ['constraint-added', 'orders_eu', 'eu_only', []],
        ['table-dropped', 'orders_old', '', []]
      ]);
    });

    test('keeps the detaching of a partition whose parent is dropped in the same change', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(TABLES);
      const before = await snapshotOf(connection);

      // One partition leaves the table first, then the table is dropped with the others
      await sql.query(`ALTER TABLE events DETACH PARTITION events_2027;
        DROP TABLE events`);
      const after = await snapshotOf(connection);

      // The detached table stays in the database, so it is kept, not dropped
      expect(summary(findingsBetween(before, after))).toEqual([
        [
          'table-dropped',
          'events',
          '',
          ['events_2026', 'events_2026_a', 'events_2026_b', 'events_2028']
        ],
        ['partition-detached', 'events_2027', '', []]
      ]);
    });

    test('keeps the column a detached partition drops on its own beside its old parent’s', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(TABLES);
      const before = await snapshotOf(connection);

      // The partition leaves first, so the parent's drop does not reach it, and it drops its own
      await sql.query(`ALTER TABLE orders DETACH PARTITION orders_old;
        ALTER TABLE orders DROP COLUMN payload;
        ALTER TABLE orders_old DROP COLUMN payload`);
      const after = await snapshotOf(connection);

      expect(summary(findingsBetween(before, after))).toEqual([
        ['column-dropped', 'orders', 'payload', ['orders_asia', 'orders_eu', 'orders_us']],
        ['partition-detached', 'orders_old', '', []],
        ['column-dropped', 'orders_old', 'payload', []]
      ]);
    });
  },
  { versions: 'every' }
);

describePostgres(
  'the findings of a NOT NULL added NOT VALID on a partitioned table, from two snapshots',
  () => {
    test('tells a NOT NULL added NOT VALID, then validated, once for the table and its partitions', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(TABLES);
      const before = await snapshotOf(connection);

      // PostgreSQL 18 adds the constraint to every partition, and validates it on each
      await sql.query('ALTER TABLE orders ADD CONSTRAINT note_filled NOT NULL note NOT VALID');
      const added = await snapshotOf(connection);
      await sql.query('ALTER TABLE orders VALIDATE CONSTRAINT note_filled');
      const validated = await snapshotOf(connection);

      const partitions = ['orders_asia', 'orders_eu', 'orders_old', 'orders_us'];

      expect(summary(findingsBetween(before, added))).toEqual([
        ['not-null-added-not-valid', 'orders', 'note', partitions]
      ]);
      expect(summary(findingsBetween(added, validated))).toEqual([
        ['not-null-validated', 'orders', 'note', partitions]
      ]);
    });
  },
  { versions: 'every', from: 18 }
);
