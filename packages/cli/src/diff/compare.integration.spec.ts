// `diffSnapshots` on two snapshots read from the run's PostgreSQL 16, before and after a migration
// in the same database: a rename told from a drop by PostgreSQL's own ids

import { describe, expect, test } from 'bun:test';

import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';

import { plain } from '../lib/utils/words.ts';
import { readSnapshot } from '../snapshot/read.ts';
import type { Snapshot, SnapshotColumn } from '../snapshot/types.ts';
import { settingsOf } from '../test/postgres.fixtures.ts';
import { diffSnapshots } from './compare.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshot(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(read.problem));
  }
  return read.snapshot;
}

// A column as PostgreSQL reports it, the fields a test doesn't care about at their plain values
function column(attnum: number, name: string, type: string, rest: Partial<SnapshotColumn> = {}) {
  return {
    attnum,
    name,
    type,
    notNull: false,
    default: null,
    identity: null,
    generated: null,
    collation: null,
    ...rest
  } satisfies SnapshotColumn;
}

describePostgres("the run's server", () => {
  describe('diffSnapshots', () => {
    test('tells what a migration changed, by PostgreSQL’s ids', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE users (id int, mail text, legacy int, qty int, name text);
        CREATE TABLE orders (id int);`);
      const before = await snapshotOf(connection);

      // A rename of a table and a column, a column dropped and added again under its name, a
      // type changed, a NOT NULL added and a table added
      await sql.query(`ALTER TABLE users RENAME TO people;
        ALTER TABLE people RENAME COLUMN mail TO email;
        ALTER TABLE people DROP COLUMN legacy;
        ALTER TABLE people ADD COLUMN legacy int;
        ALTER TABLE people ALTER COLUMN qty TYPE bigint;
        ALTER TABLE people ALTER COLUMN name SET NOT NULL;
        CREATE TABLE audit_log (id int);`);
      const after = await snapshotOf(connection);
      const people = { namespace: 'public', name: 'people' };

      expect(diffSnapshots(before, after, { sameDatabase: true })).toEqual([
        {
          type: 'table-added',
          table: { namespace: 'public', name: 'audit_log' },
          tableKind: 'table'
        },
        { type: 'table-renamed', before: { namespace: 'public', name: 'users' }, after: people },
        { type: 'column-renamed', table: people, attnum: 2, before: 'mail', after: 'email' },
        { type: 'column-removed', table: people, column: column(3, 'legacy', 'integer') },
        {
          type: 'column-changed',
          table: people,
          column: 'qty',
          fields: { type: { before: 'integer', after: 'bigint' } }
        },
        {
          type: 'column-changed',
          table: people,
          column: 'name',
          fields: { notNull: { before: false, after: true } }
        },
        { type: 'column-added', table: people, column: column(6, 'legacy', 'integer') }
      ]);
    });

    test('tells a table moved to another schema and renamed, as PostgreSQL keeps its oid', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (id int)');
      const before = await snapshotOf(connection);

      await sql.query(`CREATE SCHEMA audit;
        ALTER TABLE users SET SCHEMA audit;
        ALTER TABLE audit.users RENAME TO people;`);
      const after = await snapshotOf(connection);

      expect(diffSnapshots(before, after, { sameDatabase: true })).toEqual([
        {
          type: 'table-moved',
          before: { namespace: 'public', name: 'users' },
          after: { namespace: 'audit', name: 'people' }
        }
      ]);
    });

    test('tells two columns swapped by name from their attnums', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int, b text)');
      const before = await snapshotOf(connection);

      await sql.query(`ALTER TABLE t RENAME COLUMN a TO tmp;
        ALTER TABLE t RENAME COLUMN b TO a;
        ALTER TABLE t RENAME COLUMN tmp TO b;`);
      const after = await snapshotOf(connection);
      const table = { namespace: 'public', name: 't' };

      expect(diffSnapshots(before, after, { sameDatabase: true })).toEqual([
        { type: 'column-renamed', table, attnum: 1, before: 'a', after: 'b' },
        { type: 'column-renamed', table, attnum: 2, before: 'b', after: 'a' }
      ]);
    });

    test('gives no change for a database read twice', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (id int, email text)');
      const first = await snapshotOf(connection);

      const second = await snapshotOf(connection);

      expect(diffSnapshots(first, second, { sameDatabase: true })).toEqual([]);
    });
  });
});
