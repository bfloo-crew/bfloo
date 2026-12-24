// What `readSnapshot` (here `readSnapshotOfEverySchema`) leaves out and lists in `leftOut`, against
// the run's PostgreSQL: bfloo's own namespace, the tables an extension created, and each migration
// tool's bookkeeping table, with a table that only looks like one kept

import { describe, expect, test } from 'bun:test';

import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import type { Snapshot, SnapshotLeftOut } from './types.ts';

// The snapshot of a test's database, or the test fails with why not
async function snapshotOf(connection: Parameters<typeof settingsOf>[0]): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error('the snapshot could not be read');
  }
  return read.snapshot;
}

// The [namespace, name] of each table a snapshot keeps, in its order
function keptNames(snapshot: Snapshot): string[][] {
  return snapshot.tables.map((table) => [table.namespace, table.name]);
}

describePostgres(
  "the run's server",
  () => {
    describe('what a snapshot leaves out', () => {
      test('leaves out every table in the bfloo namespace, whatever its name', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA bfloo;
        CREATE TABLE bfloo.reviews (id int);
        CREATE TABLE bfloo.users (id int);
        CREATE TABLE public.users (id int);`);

        const snapshot = await snapshotOf(connection);

        expect(keptNames(snapshot)).toEqual([['public', 'users']]);
        expect(snapshot.leftOut).toEqual([
          { namespace: 'bfloo', name: 'reviews', why: 'bfloo' },
          { namespace: 'bfloo', name: 'users', why: 'bfloo' }
        ]);
      });

      // No contrib extension of the image creates a table of its own, so one is made to own a table
      // with ALTER EXTENSION ... ADD TABLE, which records the same dependency (`deptype` `e`)
      test('leaves out a table an extension owns, naming the extension', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION pg_trgm;
        CREATE TABLE spatial_ref_sys (srid int);
        CREATE TABLE users (id int);
        ALTER EXTENSION pg_trgm ADD TABLE spatial_ref_sys`);

        const snapshot = await snapshotOf(connection);

        expect(keptNames(snapshot)).toEqual([['public', 'users']]);
        expect(snapshot.leftOut).toEqual([
          { namespace: 'public', name: 'spatial_ref_sys', why: 'extension', extension: 'pg_trgm' }
        ]);
      });

      test('leaves out each migration tool’s bookkeeping table, naming the tool', async () => {
        const { connection, sql } = await freshDatabase();
        // Every tool's table, written out by hand (the words are what a person reads), in the
        // snapshot's byte order
        const expected = [
          ['SequelizeMeta', 'Sequelize'],
          ['__drizzle_migrations', 'Drizzle'],
          ['_prisma_migrations', 'Prisma'],
          ['alembic_version', 'Alembic'],
          ['ar_internal_metadata', 'Rails'],
          ['databasechangelog', 'Liquibase'],
          ['databasechangeloglock', 'Liquibase'],
          ['django_migrations', 'Django'],
          ['flyway_schema_history', 'Flyway'],
          ['goose_db_version', 'goose'],
          ['knex_migrations', 'Knex'],
          ['knex_migrations_lock', 'Knex'],
          ['kysely_migration', 'Kysely'],
          ['kysely_migration_lock', 'Kysely'],
          ['schema_migrations', 'Rails, golang-migrate, dbmate and Ecto']
        ].map(([name = '', tool = '']): SnapshotLeftOut => {
          return { namespace: 'public', name, why: 'bookkeeping', tool };
        });
        await sql.query(
          expected.map((table) => `CREATE TABLE public."${table.name}" (id int);`).join('\n')
        );

        const snapshot = await snapshotOf(connection);

        expect(snapshot.tables).toEqual([]);
        expect(snapshot.leftOut).toEqual(expected);
      });

      test('matches a bookkeeping name in whichever schema a tool is told to use', async () => {
        const { connection, sql } = await freshDatabase();
        // The names no team would use are left out in any schema: the one name Rails, golang-migrate,
        // dbmate and Ecto share, in a schema of its own, Prisma's in the one its connection names,
        // Drizzle's in the one of its migrationsSchema
        await sql.query(`CREATE SCHEMA app;
        CREATE SCHEMA drizzle;
        CREATE SCHEMA foo;
        CREATE SCHEMA myorm;
        CREATE TABLE app.schema_migrations (version text);
        CREATE TABLE foo._prisma_migrations (id int);
        CREATE TABLE foo.__drizzle_migrations (id int);
        CREATE TABLE myorm.__drizzle_migrations (id int);
        CREATE TABLE drizzle.__drizzle_migrations (id int);`);

        const snapshot = await snapshotOf(connection);

        expect(snapshot.tables).toEqual([]);
        expect(snapshot.leftOut).toEqual([
          {
            namespace: 'app',
            name: 'schema_migrations',
            why: 'bookkeeping',
            tool: 'Rails, golang-migrate, dbmate and Ecto'
          },
          {
            namespace: 'drizzle',
            name: '__drizzle_migrations',
            why: 'bookkeeping',
            tool: 'Drizzle'
          },
          { namespace: 'foo', name: '__drizzle_migrations', why: 'bookkeeping', tool: 'Drizzle' },
          { namespace: 'foo', name: '_prisma_migrations', why: 'bookkeeping', tool: 'Prisma' },
          { namespace: 'myorm', name: '__drizzle_migrations', why: 'bookkeeping', tool: 'Drizzle' }
        ]);
      });

      // The partition is made after the extension owns its parent, so PostgreSQL records no
      // dependency of its own for it, only the parent's (a pg_partman-style partition)
      test('leaves out a partition added to an extension’s table, naming the extension', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION pg_trgm;
        CREATE TABLE extparent (id int, d date) PARTITION BY RANGE (d);
        ALTER EXTENSION pg_trgm ADD TABLE extparent;
        CREATE TABLE extpart1 PARTITION OF extparent FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
        CREATE TABLE extsub PARTITION OF extparent FOR VALUES FROM ('2026-02-01') TO ('2026-03-01')
          PARTITION BY RANGE (d);
        CREATE TABLE extsubpart PARTITION OF extsub
          FOR VALUES FROM ('2026-02-01') TO ('2026-02-15');
        CREATE TABLE users (id int)`);

        const snapshot = await snapshotOf(connection);

        expect(keptNames(snapshot)).toEqual([['public', 'users']]);
        expect(snapshot.leftOut).toEqual(
          ['extparent', 'extpart1', 'extsub', 'extsubpart'].map((name): SnapshotLeftOut => {
            return { namespace: 'public', name, why: 'extension', extension: 'pg_trgm' };
          })
        );
      });

      // An INHERITS child is no partition: it is the team's own table, whatever it inherits from
      test('keeps a table that inherits from an extension’s table, partitions of it left out', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION pg_trgm;
        CREATE TABLE extparent (id int, d date) PARTITION BY RANGE (d);
        ALTER EXTENSION pg_trgm ADD TABLE extparent;
        CREATE TABLE extpart1 PARTITION OF extparent FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
        CREATE TABLE extbase (id int);
        ALTER EXTENSION pg_trgm ADD TABLE extbase;
        CREATE TABLE child (note text) INHERITS (extbase);
        CREATE TABLE grandchild (more text) INHERITS (child)`);

        const snapshot = await snapshotOf(connection);

        expect(keptNames(snapshot)).toEqual([
          ['public', 'child'],
          ['public', 'grandchild']
        ]);
        expect(snapshot.leftOut.map((entry) => entry.name)).toEqual([
          'extbase',
          'extparent',
          'extpart1'
        ]);
      });

      test('keeps a user table that only looks like a bookkeeping table', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE migrations (id int);
        CREATE TABLE prisma_migrations (id int);
        CREATE TABLE schema_migrations_backup (id int);
        CREATE TABLE "Schema_Migrations" (id int);
        CREATE TABLE sequelizemeta (id int)`);

        const snapshot = await snapshotOf(connection);

        expect(keptNames(snapshot)).toEqual([
          ['public', 'Schema_Migrations'],
          ['public', 'migrations'],
          ['public', 'prisma_migrations'],
          ['public', 'schema_migrations_backup'],
          ['public', 'sequelizemeta']
        ]);
        expect(snapshot.leftOut).toEqual([]);
      });

      test('lists what it left out by namespace and then name, in byte order', async () => {
        const { connection, sql } = await freshDatabase();
        // Made out of order, across the three reasons
        await sql.query(`CREATE SCHEMA bfloo;
        CREATE SCHEMA drizzle;
        CREATE TABLE public.django_migrations (id int);
        CREATE TABLE public."SequelizeMeta" (id int);
        CREATE TABLE public.alembic_version (id int);
        CREATE TABLE drizzle.__drizzle_migrations (id int);
        CREATE TABLE bfloo.state (id int);
        CREATE EXTENSION pg_trgm;
        CREATE TABLE public.zeta (id int);
        ALTER EXTENSION pg_trgm ADD TABLE public.zeta`);

        const snapshot = await snapshotOf(connection);

        expect(snapshot.leftOut.map((entry) => [entry.namespace, entry.name])).toEqual([
          ['bfloo', 'state'],
          ['drizzle', '__drizzle_migrations'],
          ['public', 'SequelizeMeta'],
          ['public', 'alembic_version'],
          ['public', 'django_migrations'],
          ['public', 'zeta']
        ]);
      });

      test('gives the bfloo namespace precedence over a bookkeeping name', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA bfloo;
        CREATE TABLE bfloo.schema_migrations (version text)`);

        expect((await snapshotOf(connection)).leftOut).toEqual([
          { namespace: 'bfloo', name: 'schema_migrations', why: 'bfloo' }
        ]);
      });

      test('gives the bfloo namespace precedence over an extension that owns the table', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA bfloo;
        CREATE EXTENSION pg_trgm;
        CREATE TABLE bfloo.owned (id int);
        ALTER EXTENSION pg_trgm ADD TABLE bfloo.owned`);

        expect((await snapshotOf(connection)).leftOut).toEqual([
          { namespace: 'bfloo', name: 'owned', why: 'bfloo' }
        ]);
      });

      test('gives an extension precedence over a bookkeeping name', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION pg_trgm;
        CREATE TABLE public.schema_migrations (version text);
        ALTER EXTENSION pg_trgm ADD TABLE public.schema_migrations`);

        expect((await snapshotOf(connection)).leftOut).toEqual([
          { namespace: 'public', name: 'schema_migrations', why: 'extension', extension: 'pg_trgm' }
        ]);
      });

      // The trees of the tables, the byte order and the identities are kept off the JSON: they are
      // parsed trees and maps, which no record holds (as of 2026-12-10)
      test('gives a plain JSON-able snapshot, apart from the trees and the identities', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION pg_trgm;
        CREATE TABLE users (id int);
        CREATE TABLE public.alembic_version (version_num text);
        CREATE TABLE public.owned (id int);
        ALTER EXTENSION pg_trgm ADD TABLE public.owned`);

        const snapshot = await snapshotOf(connection);
        // What a record can hold of it: each table without its trees, and no byte order or
        // identity
        const plain = {
          tables: snapshot.tables.map(({ trees: _trees, ...table }) => table),
          enums: snapshot.enums,
          leftOut: snapshot.leftOut,
          schemas: snapshot.schemas,
          references: snapshot.references
        };

        expect(JSON.parse(JSON.stringify(plain))).toStrictEqual(plain);
      });
    });
  },
  { versions: 'every' }
);
