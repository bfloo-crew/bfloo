// `diffSnapshots` on two snapshots read from the run's PostgreSQL 16, before and after a migration
// in the same database: a rename told from a drop by PostgreSQL's own ids

import { describe, expect, test } from 'bun:test';
import type { Client } from 'pg';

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

// A column of type `integer` as PostgreSQL reports it, the fields a test doesn't care about at
// their plain values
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
    typeOid: 23,
    typeModifier: -1,
    collationOid: 0,
    defaultStored: null,
    generatedStored: null,
    ...rest
  } satisfies SnapshotColumn;
}

// The stored form of the generation expression `a * n` over a table's first column, as
// PostgreSQL 16 writes it without its locations
function aTimes(n: number): string {
  return `{OPEXPR :opno 514 :opfuncid 141 :opresulttype 23 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 1 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 1 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ ${n} 0 0 0 0 0 0 0 ]}) }`;
}

// The changes between the snapshots of a test's database before and after a migration, in one
// database
async function migrate(sql: Client, connection: DatabaseConnection, migration: string) {
  const before = await snapshotOf(connection);
  await sql.query(migration);
  return diffSnapshots(before, await snapshotOf(connection), { sameDatabase: true });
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

    test('gives the column rename alone when a generated expression reads the column', async () => {
      const { connection, sql } = await freshDatabase();
      // g's generated expression reads a; d and e carry stored defaults that must stay unchanged
      // beside the rename
      await sql.query(`CREATE TABLE t (
        a int, g int GENERATED ALWAYS AS (a * 2) STORED, d int DEFAULT 7
      )`);
      await sql.query('ALTER TABLE t ADD COLUMN e int DEFAULT 1');

      const changes = await migrate(sql, connection, 'ALTER TABLE t RENAME COLUMN a TO b');

      expect(changes).toEqual([
        {
          type: 'column-renamed',
          table: { namespace: 'public', name: 't' },
          attnum: 1,
          before: 'a',
          after: 'b'
        }
      ]);
    });

    test('gives no change when a sequence a default uses is renamed', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE SEQUENCE s1;
        CREATE TABLE t (id int DEFAULT nextval('s1'))`);

      const changes = await migrate(sql, connection, 'ALTER SEQUENCE s1 RENAME TO s2');

      expect(changes).toEqual([]);
    });

    test('gives no change when an enum type is renamed', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TYPE mood AS ENUM ('a', 'b');
        CREATE TABLE t (m mood, n mood[])`);

      const changes = await migrate(sql, connection, 'ALTER TYPE mood RENAME TO feeling');

      expect(changes).toEqual([]);
    });

    test('gives no change when the very same default is set again', async () => {
      const { connection, sql } = await freshDatabase();
      // g reads a, and its stored expression must not move when a's default is set again
      await sql.query(`CREATE TABLE t (a int DEFAULT 5, g int GENERATED ALWAYS AS (a * 2) STORED)`);

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN a SET DEFAULT   5'
      );

      expect(changes).toEqual([]);
    });

    test('tells a new default, with the printed one before and after', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int DEFAULT 5)');

      const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN a SET DEFAULT 6');

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'a',
          fields: { default: { before: '5', after: '6' } }
        }
      ]);
    });

    // PostgreSQL 16 can't change a generated column's expression in place (SET EXPRESSION is 17's)
    // (as of 2026-11-12), so a column given another one is a removal and an addition, never a
    // change. The same-database branch comparing a generated expression's stored form is covered
    // by the unit test only
    test('tells a generated column given another expression as a removal and an addition', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int, g int GENERATED ALWAYS AS (a * 2) STORED)');

      const changes = await migrate(
        sql,
        connection,
        `ALTER TABLE t DROP COLUMN g;
        ALTER TABLE t ADD COLUMN g int GENERATED ALWAYS AS (a * 3) STORED`
      );

      const table = { namespace: 'public', name: 't' };

      expect(changes).toEqual([
        {
          type: 'column-removed',
          table,
          column: column(2, 'g', 'integer', {
            generated: '(a * 2)',
            generatedStored: aTimes(2)
          })
        },
        {
          type: 'column-added',
          table,
          column: column(3, 'g', 'integer', {
            generated: '(a * 3)',
            generatedStored: aTimes(3)
          })
        }
      ]);
    });

    test('gives no change for a type cast again to the same type with a default', async () => {
      const { connection, sql } = await freshDatabase();
      // ALTER COLUMN TYPE re-parses the default, which PostgreSQL then stores with other
      // collation ids than CREATE TABLE left, printing it alike
      await sql.query(`CREATE TABLE t (h varchar(10) DEFAULT 'x')`);

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN h TYPE varchar(10)'
      );

      expect(changes).toEqual([]);
    });

    test('tells only the type of an int column with a default changed to bigint', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (i int DEFAULT 1)');

      const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN i TYPE bigint');

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'i',
          fields: { type: { before: 'integer', after: 'bigint' } }
        }
      ]);
    });

    test('tells only the type of a numeric column with a default given a wider precision', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (n numeric(10,2) DEFAULT 1.5)');

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN n TYPE numeric(12,2)'
      );

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'n',
          fields: { type: { before: 'numeric(10,2)', after: 'numeric(12,2)' } }
        }
      ]);
    });

    test('gives no change when a collation a column uses is renamed', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE COLLATION c1 (provider = libc, locale = 'C');
        CREATE TABLE t (a text COLLATE c1)`);

      const changes = await migrate(sql, connection, 'ALTER COLLATION c1 RENAME TO c2');

      expect(changes).toEqual([]);
    });

    test('tells a length changed, with the printed type before and after', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a varchar(20))');

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN a TYPE varchar(30)'
      );

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'a',
          fields: { type: { before: 'character varying(20)', after: 'character varying(30)' } }
        }
      ]);
    });

    test('tells a type changed from integer to bigint', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int)');

      const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN a TYPE bigint');

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'a',
          fields: { type: { before: 'integer', after: 'bigint' } }
        }
      ]);
    });

    test('tells a collation changed, with the printed one before and after', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a text COLLATE "C")');

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN a TYPE text COLLATE "POSIX"'
      );

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'a',
          fields: { collation: { before: '"C"', after: '"POSIX"' } }
        }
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
