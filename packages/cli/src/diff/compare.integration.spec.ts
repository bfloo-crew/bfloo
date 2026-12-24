// `diffSnapshots` on two snapshots read from the run's PostgreSQL, before and after a migration
// in the same database: a rename told from a drop by PostgreSQL's own ids

import { describe, expect, test } from 'bun:test';
import type { Client } from 'pg';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import type { ConstraintKind, Snapshot, SnapshotColumn } from '../snapshot/types.ts';
import { onServer } from '../test/node-trees.fixtures.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { wholeConstraint, wholeForeignKey, wholeIndex } from '../test/stacks.fixtures.ts';
import { changesAcross } from './across.fixtures.ts';
import { diffSnapshots } from './compare.ts';
import type { Change, Difference } from './types.ts';

// The snapshot of a test's database, read as the CLI reads it (with the display print of its
// definitions where `display` is set, as the gate reads a target), or the test fails with why not
async function snapshotOf(connection: DatabaseConnection, display = false): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection), display);
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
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
    notNullValidated: true,
    default: null,
    identity: null,
    generated: null,
    generatedKind: rest.generated === undefined || rest.generated === null ? null : 'stored',
    collation: null,
    typeOver: null,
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

// The stored form of the check `a > 0` over a table's first column, an integer, as PostgreSQL 16
// writes it without its locations: every byte of it is a fixed number below 128, and it holds no
// oid of an object a test made
const A_POSITIVE_STORED =
  '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 1 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 1 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check `b <> ''` over a varchar(5) column `b`, the second of its table;
// the bytes of the empty text are fixed
const B_NOT_EMPTY_VARCHAR_STORED =
  '{OPEXPR :opno 531 :opfuncid 157 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 2 :vartype 1043 :vartypmod 9 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 } {CONST :consttype 25 :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false :constisnull false  :constvalue 4 [ 16 0 0 0 ]}) }';
// The stored form of the same check after the column is retyped to text
const B_NOT_EMPTY_TEXT_STORED =
  '{OPEXPR :opno 531 :opfuncid 157 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 100 :args ({VAR :varno 1 :varattno 2 :vartype 25 :vartypmod -1 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 } {CONST :consttype 25 :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false :constisnull false  :constvalue 4 [ 16 0 0 0 ]}) }';

// The name and kind of the constraint each change of a diff adds or removes; a change of any
// other kind gives an empty list, so the test shows it
function namesAndKinds(changes: Change[]) {
  return changes.map((change) =>
    change.type === 'constraint-added' || change.type === 'constraint-removed'
      ? [change.constraint.name, change.constraint.kind]
      : []
  );
}

// The type, table and constraint name of each constraint a diff adds or removes; a change of any
// other kind gives its type alone, so the test shows it
function constraintMoves(changes: Change[]) {
  return changes.map((change) =>
    change.type === 'constraint-added' || change.type === 'constraint-removed'
      ? [change.type, change.table.name, change.constraint.name]
      : [change.type]
  );
}

// Whether the constraints a diff adds all have an oid of their own
function addedOidsDiffer(changes: Change[]) {
  const oids = changes.flatMap((change) =>
    change.type === 'constraint-added' ? [change.constraint.oid] : []
  );
  return new Set(oids).size === oids.length;
}

// The change that tells the constraint `before` of the table `table` made again as `after` (the
// same name when none is given), of the given kind; each side has an oid of its own
function madeAgain(table: string, kind: ConstraintKind, before: string, after = before) {
  return {
    type: 'constraint-made-again' as const,
    table: { namespace: 'public', name: table },
    before: expect.objectContaining({ oid: expect.any(Number), name: before, kind }),
    after: expect.objectContaining({ oid: expect.any(Number), name: after, kind })
  };
}

// Whether the two sides of each constraint made again in a diff hold different oids; a change of
// any other kind gives none
function madeAgainOidsDiffer(changes: Change[]) {
  return changes.flatMap((change) =>
    change.type === 'constraint-made-again' ? [change.before.oid !== change.after.oid] : []
  );
}

// The fields each constraint change of a diff names; a change of any other kind gives none
function changedFields(changes: Change[]) {
  return changes.map((change) => (change.type === 'constraint-changed' ? change.fields : []));
}

// The oid of the constraint or index each changed one of a diff held before and after; a change of
// any other kind gives none. Equal for a kept object, two for one made again under its name
function changedOids(changes: Change[]) {
  return changes.flatMap((change) =>
    change.type === 'constraint-changed' || change.type === 'index-changed'
      ? [[change.before.oid, change.after.oid]]
      : []
  );
}

// The type, table, name, method, uniqueness and validity of each index a diff adds or removes; a
// change of any other kind gives its type alone, so the test shows it
function indexMoves(changes: Change[]) {
  return changes.map((change) =>
    change.type === 'index-added' || change.type === 'index-removed'
      ? [
          change.type,
          change.table.name,
          change.index.name,
          change.index.method,
          change.index.unique,
          change.index.valid
        ]
      : [change.type]
  );
}

// The oid of each index of the table `t`, by the index's name
function tableIndexOids(snapshot: Snapshot): Map<string, number> {
  const found = snapshot.tables.find((table) => table.name === 't');
  return new Map((found?.indexes ?? []).map((index) => [index.name, index.oid]));
}

// The changes between the snapshots of a test's database before and after a migration, in one
// database
async function migrate(sql: Client, connection: DatabaseConnection, migration: string) {
  const before = await snapshotOf(connection);
  await sql.query(migration);
  return diffSnapshots(before, await snapshotOf(connection), { sameDatabase: true });
}

// The diff by name of the snapshots of two databases, the first made with the SQL given, the
// second with the other; a comparison that gives a problem fails the test with it. With `display`
// set both snapshots hold the display print, as the gate reads them
async function across(first: string, second: string, display = false) {
  const one = await freshDatabase();
  const two = await freshDatabase();
  await one.sql.query(first);
  await two.sql.query(second);
  return changesAcross(
    await snapshotOf(one.connection, display),
    await snapshotOf(two.connection, display)
  );
}

// The SQL that makes a platform's database: the schema `app`, and the extensions the cases use in
// the schema given, as Supabase keeps them (in `extensions`, on the search path) or as a bare
// CREATE EXTENSION does (in `public`)
function platform(extensions: string): string {
  const made =
    extensions === 'public'
      ? ''
      : `CREATE SCHEMA ${extensions}; SET search_path = "$user", public, ${extensions};`;
  return `CREATE SCHEMA app; ${made}
  CREATE EXTENSION citext SCHEMA ${extensions};
  CREATE EXTENSION "uuid-ossp" SCHEMA ${extensions};
  CREATE EXTENSION pg_trgm SCHEMA ${extensions};
  CREATE EXTENSION btree_gist SCHEMA ${extensions};
  CREATE EXTENSION pgcrypto SCHEMA ${extensions};`;
}

// The changes between a replay that keeps the extensions in `public` and a target that keeps them
// in `extensions`, each made with the SQL given after its platform; the same SQL where one is
// given, and with the display print where `display` is set
function acrossPlatforms(replay: string, target = replay, display = false) {
  return across(`${platform('public')} ${replay}`, `${platform('extensions')} ${target}`, display);
}

// What each change of a diff names as differing, the items of each change that holds some; a change
// that holds none gives nothing, so the test shows only what is named
function namedDifferences(changes: Change[]): Difference[][] {
  return changes.flatMap((change) =>
    'differences' in change && change.differences !== undefined ? [change.differences] : []
  );
}

// The constraint changes of a diff, each as its table, its name and its fields; a change of any
// other kind gives its type alone, so the test shows it
function constraintChanges(changes: Change[]) {
  return changes.map((change) =>
    change.type === 'constraint-changed'
      ? [change.table.name, change.after.name, change.fields]
      : [change.type]
  );
}

// The index changes of a diff, each as its table, its name and its fields; a change of any other
// kind gives its type alone, so the test shows it
function indexChanges(changes: Change[]) {
  return changes.map((change) =>
    change.type === 'index-changed'
      ? [change.table.name, change.after.name, change.fields]
      : [change.type]
  );
}

describePostgres(
  "the run's server",
  () => {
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
            column: { name: 'qty' },
            fields: { type: { before: 'integer', after: 'bigint' } },
            notNull: false
          },
          {
            type: 'column-changed',
            table: people,
            column: { name: 'name' },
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

      test('tells only the type’s rename, and no column change, when an enum type is renamed', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE mood AS ENUM ('a', 'b');
        CREATE TABLE t (m mood, n mood[])`);

        const changes = await migrate(sql, connection, 'ALTER TYPE mood RENAME TO feeling');

        expect(changes).toEqual([
          {
            type: 'enum-renamed',
            before: { namespace: 'public', name: 'mood' },
            after: { namespace: 'public', name: 'feeling' }
          }
        ]);
      });

      test('gives no change when the very same default is set again', async () => {
        const { connection, sql } = await freshDatabase();
        // g reads a, and its stored expression must not move when a's default is set again
        await sql.query(
          `CREATE TABLE t (a int DEFAULT 5, g int GENERATED ALWAYS AS (a * 2) STORED)`
        );

        const changes = await migrate(
          sql,
          connection,
          'ALTER TABLE t ALTER COLUMN a SET DEFAULT   5'
        );

        expect(changes).toEqual([]);
      });

      // The two spellings of one cast print differently and are stored alike but for a flag of how
      // the cast was written, which is no part of the expression (as of 2026-12-10)
      test('gives no change when a default is rewritten from a cast to a call of its function', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (d date DEFAULT now()::date)');

        const changes = await migrate(
          sql,
          connection,
          'ALTER TABLE t ALTER COLUMN d SET DEFAULT date(now())'
        );

        expect(changes).toEqual([]);
      });

      test('tells a new default, with the printed one before and after', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int DEFAULT 5)');

        const changes = await migrate(
          sql,
          connection,
          'ALTER TABLE t ALTER COLUMN a SET DEFAULT 6'
        );

        expect(changes).toEqual([
          {
            type: 'column-changed',
            table: { namespace: 'public', name: 't' },
            column: { name: 'a' },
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

        expect<unknown>(changes).toEqual(
          onServer(connection, [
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
          ])
        );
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
            column: { name: 'i' },
            fields: { type: { before: 'integer', after: 'bigint' } },
            notNull: false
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
            column: { name: 'n' },
            fields: { type: { before: 'numeric(10,2)', after: 'numeric(12,2)' } },
            notNull: false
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
            column: { name: 'a' },
            fields: { type: { before: 'character varying(20)', after: 'character varying(30)' } },
            notNull: false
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
            column: { name: 'a' },
            fields: { type: { before: 'integer', after: 'bigint' } },
            notNull: false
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
            column: { name: 'a' },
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

      describe('constraints', () => {
        // A table with a unique key, a foreign key and a check over the columns a rename will touch
        const SETUP = `CREATE TABLE parent (id int PRIMARY KEY);
        CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE (a, b),
          CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id), CONSTRAINT ck CHECK (a > 0))`;

        test('reports only the column rename when a column of a unique key, a foreign key and a check is renamed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(sql, connection, 'ALTER TABLE t RENAME COLUMN a TO aa');

          expect(changes).toEqual([
            {
              type: 'column-renamed',
              table: { namespace: 'public', name: 't' },
              attnum: 1,
              before: 'a',
              after: 'aa'
            }
          ]);
        });

        test('reports only the type change when a column under a check and a unique key is retyped', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            `CREATE TABLE t (a int, CONSTRAINT ck CHECK (a > 0), CONSTRAINT u UNIQUE (a))`
          );

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t ALTER COLUMN a TYPE bigint'
          );

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 't' },
              column: { name: 'a' },
              fields: { type: { before: 'integer', after: 'bigint' } },
              notNull: false
            }
          ]);
        });

        test('reports one rename when a constraint is renamed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(sql, connection, 'ALTER TABLE t RENAME CONSTRAINT u TO u2');

          expect(changes).toEqual([
            {
              type: 'constraint-renamed',
              table: { namespace: 'public', name: 't' },
              oid: expect.any(Number),
              before: 'u',
              after: 'u2'
            }
          ]);
        });

        test('adds a constraint of each kind, in name order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (id int NOT NULL, a int, r int4range)`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t ADD CONSTRAINT c_pk PRIMARY KEY (id);
          ALTER TABLE t ADD CONSTRAINT d_unique UNIQUE (a);
          ALTER TABLE t ADD CONSTRAINT b_fk FOREIGN KEY (a) REFERENCES parent (id);
          ALTER TABLE t ADD CONSTRAINT a_check CHECK (a > 0);
          ALTER TABLE t ADD CONSTRAINT e_ex EXCLUDE USING gist (r WITH &&)`
          );

          expect(namesAndKinds(changes)).toEqual([
            ['a_check', 'check'],
            ['b_fk', 'foreign-key'],
            ['c_pk', 'primary-key'],
            ['d_unique', 'unique'],
            ['e_ex', 'exclusion']
          ]);
        });

        test('removes a constraint of each kind, in name order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (id int, a int, r int4range, CONSTRAINT c_pk PRIMARY KEY (id),
            CONSTRAINT d_unique UNIQUE (a), CONSTRAINT b_fk FOREIGN KEY (a) REFERENCES parent (id),
            CONSTRAINT a_check CHECK (a > 0), CONSTRAINT e_ex EXCLUDE USING gist (r WITH &&))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT a_check, DROP CONSTRAINT b_fk, DROP CONSTRAINT c_pk,
            DROP CONSTRAINT d_unique, DROP CONSTRAINT e_ex`
          );

          expect(namesAndKinds(changes)).toEqual([
            ['a_check', 'check'],
            ['b_fk', 'foreign-key'],
            ['c_pk', 'primary-key'],
            ['d_unique', 'unique'],
            ['e_ex', 'exclusion']
          ]);
        });

        test('reports one change of validated when a NOT VALID check is validated', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int);
          ALTER TABLE t ADD CONSTRAINT ck CHECK (a > 0) NOT VALID`);

          const changes = await migrate(sql, connection, 'ALTER TABLE t VALIDATE CONSTRAINT ck');

          expect<unknown>(changes).toEqual(
            onServer(connection, [
              {
                type: 'constraint-changed',
                table: { namespace: 'public', name: 't' },
                before: wholeConstraint({
                  name: 'ck',
                  kind: 'check',
                  definition: 'CHECK ((a > 0)) NOT VALID',
                  columns: [1],
                  validated: false,
                  checkStored: A_POSITIVE_STORED
                }),
                after: wholeConstraint({
                  name: 'ck',
                  kind: 'check',
                  definition: 'CHECK ((a > 0))',
                  columns: [1],
                  checkStored: A_POSITIVE_STORED
                }),
                fields: ['validated']
              }
            ])
          );
          // The same constraint, kept: one oid before and after
          expect(changedOids(changes).map(([before, after]) => before === after)).toEqual([true]);
        });

        test('reports one change of ON DELETE when a foreign key is dropped and added again under its name with another action', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (a int, CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT fk;
          ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id) ON DELETE CASCADE`
          );

          expect<unknown>(changes).toEqual([
            {
              type: 'constraint-changed',
              table: { namespace: 'public', name: 't' },
              before: wholeForeignKey({
                name: 'fk',
                definition: 'FOREIGN KEY (a) REFERENCES public.parent(id)',
                columns: [1],
                to: { namespace: 'public', name: 'parent' },
                toColumns: [1],
                onUpdate: 'no action',
                onDelete: 'no action'
              }),
              after: wholeForeignKey({
                name: 'fk',
                definition: 'FOREIGN KEY (a) REFERENCES public.parent(id) ON DELETE CASCADE',
                columns: [1],
                to: { namespace: 'public', name: 'parent' },
                toColumns: [1],
                onUpdate: 'no action',
                onDelete: 'cascade'
              }),
              fields: ['onDelete']
            }
          ]);
          // Made again under its name: two oids
          expect(changedOids(changes).map(([before, after]) => before === after)).toEqual([false]);
        });

        // Prisma writes this around a model rename: the foreign key is dropped, the table it
        // points at renamed, and the key added again, printed with the new name
        test('reports the table rename and the foreign key made again when it is dropped and added again around a rename of the table it points at', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE a (id int PRIMARY KEY);
          CREATE TABLE b (a_id int CONSTRAINT b_a_id_fkey REFERENCES a (id))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE b DROP CONSTRAINT b_a_id_fkey;
          ALTER TABLE a RENAME TO c;
          ALTER TABLE b ADD CONSTRAINT b_a_id_fkey FOREIGN KEY (a_id) REFERENCES c (id)`
          );

          // Tables are told in name order: `b`, whose key is made again, then `c`, the renamed `a`
          expect(changes).toEqual([
            madeAgain('b', 'foreign-key', 'b_a_id_fkey'),
            {
              type: 'table-renamed',
              before: { namespace: 'public', name: 'a' },
              after: { namespace: 'public', name: 'c' }
            }
          ]);
          expect(madeAgainOidsDiffer(changes)).toEqual([true]);
        });

        // Django writes this around a model rename: its generated name holds the names of the table
        // it points at, so the key is added again under another name
        test('reports the table rename and the foreign key made again when it is dropped and added again under another name', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE a (id int PRIMARY KEY);
          CREATE TABLE b (a_id int CONSTRAINT b_a_id_fk_a_id REFERENCES a (id))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE b DROP CONSTRAINT b_a_id_fk_a_id;
          ALTER TABLE a RENAME TO c;
          ALTER TABLE b ADD CONSTRAINT b_a_id_fk_c_id FOREIGN KEY (a_id) REFERENCES c (id)`
          );

          // Tables are told in name order: `b`, whose key is made again, then `c`, the renamed `a`
          expect(changes).toEqual([
            madeAgain('b', 'foreign-key', 'b_a_id_fk_a_id', 'b_a_id_fk_c_id'),
            {
              type: 'table-renamed',
              before: { namespace: 'public', name: 'a' },
              after: { namespace: 'public', name: 'c' }
            }
          ]);
          expect(madeAgainOidsDiffer(changes)).toEqual([true]);
        });

        test('reports a unique constraint dropped and added again under another name as made again', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, CONSTRAINT u_old UNIQUE (a))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT u_old; ALTER TABLE t ADD CONSTRAINT u_new UNIQUE (a)`
          );

          expect(changes).toEqual([madeAgain('t', 'unique', 'u_old', 'u_new')]);
          expect(madeAgainOidsDiffer(changes)).toEqual([true]);
        });

        test('reports a primary key dropped and added again under another name as made again', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, CONSTRAINT pk_old PRIMARY KEY (a))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT pk_old; ALTER TABLE t ADD CONSTRAINT pk_new PRIMARY KEY (a)`
          );

          expect(changes).toEqual([madeAgain('t', 'primary-key', 'pk_old', 'pk_new')]);
        });

        test('reports an exclusion constraint dropped and added again under another name as made again', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            `CREATE TABLE t (a int, CONSTRAINT x_old EXCLUDE USING btree (a WITH =))`
          );

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT x_old;
           ALTER TABLE t ADD CONSTRAINT x_new EXCLUDE USING btree (a WITH =)`
          );

          expect(changes).toEqual([madeAgain('t', 'exclusion', 'x_old', 'x_new')]);
        });

        test('reports a check dropped and added again under another name as made again', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, CONSTRAINT ck_old CHECK (a > 0))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT ck_old; ALTER TABLE t ADD CONSTRAINT ck_new CHECK (a > 0)`
          );

          expect(changes).toEqual([madeAgain('t', 'check', 'ck_old', 'ck_new')]);
        });

        test('reports a removal and an addition when a foreign key is dropped and one to another table added under another name', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE a (id int PRIMARY KEY);
          CREATE TABLE c (id int PRIMARY KEY);
          CREATE TABLE b (a_id int CONSTRAINT fk_old REFERENCES a (id))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE b DROP CONSTRAINT fk_old;
          ALTER TABLE b ADD CONSTRAINT fk_new FOREIGN KEY (a_id) REFERENCES c (id)`
          );

          expect(constraintMoves(changes)).toEqual([
            ['constraint-added', 'b', 'fk_new'],
            ['constraint-removed', 'b', 'fk_old']
          ]);
        });

        test('reports the column rename and the foreign key made again when it is dropped and added again around a rename of a column it points at', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE a (id int PRIMARY KEY);
          CREATE TABLE b (a_id int CONSTRAINT b_a_id_fkey REFERENCES a (id))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE b DROP CONSTRAINT b_a_id_fkey;
          ALTER TABLE a RENAME COLUMN id TO ident;
          ALTER TABLE b ADD CONSTRAINT b_a_id_fkey FOREIGN KEY (a_id) REFERENCES a (ident)`
          );

          // Tables are told in name order: `a`, whose column is renamed, then `b`, whose key is made
          // again
          expect(changes).toEqual([
            {
              type: 'column-renamed',
              table: { namespace: 'public', name: 'a' },
              attnum: 1,
              before: 'id',
              after: 'ident'
            },
            madeAgain('b', 'foreign-key', 'b_a_id_fkey')
          ]);
        });

        test('reports one change of the reference when a foreign key is dropped and added again pointing at another table', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE a1 (id int PRIMARY KEY);
          CREATE TABLE a2 (id int PRIMARY KEY);
          CREATE TABLE b (a_id int CONSTRAINT fk REFERENCES a1 (id))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE b DROP CONSTRAINT fk;
          ALTER TABLE b ADD CONSTRAINT fk FOREIGN KEY (a_id) REFERENCES a2 (id)`
          );

          expect<unknown>(changes).toEqual([
            {
              type: 'constraint-changed',
              table: { namespace: 'public', name: 'b' },
              before: wholeForeignKey({
                name: 'fk',
                definition: 'FOREIGN KEY (a_id) REFERENCES public.a1(id)',
                columns: [1],
                to: { namespace: 'public', name: 'a1' },
                toColumns: [1],
                onUpdate: 'no action',
                onDelete: 'no action'
              }),
              after: wholeForeignKey({
                name: 'fk',
                definition: 'FOREIGN KEY (a_id) REFERENCES public.a2(id)',
                columns: [1],
                to: { namespace: 'public', name: 'a2' },
                toColumns: [1],
                onUpdate: 'no action',
                onDelete: 'no action'
              }),
              fields: ['references']
            }
          ]);
        });

        test('reports one change of ON DELETE when a foreign key is made again with other columns in ON DELETE SET NULL', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (x int, y int, PRIMARY KEY (x, y));
          CREATE TABLE t (a int, b int,
            CONSTRAINT fk FOREIGN KEY (a, b) REFERENCES p (x, y) ON DELETE SET NULL (a))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT fk;
          ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (a, b) REFERENCES p (x, y)
            ON DELETE SET NULL (b)`
          );

          expect<unknown>(changes).toEqual([
            {
              type: 'constraint-changed',
              table: { namespace: 'public', name: 't' },
              before: wholeForeignKey({
                name: 'fk',
                definition: 'FOREIGN KEY (a, b) REFERENCES public.p(x, y) ON DELETE SET NULL (a)',
                columns: [1, 2],
                to: { namespace: 'public', name: 'p' },
                toColumns: [1, 2],
                onUpdate: 'no action',
                onDelete: 'set null',
                onDeleteColumns: [1]
              }),
              after: wholeForeignKey({
                name: 'fk',
                definition: 'FOREIGN KEY (a, b) REFERENCES public.p(x, y) ON DELETE SET NULL (b)',
                columns: [1, 2],
                to: { namespace: 'public', name: 'p' },
                toColumns: [1, 2],
                onUpdate: 'no action',
                onDelete: 'set null',
                onDeleteColumns: [2]
              }),
              fields: ['onDelete']
            }
          ]);
        });

        test('reports one change of the columns when a unique key is dropped and added again over other columns', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE (a))');

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t DROP CONSTRAINT u; ALTER TABLE t ADD CONSTRAINT u UNIQUE (a, b)'
          );

          expect<unknown>(changes).toEqual([
            {
              type: 'constraint-changed',
              table: { namespace: 'public', name: 't' },
              before: wholeConstraint({
                name: 'u',
                kind: 'unique',
                definition: 'UNIQUE (a)',
                columns: [1]
              }),
              after: wholeConstraint({
                name: 'u',
                kind: 'unique',
                definition: 'UNIQUE (a, b)',
                columns: [1, 2]
              }),
              fields: ['columns']
            }
          ]);
        });

        // Each drops the constraint, renames `b` away, gives `c` its name and writes the same text
        // again, which now reads another column
        test.each([
          ['an INCLUDE column', 'UNIQUE (a) INCLUDE (b)'],
          ['a condition', 'EXCLUDE (a WITH =) WHERE (b > 0)'],
          ['an expression', 'EXCLUDE ((b + 1) WITH =)']
        ])(
          'reports one change of the columns when %s of a constraint made again is another column of the same name',
          async (_, rule) => {
            const { connection, sql } = await freshDatabase();
            await sql.query(`CREATE TABLE t (a int, b int, c int, CONSTRAINT u ${rule})`);

            const changes = await migrate(
              sql,
              connection,
              `ALTER TABLE t DROP CONSTRAINT u; ALTER TABLE t RENAME b TO d;
               ALTER TABLE t RENAME c TO b; ALTER TABLE t ADD CONSTRAINT u ${rule}`
            );

            expect(changes.filter(({ type }) => type !== 'column-renamed')).toMatchObject([
              { type: 'constraint-changed', fields: ['columns'] }
            ]);
          }
        );

        test('reports a constraint made again after a column it uses was renamed as over the same columns', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE (a) INCLUDE (b))');

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT u; ALTER TABLE t RENAME b TO d;
             ALTER TABLE t ADD CONSTRAINT u UNIQUE (a) INCLUDE (d)`
          );

          expect(changes.filter(({ type }) => type !== 'column-renamed')).toMatchObject([
            { type: 'constraint-changed', fields: ['definition'] }
          ]);
        });

        // NULLS NOT DISTINCT is in the printed definition only, so the definition is the field
        test('reports one change of the definition when a unique key is made again NULLS NOT DISTINCT', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, CONSTRAINT u UNIQUE (a))');

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT u;
          ALTER TABLE t ADD CONSTRAINT u UNIQUE NULLS NOT DISTINCT (a)`
          );

          expect<unknown>(changes).toEqual([
            {
              type: 'constraint-changed',
              table: { namespace: 'public', name: 't' },
              before: wholeConstraint({
                name: 'u',
                kind: 'unique',
                definition: 'UNIQUE (a)',
                columns: [1]
              }),
              after: wholeConstraint({
                name: 'u',
                kind: 'unique',
                definition: 'UNIQUE NULLS NOT DISTINCT (a)',
                columns: [1]
              }),
              fields: ['definition']
            }
          ]);
        });

        test('reports a check rewritten from a cast to a call of its function as made again, never changed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, CONSTRAINT ck CHECK (a::bigint > 0))');

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT ck;
          ALTER TABLE t ADD CONSTRAINT ck CHECK (int8(a) > 0)`
          );

          expect(changes.map((change) => change.type)).toEqual(['constraint-made-again']);
        });

        // The blanks before the expression move the position (`:location`) every node of it
        // stores on 15 and 16, so the two stored trees differ in that alone there; 17 and 18 store
        // -1 for it, so on them the two are the same text (as of 2026-12-10)
        test('reports a check written again further along its statement as made again, whichever position the server stores', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, CONSTRAINT ck CHECK (a > 0 AND a < 10))');

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT ck;
          ALTER TABLE t ADD CONSTRAINT ck CHECK (          a > 0 AND a < 10)`
          );

          expect(changes.map((change) => change.type)).toEqual(['constraint-made-again']);
        });

        test('reports each constraint dropped and added again unchanged as made again, in name order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT u, DROP CONSTRAINT fk, DROP CONSTRAINT ck;
          ALTER TABLE t ADD CONSTRAINT u UNIQUE (a, b),
            ADD CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id),
            ADD CONSTRAINT ck CHECK (a > 0)`
          );

          expect(changes).toEqual([
            madeAgain('t', 'check', 'ck'),
            madeAgain('t', 'foreign-key', 'fk'),
            madeAgain('t', 'unique', 'u')
          ]);
          expect(madeAgainOidsDiffer(changes)).toEqual([true, true, true]);
        });

        // A primary key's backing index goes and comes with it, and the snapshot leaves that out
        test('reports a primary key and an exclusion dropped and added again unchanged as made again', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            'CREATE TABLE t (id int, a int, CONSTRAINT pk PRIMARY KEY (id), CONSTRAINT ex EXCLUDE (a WITH =))'
          );

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT pk, DROP CONSTRAINT ex;
          ALTER TABLE t ADD CONSTRAINT pk PRIMARY KEY (id), ADD CONSTRAINT ex EXCLUDE (a WITH =)`
          );

          expect(changes).toEqual([
            madeAgain('t', 'exclusion', 'ex'),
            madeAgain('t', 'primary-key', 'pk')
          ]);
        });

        // The stored form of a check says nothing of NO INHERIT, which the snapshot holds apart
        test('reports one change of the definition when a check is dropped and added again NO INHERIT', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, CONSTRAINT ck CHECK (a > 0))');

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT ck;
          ALTER TABLE t ADD CONSTRAINT ck CHECK (a > 0) NO INHERIT`
          );

          expect<unknown>(changes).toEqual(
            onServer(connection, [
              {
                type: 'constraint-changed',
                table: { namespace: 'public', name: 't' },
                before: wholeConstraint({
                  name: 'ck',
                  kind: 'check',
                  definition: 'CHECK ((a > 0))',
                  columns: [1],
                  checkStored: A_POSITIVE_STORED
                }),
                after: wholeConstraint({
                  name: 'ck',
                  kind: 'check',
                  definition: 'CHECK ((a > 0)) NO INHERIT',
                  columns: [1],
                  checkStored: A_POSITIVE_STORED,
                  noInherit: true
                }),
                fields: ['definition']
              }
            ])
          );
        });

        // PostgreSQL prints NO INHERIT before NOT VALID, so the printed form does not end with it
        test('reports one change of the definition when a NOT VALID check is made again NO INHERIT', async () => {
          const { connection, sql } = await freshDatabase();
          // NOT VALID in CREATE TABLE is ignored (the table is empty), so the check is added after
          await sql.query(`CREATE TABLE t (a int);
          ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0) NOT VALID`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT c;
          ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0) NO INHERIT NOT VALID;`
          );

          expect<unknown>(changes).toEqual(
            onServer(connection, [
              {
                type: 'constraint-changed',
                table: { namespace: 'public', name: 't' },
                before: wholeConstraint({
                  name: 'c',
                  kind: 'check',
                  definition: 'CHECK ((a > 0)) NOT VALID',
                  columns: [1],
                  validated: false,
                  checkStored: A_POSITIVE_STORED
                }),
                after: wholeConstraint({
                  name: 'c',
                  kind: 'check',
                  definition: 'CHECK ((a > 0)) NO INHERIT NOT VALID',
                  columns: [1],
                  validated: false,
                  checkStored: A_POSITIVE_STORED,
                  noInherit: true
                }),
                fields: ['definition']
              }
            ])
          );
        });

        // A known limit (as of 2026-11-13): the storage options of a key's index are in neither the
        // constraint's printed definition nor the snapshot, so they are not told. Postponed.
        test('reports a unique key made again with a fillfactor as made again, the same rule', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, CONSTRAINT u UNIQUE (a))');

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT u;
          ALTER TABLE t ADD CONSTRAINT u UNIQUE (a) WITH (fillfactor = 70)`
          );

          expect(changes).toEqual([madeAgain('t', 'unique', 'u')]);
        });

        // The check is rebuilt for the new collation: the column's own change tells the cause
        test('reports only the column change when a column under a check is retyped with another collation', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            `CREATE TABLE t (a int PRIMARY KEY, b text, CONSTRAINT ck CHECK (b <> ''))`
          );

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t ALTER COLUMN b TYPE text COLLATE "C"'
          );

          expect(changes.map((change) => change.type)).toEqual(['column-changed']);
        });

        // Only the type modifier moves: PostgreSQL rebuilds the unique key, which keeps its name and
        // printed text, so the column's own change tells the cause and the key's none
        test('reports only the column change when a column under a unique key changes its type modifier', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a varchar(10), CONSTRAINT u UNIQUE (a))');

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t ALTER COLUMN a TYPE varchar(20)'
          );

          expect(changes.map((change) => change.type)).toEqual(['column-changed']);
        });

        // The key is dropped and added again to a table that is itself made again: the printed
        // text is the same and the stored reference is another
        test('reports one change of the reference when a foreign key is made again to a table dropped and created again', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE a (id int PRIMARY KEY);
          CREATE TABLE b (a_id int, CONSTRAINT fk FOREIGN KEY (a_id) REFERENCES a (id))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE b DROP CONSTRAINT fk;
          DROP TABLE a;
          CREATE TABLE a (id int PRIMARY KEY);
          ALTER TABLE b ADD CONSTRAINT fk FOREIGN KEY (a_id) REFERENCES a (id)`
          );

          expect(changes.map((change) => change.type)).toEqual([
            'table-removed',
            'table-added',
            'constraint-changed'
          ]);

          // The key reads the same before and after, the table it points at is another
          const key = wholeForeignKey({
            name: 'fk',
            definition: 'FOREIGN KEY (a_id) REFERENCES public.a(id)',
            columns: [1],
            to: { namespace: 'public', name: 'a' },
            toColumns: [1],
            onUpdate: 'no action',
            onDelete: 'no action'
          });

          expect<unknown>(changes.filter((change) => change.type === 'constraint-changed')).toEqual(
            [
              {
                type: 'constraint-changed',
                table: { namespace: 'public', name: 'b' },
                before: key,
                after: key,
                fields: ['references']
              }
            ]
          );
        });

        // The referenced column gets another attnum, with the same name
        test('reports one change of the reference when a foreign key is made again to a column dropped and added again', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE a (k int UNIQUE, x int);
          CREATE TABLE b (a_k int, CONSTRAINT fk FOREIGN KEY (a_k) REFERENCES a (k))`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE b DROP CONSTRAINT fk;
          ALTER TABLE a DROP COLUMN k;
          ALTER TABLE a ADD COLUMN k int UNIQUE;
          ALTER TABLE b ADD CONSTRAINT fk FOREIGN KEY (a_k) REFERENCES a (k)`
          );

          // The referenced column `k` is the first of `a` before and the third after
          const key = (toColumn: number) =>
            wholeForeignKey({
              name: 'fk',
              definition: 'FOREIGN KEY (a_k) REFERENCES public.a(k)',
              columns: [1],
              to: { namespace: 'public', name: 'a' },
              toColumns: [toColumn],
              onUpdate: 'no action',
              onDelete: 'no action'
            });

          const changed = changes.filter((change) => change.type === 'constraint-changed');

          expect<unknown>(changed.filter((change) => change.table.name === 'b')).toEqual([
            {
              type: 'constraint-changed',
              table: { namespace: 'public', name: 'b' },
              before: key(1),
              after: key(3),
              fields: ['references']
            }
          ]);
          // The unique key of the column, made again under its name over the new column, covers
          // another column, which is told as well
          expect(changed.map((change) => [change.table.name, change.fields])).toEqual([
            ['a', ['columns']],
            ['b', ['references']]
          ]);
        });

        test('keeps a removal and an addition when a unique key is made a primary key under its name', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int NOT NULL, CONSTRAINT k UNIQUE (a))');

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t DROP CONSTRAINT k; ALTER TABLE t ADD CONSTRAINT k PRIMARY KEY (a)'
          );

          expect(namesAndKinds(changes)).toEqual([
            ['k', 'primary-key'],
            ['k', 'unique']
          ]);
        });

        // The check is rebuilt for the new type and printed another way, with a new oid (read on
        // PostgreSQL 16, 2026-11-13: `(b)::text <> ''::text` becomes `b <> ''::text`). It cannot be
        // told from a check rewritten in the same migration, so it is shown once, with both forms
        test('reports the type change and one change of the check when the column under a check is retyped to text', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            `CREATE TABLE t (a int PRIMARY KEY, b varchar(5), CONSTRAINT ck CHECK (b <> ''))`
          );

          const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN b TYPE text');

          expect<unknown>(changes).toEqual(
            onServer(connection, [
              {
                type: 'column-changed',
                table: { namespace: 'public', name: 't' },
                column: { name: 'b' },
                fields: { type: { before: 'character varying(5)', after: 'text' } },
                notNull: false
              },
              {
                type: 'constraint-changed',
                table: { namespace: 'public', name: 't' },
                before: wholeConstraint({
                  name: 'ck',
                  kind: 'check',
                  definition: "CHECK (((b)::text <> ''::text))",
                  columns: [2],
                  checkStored: B_NOT_EMPTY_VARCHAR_STORED
                }),
                after: wholeConstraint({
                  name: 'ck',
                  kind: 'check',
                  definition: "CHECK ((b <> ''::text))",
                  columns: [2],
                  checkStored: B_NOT_EMPTY_TEXT_STORED
                }),
                fields: ['check'],
                retyped: true
              }
            ])
          );
        });

        test('reports a change of deferred when a constraint is altered in place', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (a int, CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id) DEFERRABLE)`);

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t ALTER CONSTRAINT fk INITIALLY DEFERRED'
          );

          expect(changedFields(changes)).toEqual([['deferred']]);
        });

        test('reports a change of deferrable when a constraint is altered in place', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (a int, CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id) DEFERRABLE)`);

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t ALTER CONSTRAINT fk NOT DEFERRABLE'
          );

          expect(changedFields(changes)).toEqual([['deferrable']]);
        });

        test('reports only the table rename when the table a foreign key points at is renamed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(sql, connection, 'ALTER TABLE parent RENAME TO parent2');

          expect(changes).toEqual([
            {
              type: 'table-renamed',
              before: { namespace: 'public', name: 'parent' },
              after: { namespace: 'public', name: 'parent2' }
            }
          ]);
        });

        test('reports only the table move when the table a foreign key points at is moved to another schema', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`${SETUP};
          CREATE SCHEMA other2`);

          const changes = await migrate(sql, connection, 'ALTER TABLE parent SET SCHEMA other2');

          expect(changes).toEqual([
            {
              type: 'table-moved',
              before: { namespace: 'public', name: 'parent' },
              after: { namespace: 'other2', name: 'parent' }
            }
          ]);
        });

        test('lists the columns of a table before its constraints', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int)');

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t ADD CONSTRAINT u UNIQUE (a), ADD COLUMN b int'
          );

          expect(changes.map((c) => c.type)).toEqual(['column-added', 'constraint-added']);
        });

        // PostgreSQL rebuilds the constraints that use a column whose type changes, so they get new
        // oids; each keeps its name and definition, so only the column's change is reported
        test('reports no constraint on a retyped column, whose oids all change', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`${SETUP};
          ALTER TABLE t ADD CONSTRAINT b_ck CHECK (b > 0)`);

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t ALTER COLUMN a TYPE bigint'
          );

          expect(constraintMoves(changes)).toEqual([['column-changed']]);
        });

        // PostgreSQL also rebuilds a foreign key when the column it points at is retyped, so the key
        // gets a new oid under its name; the column's change tells the cause, and the key's none
        test('reports no constraint on a foreign key whose referenced column is retyped', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`${SETUP}`);

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE parent ALTER COLUMN id TYPE bigint'
          );

          expect(constraintMoves(changes)).toEqual([['column-changed']]);
        });

        test('reports one foreign key made again when it is dropped and added again under its name', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT fk;
          ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id)`
          );

          expect(changes).toEqual([madeAgain('t', 'foreign-key', 'fk')]);
          expect(madeAgainOidsDiffer(changes)).toEqual([true]);
        });

        // PostgreSQL gives every constraint on a column a new oid, under its name, when the column is
        // set to the type it has (Rails' `change_column` writes this), though nothing is dropped or
        // added and no row is checked and no index built. The stored type does not change, so the
        // retyped exemption does not apply, and the two snapshots hold the same name, the same rule
        // and a new oid, as for a real drop and add: so each constraint is one made again, and the
        // finding for it under one name is a note that names the wait as a condition
        test('reports each constraint on a column set to the type it has as made again, in name order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
          CREATE TABLE t (a int REFERENCES p (id), CONSTRAINT u UNIQUE (a), CONSTRAINT ck CHECK (a > 0))`);

          const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN a TYPE int');

          expect(changes).toEqual([
            madeAgain('t', 'check', 'ck'),
            madeAgain('t', 'foreign-key', 't_a_fkey'),
            madeAgain('t', 'unique', 'u')
          ]);
          expect(madeAgainOidsDiffer(changes)).toEqual([true, true, true]);
        });

        // The clones PostgreSQL makes on partitions of a key or a foreign key are no constraint of
        // anyone's; a check is also added to each partition, which is a table of its own
        test('adds the check to a partitioned table and to each partition, but no clone of a key', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE pt (id int, k int) PARTITION BY RANGE (id);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          CREATE TABLE pt2 PARTITION OF pt FOR VALUES FROM (10) TO (20)`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE pt ADD CONSTRAINT ck CHECK (k > 0);
          ALTER TABLE pt ADD CONSTRAINT pk PRIMARY KEY (id, k)`
          );

          // The primary key also makes its columns NOT NULL: a change of each column, beside them
          expect({
            moves: constraintMoves(changes).filter((move) => move.length > 1),
            oidsDiffer: addedOidsDiffer(changes)
          }).toEqual({
            moves: [
              ['constraint-added', 'pt', 'ck'],
              ['constraint-added', 'pt', 'pk'],
              ['constraint-added', 'pt1', 'ck'],
              ['constraint-added', 'pt2', 'ck']
            ],
            oidsDiffer: true
          });
        });

        test('adds one foreign key to a table pointing at a partitioned table', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE tgt (id int, k int, PRIMARY KEY (id, k))
            PARTITION BY RANGE (id);
          CREATE TABLE tgt1 PARTITION OF tgt FOR VALUES FROM (0) TO (10);
          CREATE TABLE tgt2 PARTITION OF tgt FOR VALUES FROM (10) TO (20);
          CREATE TABLE src (id int, k int)`);

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE src ADD CONSTRAINT sfk FOREIGN KEY (id, k) REFERENCES tgt (id, k)'
          );

          expect(namesAndKinds(changes)).toEqual([['sfk', 'foreign-key']]);
        });

        test('lists no constraint of a table created or dropped', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE gone (a int PRIMARY KEY, CHECK (a > 0))');

          const changes = await migrate(
            sql,
            connection,
            'DROP TABLE gone; CREATE TABLE fresh (a int PRIMARY KEY, CHECK (a > 0))'
          );

          expect(changes.map((c) => c.type)).toEqual(['table-added', 'table-removed']);
        });
      });

      describe('indexes', () => {
        // A table with a plain index, a unique one and an expression one over the columns a
        // migration will touch
        const SETUP = `CREATE TABLE t (a int, b int, c text);
        CREATE INDEX t_a ON t (a);
        CREATE UNIQUE INDEX t_ab ON t (a, b);
        CREATE INDEX t_expr ON t (lower(c), (a + b)) WHERE a > 0`;

        // The table the changes below are about
        const t = { namespace: 'public', name: 't' };

        test('reports only the column rename when a column under an index is renamed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(sql, connection, 'ALTER TABLE t RENAME COLUMN a TO aa');

          expect(changes).toEqual([
            { type: 'column-renamed', table: t, attnum: 1, before: 'a', after: 'aa' }
          ]);
        });

        // The usual way to add a unique key or a primary key without a long lock: the index is
        // adopted, keeps its oid and takes the constraint's name, so nothing was dropped
        test('reports only the constraint when it adopts an index made before', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int NOT NULL, b int NOT NULL)');

          const changes = await migrate(
            sql,
            connection,
            `CREATE UNIQUE INDEX t_a_idx ON t (a);
           ALTER TABLE t ADD CONSTRAINT t_a_key UNIQUE USING INDEX t_a_idx`
          );

          expect(namesAndKinds(changes)).toEqual([['t_a_key', 'unique']]);
        });

        // The unique constraint is dropped and the index that was already there takes its place under
        // another name: one constraint made again, and the index, adopted, is not removed
        test('reports one constraint made again when a constraint is dropped and another adopts a plain index', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, CONSTRAINT u_old UNIQUE (a));
          CREATE UNIQUE INDEX idx ON t (a)`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT u_old;
           ALTER TABLE t ADD CONSTRAINT u_new UNIQUE USING INDEX idx`
          );

          expect(changes).toEqual([madeAgain('t', 'unique', 'u_old', 'u_new')]);
        });

        test('reports one constraint made again when a constraint is dropped and made again under its name on a plain index', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, CONSTRAINT u UNIQUE (a));
          CREATE UNIQUE INDEX idx ON t (a)`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t DROP CONSTRAINT u;
           ALTER TABLE t ADD CONSTRAINT u UNIQUE USING INDEX idx`
          );

          expect(changes).toEqual([madeAgain('t', 'unique', 'u')]);
        });

        test('reports only the primary key when it adopts an index made before', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int NOT NULL, b int NOT NULL)');

          const changes = await migrate(
            sql,
            connection,
            `CREATE UNIQUE INDEX t_b_idx ON t (b);
           ALTER TABLE t ADD CONSTRAINT t_pk PRIMARY KEY USING INDEX t_b_idx`
          );

          expect(namesAndKinds(changes)).toEqual([['t_pk', 'primary-key']]);
        });

        test('reports one rename when an index is renamed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(sql, connection, 'ALTER INDEX t_a RENAME TO t_first');

          expect(changes).toEqual([
            {
              type: 'index-renamed',
              table: t,
              oid: expect.any(Number),
              before: 't_a',
              after: 't_first'
            }
          ]);
        });

        test('reports no change when an index is dropped and created again unchanged', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(
            sql,
            connection,
            'DROP INDEX t_a; CREATE INDEX t_a ON t (a)'
          );

          expect(changes).toEqual([]);
        });

        // The columns `c` and `d` trade names, so each index prints as before and covers the other
        // column. The renames are left out: each is a change of its own
        test('reports an index made again under the same text over another column, by what reads it', async () => {
          const { connection, sql } = await freshDatabase();
          const indexes = `CREATE INDEX by_key ON t (c);
            CREATE INDEX by_include ON t (a) INCLUDE (c);
            CREATE INDEX by_expression ON t (lower(c));
            CREATE INDEX by_condition ON t (a) WHERE c IS NOT NULL;`;
          await sql.query(`CREATE TABLE t (a int, c text, d text); ${indexes}`);

          const changes = await migrate(
            sql,
            connection,
            `DROP INDEX by_key, by_include, by_expression, by_condition;
             ALTER TABLE t RENAME COLUMN c TO e;
             ALTER TABLE t RENAME COLUMN d TO c;
             ALTER TABLE t RENAME COLUMN e TO d;
             ${indexes}`
          );

          expect(indexChanges(changes).filter(([type]) => type !== 'column-renamed')).toEqual([
            ['t', 'by_condition', ['predicate']],
            ['t', 'by_expression', ['expressions']],
            ['t', 'by_include', ['includes']],
            ['t', 'by_key', ['columns']]
          ]);
        });

        // As for a check: the blanks move the position 15 and 16 store in the condition's nodes,
        // and 17 and 18 store -1 there (as of 2026-12-10)
        test('reports no change when an index is created again with its condition further along its statement', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            'CREATE TABLE t (a int); CREATE INDEX t_p ON t (a) WHERE a > 0 AND a < 9'
          );

          const changes = await migrate(
            sql,
            connection,
            'DROP INDEX t_p; CREATE INDEX t_p ON t (a) WHERE          a > 0 AND a < 9'
          );

          expect(changes).toEqual([]);
        });

        test('reports one change of the method when an index is created again with another one', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(
            sql,
            connection,
            'DROP INDEX t_a; CREATE INDEX t_a ON t USING hash (a)'
          );

          expect<unknown>(changes).toEqual([
            {
              type: 'index-changed',
              table: t,
              before: wholeIndex({
                name: 't_a',
                definition: 'CREATE INDEX t_a ON public.t USING btree (a)',
                unique: false,
                columns: [1]
              }),
              after: wholeIndex({
                name: 't_a',
                definition: 'CREATE INDEX t_a ON public.t USING hash (a)',
                unique: false,
                columns: [1],
                method: 'hash'
              }),
              fields: ['method']
            }
          ]);
        });

        test('reports one change of the columns when an index is created again over another column', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(
            sql,
            connection,
            'DROP INDEX t_a; CREATE INDEX t_a ON t (b)'
          );

          expect<unknown>(changes).toEqual([
            {
              type: 'index-changed',
              table: t,
              before: wholeIndex({
                name: 't_a',
                definition: 'CREATE INDEX t_a ON public.t USING btree (a)',
                unique: false,
                columns: [1]
              }),
              after: wholeIndex({
                name: 't_a',
                definition: 'CREATE INDEX t_a ON public.t USING btree (b)',
                unique: false,
                columns: [2]
              }),
              fields: ['columns']
            }
          ]);
        });

        // A column made DESC is in the printed definition only, so the definition is the field
        test('reports one change of the definition when an index is created again with a column made DESC', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(
            sql,
            connection,
            'DROP INDEX t_a; CREATE INDEX t_a ON t (a DESC)'
          );

          expect<unknown>(changes).toEqual([
            {
              type: 'index-changed',
              table: t,
              before: wholeIndex({
                name: 't_a',
                definition: 'CREATE INDEX t_a ON public.t USING btree (a)',
                unique: false,
                columns: [1]
              }),
              after: wholeIndex({
                name: 't_a',
                definition: 'CREATE INDEX t_a ON public.t USING btree (a DESC)',
                unique: false,
                columns: [1]
              }),
              fields: ['definition']
            }
          ]);
        });

        // PostgreSQL rebuilds the indexes that use a column whose type changes, so they get new
        // oids (as of 2026-11-12); each keeps its name and definition, so only the column's change
        // is reported, and the index on another column is untouched
        test('reports only the type change when a column under indexes is retyped', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`${SETUP};
          CREATE INDEX t_c ON t (c)`);
          const before = tableIndexOids(await snapshotOf(connection));

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE t ALTER COLUMN a TYPE bigint'
          );

          // The three indexes on `a` were rebuilt, the one on `c` was not
          const after = tableIndexOids(await snapshotOf(connection));

          expect({
            changes: changes.map((c) => c.type),
            rebuilt: [...before.keys()].filter((name) => before.get(name) !== after.get(name))
          }).toEqual({ changes: ['column-changed'], rebuilt: ['t_a', 't_ab', 't_expr'] });
        });

        test('adds an index, a unique one and a partial one, in name order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int)');

          const changes = await migrate(
            sql,
            connection,
            `CREATE INDEX t_z ON t (a);
          CREATE UNIQUE INDEX t_u ON t (b);
          CREATE INDEX t_p ON t (a) WHERE b > 1`
          );

          expect(indexMoves(changes)).toEqual([
            ['index-added', 't', 't_p', 'btree', false, true],
            ['index-added', 't', 't_u', 'btree', true, true],
            ['index-added', 't', 't_z', 'btree', false, true]
          ]);
        });

        test('removes an index', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(SETUP);

          const changes = await migrate(sql, connection, 'DROP INDEX t_ab');

          expect(indexMoves(changes)).toEqual([
            ['index-removed', 't', 't_ab', 'btree', true, true]
          ]);
        });

        test('reports one change naming the options when an index’s storage options are set', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int); CREATE INDEX i ON t (a)');

          const changes = await migrate(sql, connection, 'ALTER INDEX i SET (fillfactor = 50)');

          expect<unknown>(changes).toEqual([
            {
              type: 'index-changed',
              table: { namespace: 'public', name: 't' },
              before: wholeIndex({
                name: 'i',
                definition: 'CREATE INDEX i ON public.t USING btree (a)',
                unique: false,
                columns: [1]
              }),
              after: wholeIndex({
                name: 'i',
                definition: "CREATE INDEX i ON public.t USING btree (a) WITH (fillfactor='50')",
                unique: false,
                columns: [1],
                options: ['fillfactor=50']
              }),
              fields: ['options']
            }
          ]);
        });

        // CREATE INDEX ... ON ONLY on a partitioned table that has a partition leaves the index
        // invalid; attaching the partition's index makes the same index (same oid) valid
        test('reports an index made valid when the partitions’ indexes are attached', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (a int) PARTITION BY RANGE (a);
          CREATE TABLE p1 PARTITION OF p FOR VALUES FROM (0) TO (10);
          CREATE INDEX p_a ON ONLY p (a)`);

          const changes = await migrate(
            sql,
            connection,
            'CREATE INDEX p1_a ON p1 (a); ALTER INDEX p_a ATTACH PARTITION p1_a'
          );

          // The index reads the same before and after, but for its validity
          const parentIndex = (valid: boolean) =>
            wholeIndex({
              name: 'p_a',
              definition: 'CREATE INDEX p_a ON ONLY public.p USING btree (a)',
              unique: false,
              columns: [1],
              valid
            });

          expect<unknown>(
            changes.filter((c) => c.type === 'index-changed' && c.after.name === 'p_a')
          ).toEqual([
            {
              type: 'index-changed',
              table: { namespace: 'public', name: 'p' },
              before: parentIndex(false),
              after: parentIndex(true),
              fields: ['valid']
            }
          ]);
          // The same index, kept: one oid before and after
          expect(changedOids(changes).map(([before, after]) => before === after)).toEqual([true]);
        });

        test('reports the index change of a failed concurrent build as an addition that is not valid', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int);
          INSERT INTO t VALUES (1), (1)`);
          const before = await snapshotOf(connection);

          // The build fails on the duplicate and leaves an invalid index behind
          await sql.query('CREATE UNIQUE INDEX CONCURRENTLY t_u ON t (a)').catch(() => {});
          const changes = diffSnapshots(before, await snapshotOf(connection), {
            sameDatabase: true
          });

          expect(indexMoves(changes)).toEqual([['index-added', 't', 't_u', 'btree', true, false]]);
        });

        test('lists the columns, then the constraints, then the indexes of a table', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int)');

          const changes = await migrate(
            sql,
            connection,
            'CREATE INDEX t_i ON t (a); ALTER TABLE t ADD CONSTRAINT u UNIQUE (a), ADD COLUMN b int'
          );

          expect(changes.map((c) => c.type)).toEqual([
            'column-added',
            'constraint-added',
            'index-added'
          ]);
        });

        test('adds one index to a partitioned table, and none for its partitions', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE pt (id int, k int) PARTITION BY RANGE (id);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          CREATE TABLE pt2 PARTITION OF pt FOR VALUES FROM (10) TO (20)`);

          const changes = await migrate(sql, connection, 'CREATE INDEX pt_k ON pt (k)');

          expect(indexMoves(changes)).toEqual([
            ['index-added', 'pt', 'pt_k', 'btree', false, true]
          ]);
        });

        test('lists no index of a table created or dropped', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE gone (a int); CREATE INDEX gone_a ON gone (a)');

          const changes = await migrate(
            sql,
            connection,
            'DROP TABLE gone; CREATE TABLE fresh (a int); CREATE INDEX fresh_a ON fresh (a)'
          );

          expect(changes.map((c) => c.type)).toEqual(['table-added', 'table-removed']);
        });
      });

      describe('partitions attached and detached', () => {
        // The partitioned tables `p` and `q` and the partition `p1`, as the changes name them
        const P = { namespace: 'public', name: 'p' };
        const P1 = { namespace: 'public', name: 'p1' };
        const Q = { namespace: 'public', name: 'q' };

        // The bounds the partitions below are attached with, as PostgreSQL prints them
        const FROM_1_TO_10 = 'FOR VALUES FROM (1) TO (10)';
        const FROM_1_TO_20 = 'FOR VALUES FROM (1) TO (20)';
        const FROM_10_TO_20 = 'FOR VALUES FROM (10) TO (20)';

        // A parent with a primary key, a foreign key and a plain index, and a partition of it
        const PARENT_WITH_PARTITION = `CREATE TABLE ref (id int PRIMARY KEY);
        CREATE TABLE p (id int, r int REFERENCES ref (id), x int, PRIMARY KEY (id))
          PARTITION BY RANGE (id);
        CREATE INDEX p_x ON p (x);
        CREATE TABLE p1 PARTITION OF p FOR VALUES FROM (1) TO (10)`;

        // A parent and a table of the same columns, to attach as a partition
        const PARENT_AND_TABLE = `CREATE TABLE p (id int NOT NULL, x int) PARTITION BY RANGE (id);
        CREATE TABLE p1 (id int NOT NULL, x int)`;

        // The statement that attaches `p1` to `p`
        const ATTACH = 'ALTER TABLE p ATTACH PARTITION p1 FOR VALUES FROM (1) TO (10)';

        test('tells a partition detached, and not its copies of the parent’s keys and index as added', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(PARENT_WITH_PARTITION);

          const changes = await migrate(sql, connection, 'ALTER TABLE p DETACH PARTITION p1');

          expect(changes).toEqual([{ type: 'partition-detached', table: P1, parent: P }]);
        });

        test('tells a table attached that has the parent’s key, and not that key as removed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (id int PRIMARY KEY) PARTITION BY RANGE (id);
          CREATE TABLE p1 (id int PRIMARY KEY)`);

          const changes = await migrate(sql, connection, ATTACH);

          expect(changes).toEqual([
            { type: 'partition-attached', table: P1, parent: P, bound: FROM_1_TO_10 }
          ]);
        });

        test('tells a table attached that has no matching key, which PostgreSQL then makes', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (id int NOT NULL PRIMARY KEY) PARTITION BY RANGE (id);
          CREATE TABLE p1 (id int NOT NULL)`);

          const changes = await migrate(sql, connection, ATTACH);

          expect(changes).toEqual([
            { type: 'partition-attached', table: P1, parent: P, bound: FROM_1_TO_10 }
          ]);
        });

        test('tells no index of the table that the parent lacks, as it was there before and after', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (id int PRIMARY KEY, x int) PARTITION BY RANGE (id);
          CREATE TABLE p1 (id int PRIMARY KEY, x int);
          CREATE INDEX p1_x_own ON p1 (x)`);

          const changes = await migrate(sql, connection, ATTACH);

          expect(changes).toEqual([
            { type: 'partition-attached', table: P1, parent: P, bound: FROM_1_TO_10 }
          ]);
        });

        test('still tells an index made in the migration that detaches the partition', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(PARENT_WITH_PARTITION);

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE p DETACH PARTITION p1; CREATE INDEX p1_new ON p1 (id, x)'
          );

          expect(indexMoves(changes)).toEqual([
            ['partition-detached'],
            ['index-added', 'p1', 'p1_new', 'btree', false, true]
          ]);
        });

        test('tells a partition moved between parents as detached, then attached', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (id int NOT NULL, x int) PARTITION BY RANGE (id);
          CREATE TABLE q (id int NOT NULL, x int) PARTITION BY RANGE (id);
          CREATE TABLE p1 PARTITION OF p FOR VALUES FROM (1) TO (10)`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE p DETACH PARTITION p1;
          ALTER TABLE q ATTACH PARTITION p1 FOR VALUES FROM (1) TO (10)`
          );

          expect(changes).toEqual([
            { type: 'partition-detached', table: P1, parent: P },
            { type: 'partition-attached', table: P1, parent: Q, bound: FROM_1_TO_10 }
          ]);
        });

        test('tells a partition detached and attached again with other bounds as one change of bounds', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(PARENT_WITH_PARTITION);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE p DETACH PARTITION p1;
          ALTER TABLE p ATTACH PARTITION p1 FOR VALUES FROM (1) TO (20)`
          );

          expect(changes).toEqual([
            {
              type: 'partition-bound-changed',
              table: P1,
              parent: P,
              bound: { before: FROM_1_TO_10, after: FROM_1_TO_20 }
            }
          ]);
        });

        test('tells a partition detached and attached again as DEFAULT as one change of bounds', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(PARENT_WITH_PARTITION);

          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE p DETACH PARTITION p1; ALTER TABLE p ATTACH PARTITION p1 DEFAULT'
          );

          expect(changes).toEqual([
            {
              type: 'partition-bound-changed',
              table: P1,
              parent: P,
              bound: { before: FROM_1_TO_10, after: 'DEFAULT' }
            }
          ]);
        });

        test('tells nothing for a partition detached and attached again with the same bounds', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(PARENT_WITH_PARTITION);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE p DETACH PARTITION p1; ${ATTACH}`
          );

          expect(changes).toEqual([]);
        });

        test('tells a new partition as a table added only', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(PARENT_WITH_PARTITION);

          const changes = await migrate(
            sql,
            connection,
            'CREATE TABLE p2 PARTITION OF p FOR VALUES FROM (10) TO (20)'
          );

          expect(changes).toEqual([
            {
              type: 'table-added',
              table: { namespace: 'public', name: 'p2' },
              tableKind: 'table',
              parent: P
            }
          ]);
        });

        test('tells an index of the parent once, and none for its partitions', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`${PARENT_AND_TABLE}; ${ATTACH}`);

          const changes = await migrate(sql, connection, 'CREATE INDEX p_id_x ON p (id, x)');

          expect(indexMoves(changes)).toEqual([
            ['index-added', 'p', 'p_id_x', 'btree', false, true]
          ]);
        });

        test('tells an index built the safe way once, on the parent, and not the partition’s own as removed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`${PARENT_AND_TABLE}; ${ATTACH}; CREATE INDEX p1_x_idx ON p1 (x)`);

          // The index on the parent is made ON ONLY, then the partition's own is attached to it
          const changes = await migrate(
            sql,
            connection,
            'CREATE INDEX i ON ONLY p (x); ALTER INDEX i ATTACH PARTITION p1_x_idx'
          );

          expect(indexMoves(changes)).toEqual([['index-added', 'p', 'i', 'btree', false, true]]);
        });

        describe('a foreign key that points at a partitioned table', () => {
          // The partitioned table `tgt`, its partition `tgt1` and the table `tgt2`, as the changes
          // name them
          const TGT = { namespace: 'public', name: 'tgt' };
          const TGT1 = { namespace: 'public', name: 'tgt1' };
          const TGT2 = { namespace: 'public', name: 'tgt2' };

          // A partitioned `tgt` with a partition `tgt1`
          const TARGET = `CREATE TABLE tgt (id int PRIMARY KEY) PARTITION BY RANGE (id);
          CREATE TABLE tgt1 PARTITION OF tgt FOR VALUES FROM (1) TO (10)`;

          // The same, and `src` with a foreign key to `tgt`, which PostgreSQL copies onto `src` once
          // for each partition of `tgt`
          const POINTED_AT = `${TARGET}; CREATE TABLE src (t int REFERENCES tgt (id))`;

          test('tells a new partition of the target as a table added, and no key on the source', async () => {
            const { connection, sql } = await freshDatabase();
            await sql.query(POINTED_AT);

            const changes = await migrate(
              sql,
              connection,
              'CREATE TABLE tgt2 PARTITION OF tgt FOR VALUES FROM (10) TO (20)'
            );

            expect(changes).toEqual([
              { type: 'table-added', table: TGT2, tableKind: 'table', parent: TGT }
            ]);
          });

          test('tells a partition of the target detached, and no key removed on the source', async () => {
            const { connection, sql } = await freshDatabase();
            await sql.query(POINTED_AT);

            const changes = await migrate(sql, connection, 'ALTER TABLE tgt DETACH PARTITION tgt1');

            expect(changes).toEqual([{ type: 'partition-detached', table: TGT1, parent: TGT }]);
          });

          test('tells a table attached to the target, and no key added on the source', async () => {
            const { connection, sql } = await freshDatabase();
            await sql.query(`${POINTED_AT}; CREATE TABLE tgt2 (id int PRIMARY KEY)`);

            const changes = await migrate(
              sql,
              connection,
              'ALTER TABLE tgt ATTACH PARTITION tgt2 FOR VALUES FROM (10) TO (20)'
            );

            expect(changes).toEqual([
              { type: 'partition-attached', table: TGT2, parent: TGT, bound: FROM_10_TO_20 }
            ]);
          });

          test('tells a partition of the target dropped as a table removed, and the key once', async () => {
            const { connection, sql } = await freshDatabase();
            await sql.query(POINTED_AT);

            // CASCADE, as PostgreSQL refuses the drop while the key on `src` depends on the
            // partition; it drops that key whole, so the key is told removed once, not its copy too
            // (as of PostgreSQL 16)
            const changes = await migrate(sql, connection, 'DROP TABLE tgt1 CASCADE');

            expect(changes).toEqual([
              {
                type: 'constraint-removed',
                table: { namespace: 'public', name: 'src' },
                constraint: expect.objectContaining({ name: 'src_t_fkey', kind: 'foreign-key' })
              },
              { type: 'table-removed', table: TGT1, tableKind: 'table', parent: TGT }
            ]);
          });

          describe('when the source is partitioned as well', () => {
            // The same, with the foreign key on a partitioned `src`, which copies it onto its
            // partition `src1`, and a table `tgt2` to attach
            const BOTH = `${TARGET};
            CREATE TABLE src (id int, t int, PRIMARY KEY (id)) PARTITION BY RANGE (id);
            CREATE TABLE src1 PARTITION OF src FOR VALUES FROM (1) TO (10);
            ALTER TABLE src ADD FOREIGN KEY (t) REFERENCES tgt (id);
            CREATE TABLE tgt2 (id int PRIMARY KEY)`;

            test('tells a table attached to the target, and no key on either source table', async () => {
              const { connection, sql } = await freshDatabase();
              await sql.query(BOTH);

              const changes = await migrate(
                sql,
                connection,
                'ALTER TABLE tgt ATTACH PARTITION tgt2 FOR VALUES FROM (10) TO (20)'
              );

              expect(changes).toEqual([
                { type: 'partition-attached', table: TGT2, parent: TGT, bound: FROM_10_TO_20 }
              ]);
            });

            test('tells a partition of the target detached, and no key on either source table', async () => {
              const { connection, sql } = await freshDatabase();
              await sql.query(BOTH);

              const changes = await migrate(
                sql,
                connection,
                'ALTER TABLE tgt DETACH PARTITION tgt1'
              );

              expect(changes).toEqual([{ type: 'partition-detached', table: TGT1, parent: TGT }]);
            });

            test('tells the source’s partition detached, its copy of the key becoming its own', async () => {
              const { connection, sql } = await freshDatabase();
              await sql.query(BOTH);

              const changes = await migrate(
                sql,
                connection,
                'ALTER TABLE src DETACH PARTITION src1'
              );

              expect(changes).toEqual([
                {
                  type: 'partition-detached',
                  table: { namespace: 'public', name: 'src1' },
                  parent: { namespace: 'public', name: 'src' }
                }
              ]);
            });
          });
        });

        test('tells the middle partition detached, and nothing for its own partition or keys', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE top (id int PRIMARY KEY, x int) PARTITION BY RANGE (id);
          CREATE INDEX top_x ON top (x);
          CREATE TABLE mid PARTITION OF top FOR VALUES FROM (1) TO (100) PARTITION BY RANGE (id);
          CREATE TABLE leaf PARTITION OF mid FOR VALUES FROM (1) TO (10)`);

          const changes = await migrate(sql, connection, 'ALTER TABLE top DETACH PARTITION mid');

          expect(changes).toEqual([
            {
              type: 'partition-detached',
              table: { namespace: 'public', name: 'mid' },
              parent: { namespace: 'public', name: 'top' }
            }
          ]);
        });

        test('tells a detached partition’s renamed copy of an index as a rename beside the detach', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(PARENT_WITH_PARTITION);

          // The copy is told by its oid, which the rename keeps: a copy that becomes the table's own
          // under another name is not an index added, and as the table's own it is renamed like any
          const changes = await migrate(
            sql,
            connection,
            'ALTER TABLE p DETACH PARTITION p1; ALTER INDEX p1_x_idx RENAME TO p1_renamed'
          );

          expect(changes).toEqual([
            { type: 'partition-detached', table: P1, parent: P },
            {
              type: 'index-renamed',
              table: P1,
              oid: expect.any(Number),
              before: 'p1_x_idx',
              after: 'p1_renamed'
            }
          ]);
        });

        test('tells a parent only renamed as a rename, its partitions unchanged', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(PARENT_WITH_PARTITION);

          const changes = await migrate(sql, connection, 'ALTER TABLE p RENAME TO p_new');

          expect(changes).toEqual([
            { type: 'table-renamed', before: P, after: { namespace: 'public', name: 'p_new' } }
          ]);
        });

        test('tells a parent made again under its name as another one, the partition moved to it', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (id int NOT NULL) PARTITION BY RANGE (id);
          CREATE TABLE p1 PARTITION OF p FOR VALUES FROM (1) TO (10)`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE p DETACH PARTITION p1;
          ALTER TABLE p RENAME TO p_old;
          CREATE TABLE p (id int NOT NULL) PARTITION BY RANGE (id);
          ALTER TABLE p ATTACH PARTITION p1 FOR VALUES FROM (1) TO (10)`
          );

          expect(changes).toEqual([
            { type: 'table-added', table: P, tableKind: 'partitioned' },
            { type: 'partition-detached', table: P1, parent: P },
            { type: 'partition-attached', table: P1, parent: P, bound: FROM_1_TO_10 },
            { type: 'table-renamed', before: P, after: { namespace: 'public', name: 'p_old' } }
          ]);
        });

        describe('across two databases, by name', () => {
          // A parent with a primary key, and `p1` as a partition of it or as a table of its own
          const PARENT = 'CREATE TABLE p (id int PRIMARY KEY) PARTITION BY RANGE (id);';
          const ATTACHED = `${PARENT} CREATE TABLE p1 PARTITION OF p FOR VALUES FROM (1) TO (10)`;
          const OWN = `${PARENT} CREATE TABLE p1 (id int PRIMARY KEY)`;

          test('tells a partition attached in the second database, and no key', async () => {
            expect(await across(OWN, ATTACHED)).toEqual([
              { type: 'partition-attached', table: P1, parent: P, bound: FROM_1_TO_10 }
            ]);
          });

          test('tells a partition detached in the second database, and no key', async () => {
            expect(await across(ATTACHED, OWN)).toEqual([
              { type: 'partition-detached', table: P1, parent: P }
            ]);
          });

          test('tells nothing when both have it attached with the same bounds', async () => {
            expect(await across(ATTACHED, ATTACHED)).toEqual([]);
          });

          test('tells one change of bounds when one database covers 1 to 10 and the other 1 to 20', async () => {
            const wider = `${PARENT} CREATE TABLE p1 PARTITION OF p FOR VALUES FROM (1) TO (20)`;

            expect(await across(ATTACHED, wider)).toEqual([
              {
                type: 'partition-bound-changed',
                table: P1,
                parent: P,
                bound: { before: FROM_1_TO_10, after: FROM_1_TO_20 },
                // The bound's constant, the one number that differs
                differences: [{ part: 'bound', kind: 'constant', before: '10', after: '20' }]
              }
            ]);
          });
        });
      });

      describe('enum types', () => {
        // The type the changes below are about
        const mood = { namespace: 'public', name: 'mood' };

        test('adds a label after and before others, with its place', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad', 'happy')`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TYPE mood ADD VALUE 'ok' AFTER 'sad';
          ALTER TYPE mood ADD VALUE 'down' BEFORE 'sad'`
          );

          expect(changes).toEqual([
            { type: 'enum-label-added', enumType: mood, label: 'down', index: 0, precededBy: null },
            { type: 'enum-label-added', enumType: mood, label: 'ok', index: 2, precededBy: 'sad' }
          ]);
        });

        test('reports one label rename, and no reorder, when a label is renamed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy')`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TYPE mood RENAME VALUE 'ok' TO 'fine'`
          );

          expect(changes).toEqual([
            {
              type: 'enum-label-renamed',
              enumType: mood,
              oid: expect.any(Number),
              before: 'ok',
              after: 'fine'
            }
          ]);
        });

        test('tells a type renamed and a label added at once', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad')`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TYPE mood RENAME TO feeling; ALTER TYPE feeling ADD VALUE 'happy'`
          );

          expect(changes.map((c) => c.type)).toEqual(['enum-renamed', 'enum-label-added']);
        });

        test('tells a type moved to another schema', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad'); CREATE SCHEMA other`);

          const changes = await migrate(sql, connection, 'ALTER TYPE mood SET SCHEMA other');

          expect(changes).toEqual([
            { type: 'enum-moved', before: mood, after: { namespace: 'other', name: 'mood' } }
          ]);
        });

        test('adds and removes a type, with its labels, before the tables', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE gone AS ENUM ('x', 'y')`);

          const changes = await migrate(
            sql,
            connection,
            `DROP TYPE gone; CREATE TYPE fresh AS ENUM ('z'); CREATE TABLE t (a int)`
          );

          expect(changes).toEqual([
            {
              type: 'enum-added',
              enumType: { namespace: 'public', name: 'fresh' },
              labels: ['z']
            },
            {
              type: 'enum-removed',
              enumType: { namespace: 'public', name: 'gone' },
              labels: ['x', 'y']
            },
            { type: 'table-added', table: { namespace: 'public', name: 't' }, tableKind: 'table' }
          ]);
        });

        test('tells a type dropped and made again with its labels, the column moved, as nothing', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad', 'ok'); CREATE TABLE t (m mood)`);

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t ALTER COLUMN m TYPE text;
          DROP TYPE mood;
          CREATE TYPE mood AS ENUM ('sad', 'ok');
          ALTER TABLE t ALTER COLUMN m TYPE mood USING m::mood`
          );

          expect(changes).toEqual([]);
        });

        describe("Prisma's removal of a label, the type made again and renamed", () => {
          // The table the recipe runs on in the first test: an enum column with a default, and one
          // of arrays
          const SETUP = `CREATE TYPE r AS ENUM ('a', 'b', 'c');
          CREATE TABLE t (id int, role r NOT NULL DEFAULT 'a', roles r[])`;

          // The one change the recipe makes: the label c removed from r
          const LABEL_REMOVED = {
            type: 'enum-label-removed',
            enumType: { namespace: 'public', name: 'r' },
            label: 'c',
            index: 2
          } as const;

          // The recipe as Prisma writes it, with the statements moving the array column left to
          // the test
          function recipe(arrayColumn: string) {
            return `BEGIN;
            CREATE TYPE r_new AS ENUM ('a', 'b');
            ALTER TABLE t ALTER COLUMN role DROP DEFAULT;
            ALTER TABLE t ALTER COLUMN role TYPE r_new USING (role::text::r_new);
            ${arrayColumn}
            ALTER TYPE r RENAME TO r_old;
            ALTER TYPE r_new RENAME TO r;
            DROP TYPE r_old;
            ALTER TABLE t ALTER COLUMN role SET DEFAULT 'a';
            COMMIT;`;
          }

          test('is told as that label removed, and no column change', async () => {
            const { connection, sql } = await freshDatabase();
            await sql.query(SETUP);

            // The array column moves to the new type as the enum column does, before the rename
            const changes = await migrate(
              sql,
              connection,
              recipe(
                'ALTER TABLE t ALTER COLUMN roles TYPE r_new[] USING (roles::text[]::r_new[]);'
              )
            );

            expect(changes).toEqual([LABEL_REMOVED]);
          });

          test('is told the same without an array column', async () => {
            const { connection, sql } = await freshDatabase();
            await sql.query(`CREATE TYPE r AS ENUM ('a', 'b', 'c');
            CREATE TABLE t (id int, role r NOT NULL DEFAULT 'a')`);

            const changes = await migrate(sql, connection, recipe(''));

            expect(changes).toEqual([LABEL_REMOVED]);
          });
        });

        test('still tells a type change that prints the same, a domain made again over another type', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE DOMAIN d AS int; CREATE TABLE t (c d)');

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t ALTER COLUMN c TYPE int;
          DROP DOMAIN d;
          CREATE DOMAIN d AS bigint;
          ALTER TABLE t ALTER COLUMN c TYPE d USING c::bigint`
          );

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 't' },
              column: { name: 'c' },
              fields: { type: { before: 'public.d', after: 'public.d' } },
              typeOver: { before: 'integer', after: 'bigint' },
              notNull: false
            }
          ]);
        });

        test('names a modifier of the base a domain made again changes', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE DOMAIN d AS varchar(5); CREATE TABLE t (c d)');

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t ALTER COLUMN c TYPE varchar;
          DROP DOMAIN d;
          CREATE DOMAIN d AS varchar(9);
          ALTER TABLE t ALTER COLUMN c TYPE d`
          );

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 't' },
              column: { name: 'c' },
              fields: { type: { before: 'public.d', after: 'public.d' } },
              typeOver: { before: 'character varying(5)', after: 'character varying(9)' },
              notNull: false
            }
          ]);
        });

        test('names the chain of a domain over a domain, and an array of a domain', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            'CREATE DOMAIN d1 AS int; CREATE DOMAIN d2 AS d1; CREATE TABLE t (c d2, a d1[])'
          );

          const changes = await migrate(
            sql,
            connection,
            `ALTER TABLE t ALTER c TYPE int, ALTER a TYPE int[];
          DROP DOMAIN d2; DROP DOMAIN d1;
          CREATE DOMAIN d1 AS bigint; CREATE DOMAIN d2 AS d1;
          ALTER TABLE t ALTER c TYPE d2 USING c::d2, ALTER a TYPE d1[] USING a::d1[]`
          );

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 't' },
              column: { name: 'c' },
              fields: { type: { before: 'public.d2', after: 'public.d2' } },
              typeOver: { before: 'public.d1 over integer', after: 'public.d1 over bigint' },
              notNull: false
            },
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 't' },
              column: { name: 'a' },
              fields: { type: { before: 'public.d1[]', after: 'public.d1[]' } },
              typeOver: { before: 'integer', after: 'bigint' },
              notNull: false
            }
          ]);
        });

        test('gives a type that is not a domain no base', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (c int)');

          const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER c TYPE bigint');

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 't' },
              column: { name: 'c' },
              fields: { type: { before: 'integer', after: 'bigint' } },
              notNull: false
            }
          ]);
        });

        test('gives a column moved off a domain no base, as its two names already differ', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE DOMAIN d AS int; CREATE TABLE t (c d)');

          const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER c TYPE bigint');

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 't' },
              column: { name: 'c' },
              fields: { type: { before: 'public.d', after: 'bigint' } },
              notNull: false
            }
          ]);
        });

        describe('a domain made again under its name', () => {
          // The columns a migration changes the type of, by name
          const retyped = (changes: Change[]) =>
            changes.flatMap((change) =>
              change.type === 'column-changed' && change.fields.type !== undefined
                ? [change.column.name]
                : []
            );

          test.each([
            [
              'over integer, with an array of it',
              'CREATE DOMAIN d AS integer CHECK (VALUE > 0); CREATE TABLE t (x d, y d[])',
              `ALTER TABLE t ALTER x TYPE integer, ALTER y TYPE integer[]; DROP DOMAIN d;
              CREATE DOMAIN d AS integer CHECK (VALUE > 1);
              ALTER TABLE t ALTER x TYPE d USING x::d, ALTER y TYPE d[] USING y::d[]`
            ],
            [
              'with a default, a check and an index on its column',
              `CREATE DOMAIN d AS text;
              CREATE TABLE t (x d DEFAULT 'a'::d, CONSTRAINT t_x CHECK (x <> 'z'::d));
              CREATE INDEX t_x_i ON t (x)`,
              `ALTER TABLE t ALTER x DROP DEFAULT; ALTER TABLE t DROP CONSTRAINT t_x;
              ALTER TABLE t ALTER x TYPE text; DROP DOMAIN d; CREATE DOMAIN d AS text;
              ALTER TABLE t ALTER x TYPE d USING x::d; ALTER TABLE t ALTER x SET DEFAULT 'a'::d;
              ALTER TABLE t ADD CONSTRAINT t_x CHECK (x <> 'z'::d)`
            ],
            [
              'over a domain made again too',
              'CREATE DOMAIN d1 AS integer; CREATE DOMAIN d2 AS d1; CREATE TABLE t (x d2)',
              `ALTER TABLE t ALTER x TYPE integer; DROP DOMAIN d2; DROP DOMAIN d1;
              CREATE DOMAIN d1 AS integer; CREATE DOMAIN d2 AS d1;
              ALTER TABLE t ALTER x TYPE d2 USING x::d2`
            ],
            [
              'renamed away and dropped, another made under its name',
              'CREATE DOMAIN d AS integer; CREATE TABLE t (x d)',
              `ALTER DOMAIN d RENAME TO d_old; CREATE DOMAIN d AS integer;
              ALTER TABLE t ALTER x TYPE d USING x::d; DROP DOMAIN d_old`
            ],
            [
              'in another schema',
              'CREATE SCHEMA o; CREATE DOMAIN o.d AS integer; CREATE TABLE t (x o.d)',
              `ALTER TABLE t ALTER x TYPE integer; DROP DOMAIN o.d; CREATE DOMAIN o.d AS integer;
              ALTER TABLE t ALTER x TYPE o.d USING x::o.d`
            ]
          ])('tells a domain %s as no change', async (_case, setup, migration) => {
            const { connection, sql } = await freshDatabase();
            await sql.query(setup);

            const changes = await migrate(sql, connection, migration);

            expect(changes).toEqual([]);
          });

          test('tells a label removed from the enum type under it as that label alone', async () => {
            const { connection, sql } = await freshDatabase();
            await sql.query(`CREATE TYPE s AS ENUM ('a', 'b', 'c'); CREATE DOMAIN sd AS s;
            CREATE TABLE t (x sd, xs sd[], e s)`);

            // As a migration must when a domain is over the type: the columns to text, the domain
            // and the type dropped, both made again without the label, the columns moved back
            const changes = await migrate(
              sql,
              connection,
              `ALTER TABLE t ALTER x TYPE text, ALTER xs TYPE text[], ALTER e TYPE text;
              DROP DOMAIN sd; DROP TYPE s;
              CREATE TYPE s AS ENUM ('a', 'b'); CREATE DOMAIN sd AS s;
              ALTER TABLE t ALTER x TYPE sd USING x::sd, ALTER xs TYPE sd[] USING xs::sd[],
                ALTER e TYPE s USING e::s`
            );

            expect(changes).toEqual([
              {
                type: 'enum-label-removed',
                enumType: { namespace: 'public', name: 's' },
                label: 'c',
                index: 2
              }
            ]);
          });

          test.each([
            [
              'over another modifier',
              'CREATE DOMAIN d AS varchar(5); CREATE TABLE t (x d)',
              `ALTER TABLE t ALTER x TYPE text; DROP DOMAIN d; CREATE DOMAIN d AS varchar(9);
              ALTER TABLE t ALTER x TYPE d USING x::d`
            ],
            [
              'over a composite type made again',
              'CREATE TYPE c AS (a int); CREATE DOMAIN dc AS c; CREATE TABLE t (x dc)',
              `ALTER TABLE t ALTER x TYPE text USING x::text; DROP DOMAIN dc; DROP TYPE c;
              CREATE TYPE c AS (a int, b int); CREATE DOMAIN dc AS c;
              ALTER TABLE t ALTER x TYPE dc USING x::dc`
            ],
            [
              'over an enum type renamed away that a column still uses',
              `CREATE TYPE s AS ENUM ('a'); CREATE DOMAIN sd AS s; CREATE TABLE t (x sd, keep s)`,
              `ALTER TABLE t ALTER x TYPE text; DROP DOMAIN sd; ALTER TYPE s RENAME TO s_old;
              CREATE TYPE s AS ENUM ('a'); CREATE DOMAIN sd AS s;
              ALTER TABLE t ALTER x TYPE sd USING x::sd`
            ],
            [
              'renamed away while a column still uses it',
              'CREATE DOMAIN d AS integer; CREATE TABLE t (x d, keep d)',
              `ALTER DOMAIN d RENAME TO d_old; CREATE DOMAIN d AS integer;
              ALTER TABLE t ALTER x TYPE d USING x::d`
            ]
          ])(
            'still tells a domain made again %s as a type change',
            async (_case, setup, migration) => {
              const { connection, sql } = await freshDatabase();
              await sql.query(setup);

              const changes = await migrate(sql, connection, migration);

              expect(retyped(changes)).toEqual(['x']);
            }
          );
        });
      });

      describe('a type an extension made, across two databases', () => {
        // A table whose columns are of the types `citext` makes, in the schema given: as on a
        // platform that keeps extensions in a schema of their own, or as a migration's bare
        // CREATE EXTENSION makes it in `public`
        function citextIn(schema: string): string {
          const made = schema === 'public' ? '' : `CREATE SCHEMA ${schema};`;
          return `${made} CREATE EXTENSION citext SCHEMA ${schema};
          CREATE TABLE users (email ${schema}.citext, tags ${schema}.citext[])`;
        }

        test('tells no change when the extension sits in another schema', async () => {
          expect(await across(citextIn('extensions'), citextIn('public'))).toEqual([]);
        });

        test('still tells a column of another type, printed as each database prints it', async () => {
          const changes = await across(
            citextIn('extensions'),
            'CREATE TABLE users (email text, tags text[])'
          );

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 'users' },
              column: { name: 'email' },
              fields: { type: { before: 'extensions.citext', after: 'text' } },
              differences: [
                { part: 'type', kind: 'type', before: 'extensions.citext', after: 'text' }
              ],
              notNull: false
            },
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 'users' },
              column: { name: 'tags' },
              fields: { type: { before: 'extensions.citext[]', after: 'text[]' } },
              differences: [
                { part: 'type', kind: 'type', before: 'extensions.citext[]', after: 'text[]' }
              ],
              notNull: false
            }
          ]);
        });

        // The enum type itself is compared too, as one removed and one added, so only the
        // column's change is looked for
        test('still tells a type a person made in another schema', async () => {
          const changes = await across(
            `CREATE SCHEMA extensions; CREATE TYPE extensions.mood AS ENUM ('ok');
            CREATE TABLE users (feel extensions.mood)`,
            "CREATE TYPE mood AS ENUM ('ok'); CREATE TABLE users (feel mood)"
          );

          expect(changes).toContainEqual({
            type: 'column-changed',
            table: { namespace: 'public', name: 'users' },
            column: { name: 'feel' },
            fields: { type: { before: 'extensions.mood', after: 'public.mood' } },
            differences: [
              { part: 'type', kind: 'type', before: 'extensions.mood', after: 'public.mood' }
            ],
            notNull: false
          });
        });
      });

      describe('a domain over another type, across two databases', () => {
        test('names the base of each side in the type change and its difference', async () => {
          const changes = await across(
            'CREATE DOMAIN d AS int; CREATE TABLE t (c d)',
            'CREATE DOMAIN d AS bigint; CREATE TABLE t (c d)'
          );

          expect(changes).toContainEqual({
            type: 'column-changed',
            table: { namespace: 'public', name: 't' },
            column: { name: 'c' },
            fields: { type: { before: 'public.d', after: 'public.d' } },
            typeOver: { before: 'integer', after: 'bigint' },
            differences: [
              {
                part: 'type',
                kind: 'type',
                before: 'public.d (over integer)',
                after: 'public.d (over bigint)'
              }
            ],
            notNull: false
          });
        });
      });

      describe('a default and a generated expression, across two databases', () => {
        // The SQL of a platform's database: `citext` and `uuid-ossp` in the schema given, a
        // person's own `norm` in the schema `normSchema`, and a table whose columns call them
        function platformIn(extensionSchema: string, normSchema = 'public'): string {
          const schemas = [...new Set([extensionSchema, normSchema])]
            .filter((schema) => schema !== 'public')
            .map((schema) => `CREATE SCHEMA ${schema};`)
            .join(' ');
          return `${schemas}
          CREATE EXTENSION citext SCHEMA ${extensionSchema};
          CREATE EXTENSION "uuid-ossp" SCHEMA ${extensionSchema};
          CREATE EXTENSION unaccent SCHEMA ${extensionSchema};
          CREATE FUNCTION ${normSchema}.norm(text) RETURNS text LANGUAGE sql IMMUTABLE
            AS 'SELECT lower($1)';
          CREATE TABLE users (
            name text,
            uid uuid DEFAULT ${extensionSchema}.uuid_generate_v4(),
            email ${extensionSchema}.citext DEFAULT ''::${extensionSchema}.citext,
            plain text DEFAULT ${extensionSchema}.unaccent(
              '${extensionSchema}.unaccent'::regdictionary, 'x'),
            slug text GENERATED ALWAYS AS (${normSchema}.norm(name)) STORED
          )`;
        }

        test('tells no change when the extensions sit in another schema', async () => {
          expect(await across(platformIn('extensions'), platformIn('public'))).toEqual([]);
        });

        test('tells no change for a schema of another function the tables do not use', async () => {
          // `aaa` is neither read nor an extension's schema, so its `norm` is no part of either
          const other = `${platformIn('public')};
          CREATE SCHEMA aaa;
          CREATE FUNCTION aaa.norm(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT $1'`;

          expect(await across(platformIn('extensions'), other)).toEqual([]);
        });

        test('tells a sequence a default names moved to another schema', async () => {
          const table = (schema: string) => `CREATE SCHEMA app; CREATE SEQUENCE ${schema}.ids;
          CREATE TABLE app.t (id text DEFAULT (nextval('${schema}.ids'::regclass))::text)`;

          const changes = await across(table('app'), table('public'));

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'app', name: 't' },
              column: { name: 'id' },
              fields: {
                default: {
                  before: "(nextval('app.ids'::regclass))::text",
                  after: "(nextval('public.ids'::regclass))::text"
                }
              },
              // The sequence the default names, as the relation each database holds
              differences: [
                { part: 'default', kind: 'relation', before: 'app.ids', after: 'public.ids' }
              ]
            }
          ]);
        });

        test('tells a function of a person’s moved to the schema of the extensions', async () => {
          const changes = await across(
            platformIn('extensions', 'extensions'),
            platformIn('extensions')
          );

          expect(changes).toEqual([
            {
              type: 'column-changed',
              table: { namespace: 'public', name: 'users' },
              column: { name: 'slug' },
              fields: {
                generated: { before: 'extensions.norm(name)', after: 'public.norm(name)' }
              },
              differences: [
                {
                  part: 'generated',
                  kind: 'calls',
                  before: 'extensions.norm(text)',
                  after: 'public.norm(text)'
                }
              ],
              generation: { kind: 'stored', expression: 'public.norm(name)', notNull: false }
            }
          ]);
        });
      });

      // A column's type, default and generation expression, and a partition's bound, are the
      // same in two databases when they name the same objects, whatever the ids, the column
      // numbers and the schemas of the extensions are, and are not when a name stands for another
      // object (as of 2026-12-10)
      describe('what a column and a partition bound name, across two databases', () => {
        const users = { namespace: 'public', name: 'users' };

        // The column changes of a list of changes, each as its column's name and the fields
        function columnChanges(changes: Change[]) {
          return changes.flatMap((change) =>
            change.type === 'column-changed'
              ? [[change.column.name, Object.keys(change.fields)]]
              : []
          );
        }

        describe('are the same when they only sit in another schema', () => {
          // Each case: what it checks, and the SQL made on both sides
          const cases: [string, string][] = [
            ['a citext column (P01)', 'CREATE TABLE users (id int, code citext)'],
            ['a citext array column (P02)', 'CREATE TABLE users (id int, codes citext[])'],
            [
              'a domain over citext (P03)',
              `CREATE DOMAIN public.email_d AS citext CHECK (VALUE <> '');
              CREATE TABLE users (id int, email public.email_d)`
            ],
            [
              'a default that calls an extension’s function (P04)',
              'CREATE TABLE users (id uuid DEFAULT uuid_generate_v4())'
            ],
            [
              'a generated column that calls an extension’s function (P05)',
              `CREATE TABLE users (name text,
                s real GENERATED ALWAYS AS (similarity(name, 'x')) STORED)`
            ],
            [
              'a serial column, whose default names its sequence (P14)',
              'CREATE TABLE users (id serial)'
            ],
            [
              'a default that is a constant of a person’s enum (P15)',
              `CREATE TYPE public.status AS ENUM ('active', 'gone');
              CREATE TABLE users (s public.status DEFAULT 'active')`
            ],
            [
              'a default that is a constant of a composite and of a range type (P18)',
              `CREATE TYPE public.pair AS (a int, b text);
              CREATE TYPE public.span AS RANGE (subtype = int4);
              CREATE TABLE users (p public.pair DEFAULT '(1,x)'::public.pair,
                s public.span DEFAULT '[1,5)'::public.span)`
            ],
            [
              'a default and a cast that name an extension’s type (X11)',
              "CREATE TABLE users (code citext DEFAULT ''::citext, name text DEFAULT 'x'::citext)"
            ],
            [
              'a person’s function of an extension function’s name in another schema (X14)',
              `CREATE FUNCTION app.uuid_generate_v4() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
              CREATE TABLE users (id uuid DEFAULT uuid_generate_v4())`
            ],
            [
              'a partitioned table of citext bounds (X30)',
              `CREATE TABLE users (code citext, d int) PARTITION BY LIST (code);
              CREATE TABLE users_a PARTITION OF users FOR VALUES IN ('a')`
            ]
          ];

          test.each(cases)('%s', async (_name, sql) => {
            expect(await acrossPlatforms(sql)).toEqual([]);
          });

          test('whatever column numbers a column dropped on one side leaves the others (P16)', async () => {
            const base = `a int, code citext, id uuid DEFAULT uuid_generate_v4(),
              g int GENERATED ALWAYS AS (a * 2) STORED`;
            const changes = await acrossPlatforms(
              `CREATE TABLE users (${base})`,
              `CREATE TABLE users (junk int, ${base}); ALTER TABLE users DROP COLUMN junk`
            );

            expect(changes).toEqual([]);
          });
        });

        describe('differ when a name stands for another object', () => {
          test('a person’s enum in `public` against one in `app` (D02, a type of the same name)', async () => {
            const changes = await across(
              `CREATE SCHEMA app; CREATE TYPE public.status AS ENUM ('a');
              CREATE TABLE users (s public.status)`,
              `CREATE SCHEMA app; CREATE TYPE app.status AS ENUM ('a');
              CREATE TABLE users (s app.status)`
            );

            expect(columnChanges(changes)).toEqual([['s', ['type']]]);
          });

          test('citext against text (D04)', async () => {
            const changes = await acrossPlatforms(
              'CREATE TABLE users (code citext)',
              'CREATE TABLE users (code text)'
            );

            expect(changes).toEqual([
              {
                type: 'column-changed',
                table: users,
                column: { name: 'code' },
                fields: { type: { before: 'public.citext', after: 'text' } },
                differences: [
                  { part: 'type', kind: 'type', before: 'public.citext', after: 'text' }
                ],
                notNull: false
              }
            ]);
          });

          test('another modifier of the type', async () => {
            const changes = await across(
              'CREATE TABLE users (name varchar(20))',
              'CREATE TABLE users (name varchar(30))'
            );

            expect(changes).toEqual([
              {
                type: 'column-changed',
                table: users,
                column: { name: 'name' },
                fields: {
                  type: { before: 'character varying(20)', after: 'character varying(30)' }
                },
                differences: [
                  {
                    part: 'type',
                    kind: 'type',
                    before: 'character varying(20)',
                    after: 'character varying(30)'
                  }
                ],
                notNull: false
              }
            ]);
          });

          test('a person’s collation of the column in `public` against one in `app` (X41)', async () => {
            const made = (schema: string) => `CREATE SCHEMA app;
              CREATE COLLATION ${schema}.c2 FROM "C";
              CREATE TABLE users (name text COLLATE ${schema}.c2)`;

            const changes = await across(made('public'), made('app'));

            expect(columnChanges(changes)).toEqual([['name', ['collation']]]);
          });

          test('a default of one text against another (D05)', async () => {
            const changes = await across(
              "CREATE TABLE users (v text DEFAULT 'a')",
              "CREATE TABLE users (v text DEFAULT 'b')"
            );

            expect(changes).toEqual([
              {
                type: 'column-changed',
                table: users,
                column: { name: 'v' },
                fields: { default: { before: "'a'::text", after: "'b'::text" } },
                differences: [{ part: 'default', kind: 'constant', before: "'a'", after: "'b'" }]
              }
            ]);
          });

          test('a generation expression of one factor against another', async () => {
            const made = (factor: number) =>
              `CREATE TABLE users (a int, b int GENERATED ALWAYS AS (a * ${factor}) STORED)`;

            const changes = await across(made(2), made(3));

            expect(columnChanges(changes)).toEqual([['b', ['generated']]]);
          });

          test('a default that calls one sequence against another (D10)', async () => {
            const made = (sequence: string) => `CREATE SEQUENCE a_seq; CREATE SEQUENCE b_seq;
              CREATE TABLE users (id bigint DEFAULT nextval('${sequence}'))`;

            const changes = await across(made('a_seq'), made('b_seq'));

            expect(changes).toEqual([
              {
                type: 'column-changed',
                table: users,
                column: { name: 'id' },
                fields: {
                  default: {
                    before: "nextval('public.a_seq'::regclass)",
                    after: "nextval('public.b_seq'::regclass)"
                  }
                },
                differences: [
                  {
                    part: 'default',
                    kind: 'relation',
                    before: 'public.a_seq',
                    after: 'public.b_seq'
                  }
                ]
              }
            ]);
          });

          test('a default that calls a sequence in `public` against one in `app` (X20)', async () => {
            const made = (schema: string) => `CREATE SCHEMA app;
              CREATE SEQUENCE public.s; CREATE SEQUENCE app.s;
              CREATE TABLE users (id bigint DEFAULT nextval('${schema}.s'))`;

            const changes = await across(made('public'), made('app'));

            expect(columnChanges(changes)).toEqual([['id', ['default']]]);
          });

          test('a serial column whose sequence a renamed table left by its old name', async () => {
            const changes = await across(
              'CREATE TABLE users (id serial)',
              'CREATE TABLE old_users (id serial); ALTER TABLE old_users RENAME TO users'
            );

            expect(changes).toEqual([
              {
                type: 'column-changed',
                table: users,
                column: { name: 'id' },
                fields: {
                  default: {
                    before: "nextval('public.users_id_seq'::regclass)",
                    after: "nextval('public.old_users_id_seq'::regclass)"
                  }
                },
                differences: [
                  {
                    part: 'default',
                    kind: 'relation',
                    before: 'public.users_id_seq',
                    after: 'public.old_users_id_seq'
                  }
                ]
              }
            ]);
          });

          test('a person’s function of an extension function’s name that a default calls (printed alike)', async () => {
            const changes = await acrossPlatforms(
              'CREATE TABLE users (id uuid DEFAULT uuid_generate_v4())',
              `CREATE FUNCTION public.uuid_generate_v4() RETURNS uuid LANGUAGE sql
                AS 'SELECT NULL::uuid';
              CREATE TABLE users (id uuid DEFAULT uuid_generate_v4())`
            );

            expect(changes).toEqual([
              {
                type: 'column-changed',
                table: users,
                column: { name: 'id' },
                fields: {
                  default: {
                    before: 'public.uuid_generate_v4()',
                    after: 'public.uuid_generate_v4()'
                  }
                },
                // Both print alike: only whose each is tells them apart, the person's against the
                // extension's
                differences: [
                  {
                    part: 'default',
                    kind: 'uses',
                    before: 'uuid_generate_v4() of uuid-ossp',
                    after: 'uuid_generate_v4() of your own (public)'
                  }
                ]
              }
            ]);
          });

          test('a person’s function that shadows an extension’s in a generation expression (D08)', async () => {
            const table = `CREATE TABLE users (name text,
              s real GENERATED ALWAYS AS (similarity(name, 'x')) STORED)`;

            const changes = await acrossPlatforms(
              table,
              `CREATE FUNCTION public.similarity(text, text) RETURNS real LANGUAGE sql IMMUTABLE
                AS 'SELECT 0.5::real';
              ${table}`
            );

            expect(columnChanges(changes)).toEqual([['s', ['generated']]]);
          });
        });

        describe('a column whose type differs', () => {
          test('lists its type alone when its default is printed alike, though the constant is of another type', async () => {
            const made = (type: string) => `CREATE TABLE users (guests ${type} DEFAULT 0)`;

            const changes = await across(made('smallint'), made('integer'));

            expect(columnChanges(changes)).toEqual([['guests', ['type']]]);
          });

          test('lists its default too when it is printed otherwise', async () => {
            const made = (type: string, value: number) =>
              `CREATE TABLE users (guests ${type} DEFAULT ${value})`;

            const changes = await across(made('smallint', 0), made('integer', 1));

            expect(columnChanges(changes)).toEqual([['guests', ['type', 'default']]]);
          });

          test('is the type’s drift and no refusal when its default holds a constant the CLI cannot read', async () => {
            // A constant of the type `aclitem`, which Bfloo refuses to read: it is not read, as the
            // type's drift already blocks
            const changes = await across(
              "CREATE TABLE users (acl aclitem DEFAULT 'postgres=r/postgres'::aclitem)",
              "CREATE TABLE users (acl text DEFAULT 'postgres=r/postgres')"
            );

            expect(columnChanges(changes)).toEqual([['acl', ['type', 'default']]]);
          });
        });

        describe('a domain', () => {
          // A table of one column of the domain given
          const made = (domain: string) => `${domain}; CREATE TABLE users (v d)`;

          test('is the same in both databases', async () => {
            const sql = made('CREATE DOMAIN d AS integer');

            expect(await across(sql, sql)).toEqual([]);
          });

          test('over integer differs from the same name over bigint', async () => {
            const changes = await across(
              made('CREATE DOMAIN d AS integer'),
              made('CREATE DOMAIN d AS bigint')
            );

            expect(columnChanges(changes)).toEqual([['v', ['type']]]);
          });

          test('over varchar(5) differs from the same name over varchar(6)', async () => {
            const changes = await across(
              made('CREATE DOMAIN d AS varchar(5)'),
              made('CREATE DOMAIN d AS varchar(6)')
            );

            expect(columnChanges(changes)).toEqual([['v', ['type']]]);
          });

          test('differs from an enum type of the same name', async () => {
            const changes = await across(
              made('CREATE DOMAIN d AS integer'),
              made("CREATE TYPE d AS ENUM ('a')")
            );

            expect(columnChanges(changes)).toEqual([['v', ['type']]]);
          });

          test('over citext is the same when the extension sits in another schema', async () => {
            const changes = await acrossPlatforms(made('CREATE DOMAIN d AS citext'));

            expect(changes).toEqual([]);
          });
        });

        describe('the bound of a partition', () => {
          const P = { namespace: 'public', name: 'p' };
          const P1 = { namespace: 'public', name: 'p1' };

          // The SQL of a parent partitioned as given, with one partition `p1` of the bound given
          const partitioned = (key: string, columns: string, bound: string) =>
            `CREATE TABLE p (${columns}) PARTITION BY ${key};
            CREATE TABLE p1 PARTITION OF p ${bound}`;

          // The change of the bounds of `p1`, and what differs: the items given, or the bounds
          // themselves as a `shape`
          const boundsChanged = (
            before: string,
            after: string,
            differences: Difference[] = [{ part: 'bound', kind: 'shape', before, after }]
          ): Change => ({
            type: 'partition-bound-changed',
            table: P1,
            parent: P,
            bound: { before, after },
            differences
          });

          // Each kind of bound: its parent's key and column, two bounds that differ, written as
          // PostgreSQL prints them, and what differs between them as told (the hash's modulus and
          // remainder are no constant, so its bounds are told whole)
          const kinds: [string, string, string, [string, string], Difference[] | undefined][] = [
            [
              'a date range',
              'RANGE (d)',
              'd date',
              [
                "FOR VALUES FROM ('2026-01-01') TO ('2026-02-01')",
                "FOR VALUES FROM ('2026-01-01') TO ('2026-03-01')"
              ],
              [{ part: 'bound', kind: 'constant', before: "'2026-02-01'", after: "'2026-03-01'" }]
            ],
            [
              'a list of text',
              'LIST (t)',
              't text',
              ["FOR VALUES IN ('a', 'b')", "FOR VALUES IN ('a', 'c')"],
              [{ part: 'bound', kind: 'constant', before: "'b'", after: "'c'" }]
            ],
            [
              'a hash',
              'HASH (id)',
              'id int',
              [
                'FOR VALUES WITH (modulus 4, remainder 0)',
                'FOR VALUES WITH (modulus 4, remainder 1)'
              ],
              undefined
            ]
          ];

          describe.each(kinds)('%s', (_name, key, columns, [first, second], told) => {
            test('is the same in both databases', async () => {
              const sql = partitioned(key, columns, first);

              expect(await across(sql, sql)).toEqual([]);
            });

            test('differs when the bounds do', async () => {
              const changes = await across(
                partitioned(key, columns, first),
                partitioned(key, columns, second)
              );

              expect(changes).toEqual([boundsChanged(first, second, told)]);
            });
          });

          // A bound of enum labels holds the label's id, which is another number in each database
          describe('a list of an enum’s labels', () => {
            const made = (label: string) =>
              `CREATE TYPE kind AS ENUM ('a', 'b');
              ${partitioned('LIST (k)', 'k kind', `FOR VALUES IN ('${label}')`)}`;

            test('is the same in both databases', async () => {
              expect(await across(made('a'), made('a'))).toEqual([]);
            });

            test('differs when the label does', async () => {
              expect(await across(made('a'), made('b'))).toEqual([
                boundsChanged("FOR VALUES IN ('a')", "FOR VALUES IN ('b')", [
                  {
                    part: 'bound',
                    kind: 'constant',
                    before: "'a' of public.kind",
                    after: "'b' of public.kind"
                  }
                ])
              ]);
            });

            test('differs when the enum is a person’s in another schema, a label of the same text', async () => {
              const changes = await across(
                `CREATE SCHEMA app; ${made('a')}`,
                `CREATE SCHEMA app; CREATE TYPE app.kind AS ENUM ('a', 'b');
                ${partitioned('LIST (k)', 'k app.kind', "FOR VALUES IN ('a')")}`
              );

              expect(changes.map((change) => change.type)).toContain('partition-bound-changed');
            });
          });
        });
      });

      describe('the key of a partitioned table, across two databases', () => {
        const EVENTS = { namespace: 'public', name: 'events' };

        // The SQL of the table `events` of the columns given, split by the key given
        const split = (columns: string, key: string) =>
          `CREATE TABLE events (${columns}) PARTITION BY ${key}`;

        // The change of the key of `events`, with the keys as PostgreSQL prints them and what
        // differs as told: the keys themselves, as a `shape`, unless the items are given
        const keyChanged = (
          before: string,
          after: string,
          differences: Difference[] = [{ part: 'key', kind: 'shape', before, after }]
        ): Change => ({
          type: 'partition-key-changed',
          table: EVENTS,
          partitionKey: { before, after },
          differences
        });

        test('tells a table split by another key as one change, with both keys as printed', async () => {
          const columns = 'created_at date, region text';

          const changes = await across(
            split(columns, 'RANGE (created_at)'),
            split(columns, 'LIST (region)')
          );

          expect(changes).toEqual([keyChanged('RANGE (created_at)', 'LIST (region)')]);
        });

        test('tells no change of the bounds of its partitions, so the family is one change', async () => {
          const columns = 'created_at date, region text';

          const changes = await across(
            `${split(columns, 'RANGE (created_at)')};
            CREATE TABLE events_2026 PARTITION OF events FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
            CREATE TABLE events_2027 PARTITION OF events FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');
            CREATE TABLE events_2028 PARTITION OF events FOR VALUES FROM ('2028-01-01') TO ('2029-01-01')`,
            `${split(columns, 'LIST (region)')};
            CREATE TABLE events_2026 PARTITION OF events FOR VALUES IN ('eu');
            CREATE TABLE events_2027 PARTITION OF events FOR VALUES IN ('us');
            CREATE TABLE events_2028 PARTITION OF events FOR VALUES IN ('asia')`
          );

          expect(changes).toEqual([keyChanged('RANGE (created_at)', 'LIST (region)')]);
        });

        test('tells a table split by another column as one change', async () => {
          const columns = 'a int, b int';

          const changes = await across(split(columns, 'RANGE (a)'), split(columns, 'RANGE (b)'));

          expect(changes).toEqual([keyChanged('RANGE (a)', 'RANGE (b)')]);
        });

        test('tells a key column of another type as another key, though both print alike', async () => {
          const changes = await across(
            split('id int', 'RANGE (id)'),
            split('id bigint', 'RANGE (id)')
          );

          // The operator class of the key follows the column's type, so the keys differ
          expect(changes.map((change) => change.type)).toEqual([
            'partition-key-changed',
            'column-changed'
          ]);
          expect(changes[0]).toEqual(
            keyChanged('RANGE (id)', 'RANGE (id)', [
              { part: 'key', kind: 'operator_class', before: 'int4_ops', after: 'int8_ops' }
            ])
          );
        });

        test('tells nothing for the same key', async () => {
          const sql = split('id int, region text', 'HASH (id)');

          expect(await across(sql, sql)).toEqual([]);
        });

        test('tells nothing for the same key over a column under another number', async () => {
          // A column dropped before `region` in one database gives it the number 3, not 2
          const dropped = `${split('junk int, id int, region text', 'LIST (region)')};
            ALTER TABLE events DROP COLUMN junk`;

          expect(await across(split('id int, region text', 'LIST (region)'), dropped)).toEqual([]);
        });

        test('tells nothing for a key over the same expression', async () => {
          const sql = split('name text', 'RANGE (lower(name))');

          expect(await across(sql, sql)).toEqual([]);
        });

        test('tells another expression as another key', async () => {
          const changes = await across(
            split('name text', 'RANGE (lower(name))'),
            split('name text', 'RANGE (upper(name))')
          );

          expect(changes).toEqual([
            keyChanged('RANGE (lower(name))', 'RANGE (upper(name))', [
              { part: 'key', kind: 'calls', before: 'lower(text)', after: 'upper(text)' }
            ])
          ]);
        });

        test('tells nothing for a key over a citext column when the extension sits in another schema', async () => {
          const made = 'CREATE TABLE events (tag citext) PARTITION BY LIST (tag)';

          expect(await acrossPlatforms(made)).toEqual([]);
        });

        test('tells nothing for a hash key over a citext column when the extension sits in another schema', async () => {
          const made = 'CREATE TABLE events (tag citext) PARTITION BY HASH (tag)';

          expect(await acrossPlatforms(made)).toEqual([]);
        });

        test('tells another operator class as another key', async () => {
          const columns = 'name text';

          const changes = await across(
            split(columns, 'RANGE (name)'),
            split(columns, 'RANGE (name text_pattern_ops)')
          );

          expect(changes).toEqual([
            keyChanged('RANGE (name)', 'RANGE (name text_pattern_ops)', [
              { part: 'key', kind: 'operator_class', before: 'text_ops', after: 'text_pattern_ops' }
            ])
          ]);
        });

        test('tells a collation as another key', async () => {
          const columns = 'name text';

          const changes = await across(
            split(columns, 'RANGE (name)'),
            split(columns, 'RANGE (name COLLATE "C")')
          );

          expect(changes).toEqual([
            keyChanged('RANGE (name)', 'RANGE (name COLLATE "C")', [
              { part: 'key', kind: 'collation', before: '"default"', after: '"C"' }
            ])
          ]);
        });

        test('tells a collation of a person’s moved to another schema as another key', async () => {
          const made = (schema: string) => `CREATE SCHEMA app;
            CREATE COLLATION ${schema}.c2 FROM "C";
            ${split('name text', `RANGE (name COLLATE ${schema}.c2)`)}`;

          const changes = await across(made('app'), made('public'));

          expect(changes.map((change) => change.type)).toEqual(['partition-key-changed']);
        });

        test('tells a table plain on one side as its kind alone, never also a change of its key', async () => {
          const plain = 'CREATE TABLE events (a int, b int)';
          const partitioned = split('a int, b int', 'RANGE (a)');

          expect((await across(plain, partitioned)).map((change) => change.type)).toEqual([
            'table-kind-changed'
          ]);
          expect((await across(partitioned, plain)).map((change) => change.type)).toEqual([
            'table-kind-changed'
          ]);
        });
      });

      describe('the constraints, across two databases', () => {
        // The SQL of a platform's database: `citext`, `pg_trgm` and `btree_gist` in the schema
        // given, a person's own `norm` in the schema `normSchema` and collation `c2` in the schema
        // `collationSchema`, and a table whose constraints use them: checks (one on an enum of a
        // person's), a foreign key between citext columns, a primary key and a unique key on
        // citext columns, and exclusion constraints (one on citext's own `=`). A citext `<>` is
        // written with its schema, as `extensions` is not on the path
        function platformIn(
          extensionSchema: string,
          normSchema = 'public',
          collationSchema = 'public'
        ): string {
          const schemas = [...new Set([extensionSchema, normSchema, collationSchema])]
            .filter((schema) => schema !== 'public')
            .map((schema) => `CREATE SCHEMA ${schema};`)
            .join(' ');
          return `${schemas}
          CREATE EXTENSION citext SCHEMA ${extensionSchema};
          CREATE EXTENSION pg_trgm SCHEMA ${extensionSchema};
          CREATE EXTENSION btree_gist SCHEMA ${extensionSchema};
          CREATE FUNCTION ${normSchema}.norm(text) RETURNS text LANGUAGE sql IMMUTABLE
            AS 'SELECT lower($1)';
          CREATE COLLATION ${collationSchema}.c2 FROM "C";
          CREATE TYPE public.mood AS ENUM ('good', 'bad');
          CREATE TABLE owners (handle ${extensionSchema}.citext PRIMARY KEY);
          CREATE TABLE items (
            id integer PRIMARY KEY, code ${extensionSchema}.citext, name text,
            owner ${extensionSchema}.citext, uq ${extensionSchema}.citext UNIQUE,
            grp text, during tsrange, nm text, cc text, feel public.mood,
            tag ${extensionSchema}.citext,
            CONSTRAINT c_code CHECK (code OPERATOR(${extensionSchema}.<>) ''::${extensionSchema}.citext),
            CONSTRAINT c_feel CHECK (feel <> 'bad'::public.mood),
            CONSTRAINT c_sim CHECK (${extensionSchema}.similarity(name, 'x') >= 0),
            CONSTRAINT c_norm CHECK (${normSchema}.norm(name) <> ''),
            CONSTRAINT fk_owner FOREIGN KEY (owner) REFERENCES owners (handle),
            CONSTRAINT x_gist EXCLUDE USING gist (grp WITH =, during WITH &&),
            CONSTRAINT x_trgm EXCLUDE USING gist (nm ${extensionSchema}.gist_trgm_ops WITH =),
            CONSTRAINT x_coll EXCLUDE USING btree (cc COLLATE ${collationSchema}.c2 WITH =),
            CONSTRAINT x_citext EXCLUDE USING btree (tag WITH OPERATOR(${extensionSchema}.=))
          )`;
        }

        // The SQL of a database whose extension `citext`, in the schema given, owns the table
        // `reftab` (a platform's own table, as PostGIS's `spatial_ref_sys` is), and a table of
        // a person's whose foreign key references it
        function ownedTableIn(extensionSchema: string): string {
          const schema = extensionSchema === 'public' ? '' : `CREATE SCHEMA ${extensionSchema};`;
          return `${schema}
          CREATE EXTENSION citext SCHEMA ${extensionSchema};
          CREATE TABLE ${extensionSchema}.reftab (id integer PRIMARY KEY);
          ALTER EXTENSION citext ADD TABLE ${extensionSchema}.reftab;
          CREATE TABLE child (ref integer REFERENCES ${extensionSchema}.reftab (id))`;
        }

        test('tells no change when the extensions sit in another schema', async () => {
          expect(await across(platformIn('extensions'), platformIn('public'))).toEqual([]);
        });

        test('tells no change when the extensions sit in a schema on both sides', async () => {
          expect(await across(platformIn('extensions'), platformIn('extensions'))).toEqual([]);
        });

        test('tells no change for a key to a table an extension owns, in another schema', async () => {
          // The referenced key's index is no member of the extension, but its table is: it is
          // named through its table, so `extensions` and `public` are not told apart
          expect(await across(ownedTableIn('extensions'), ownedTableIn('public'))).toEqual([]);
        });

        test('tells a function of a person’s moved to the schema of the extensions', async () => {
          const changes = await across(
            platformIn('extensions', 'extensions'),
            platformIn('extensions')
          );

          // Only the check that calls it, whose printed definition each database tells as it is
          expect(constraintChanges(changes)).toEqual([['items', 'c_norm', ['definition']]]);
          expect(changes).toEqual([
            expect.objectContaining({
              before: expect.objectContaining({
                definition: "CHECK ((extensions.norm(name) <> ''::text))"
              }),
              after: expect.objectContaining({
                definition: "CHECK ((public.norm(name) <> ''::text))"
              })
            })
          ]);
        });

        test('tells a collation of a person’s moved to another schema', async () => {
          const changes = await across(
            platformIn('extensions', 'public', 'app'),
            platformIn('extensions')
          );

          // The exclusion constraint that sorts by it; the collation is no constraint of its own
          expect(constraintChanges(changes)).toEqual([['items', 'x_coll', ['definition']]]);
        });
      });

      describe('the indexes, across two databases', () => {
        // The SQL of a platform's database: `citext`, `pg_trgm` and `uuid-ossp` in the schema
        // given, a person's collation `c2` in the schema `collationSchema` and operator class
        // `my_ops` in the schema `opclassSchema`, and tables whose indexes use them: a gin and a
        // gist trigram index (the second with `siglen`), a uuid-ossp expression index, partial
        // indexes with a citext operator and with `similarity`, a citext unique index, a trigram
        // index on a partitioned table, an index on a column of a domain over citext, and one
        // each on the person's collation, the person's operator class and the access method given
        // (`trgmMethod`, `gin` or `gist`). The extension's objects are written with their schema,
        // as `extensions` is not on the path
        function platformIn(
          extensionSchema: string,
          collationSchema = 'public',
          opclassSchema = 'public',
          trgmMethod = 'gin'
        ): string {
          const e = extensionSchema;
          const schemas = [...new Set([e, collationSchema, opclassSchema])]
            .filter((schema) => schema !== 'public')
            .map((schema) => `CREATE SCHEMA ${schema};`)
            .join(' ');
          return `${schemas}
          CREATE EXTENSION citext SCHEMA ${e};
          CREATE EXTENSION pg_trgm SCHEMA ${e};
          CREATE EXTENSION "uuid-ossp" SCHEMA ${e};
          CREATE COLLATION ${collationSchema}.c2 FROM "C";
          CREATE OPERATOR CLASS ${opclassSchema}.my_ops FOR TYPE text USING btree AS
            OPERATOR 1 <(text, text), OPERATOR 2 <=(text, text), OPERATOR 3 =(text, text),
            OPERATOR 4 >=(text, text), OPERATOR 5 >(text, text), FUNCTION 1 bttextcmp(text, text);
          CREATE DOMAIN email_address AS ${e}.citext;
          CREATE TABLE items (
            id integer PRIMARY KEY, code ${e}.citext, name text, nm text, cc text, tag text,
            mail email_address
          );
          CREATE INDEX i_gin ON items USING gin (name ${e}.gin_trgm_ops);
          CREATE INDEX i_gist ON items USING gist (name ${e}.gist_trgm_ops(siglen=32));
          CREATE INDEX i_uuid ON items
            ((${e}.uuid_generate_v5('6ba7b810-9dad-11d1-80b4-00c04fd430c8'::uuid, name)));
          CREATE INDEX i_part_code ON items (id) WHERE code OPERATOR(${e}.<>) ''::${e}.citext;
          CREATE INDEX i_part_sim ON items (id) WHERE ${e}.similarity(name, 'x') > 0.5;
          CREATE UNIQUE INDEX i_citext ON items (code);
          CREATE INDEX i_mail ON items (mail);
          CREATE INDEX i_coll ON items (cc COLLATE ${collationSchema}.c2);
          CREATE INDEX i_ops ON items (nm ${opclassSchema}.my_ops);
          CREATE INDEX i_method ON items USING ${trgmMethod} (tag ${e}.${trgmMethod}_trgm_ops);
          CREATE TABLE parts (id integer, name text) PARTITION BY RANGE (id);
          CREATE TABLE parts_1 PARTITION OF parts FOR VALUES FROM (0) TO (10);
          CREATE INDEX i_parts ON parts USING gin (name ${e}.gin_trgm_ops)`;
        }

        test('tells no change when the extensions sit in another schema', async () => {
          expect(await across(platformIn('extensions'), platformIn('public'))).toEqual([]);
        });

        test('tells no change when the extensions sit in a schema on both sides', async () => {
          expect(await across(platformIn('extensions'), platformIn('extensions'))).toEqual([]);
        });

        test('tells a collation of a person’s in another schema', async () => {
          const changes = await across(
            platformIn('extensions', 'app'),
            platformIn('extensions', 'public')
          );

          expect(indexChanges(changes)).toEqual([['items', 'i_coll', ['definition']]]);
        });

        test('tells an operator class of a person’s in another schema', async () => {
          const changes = await across(
            platformIn('extensions', 'public', 'app'),
            platformIn('extensions', 'public', 'public')
          );

          expect(indexChanges(changes)).toEqual([['items', 'i_ops', ['definition']]]);
        });

        test('tells an access method that differs, with the extension in another schema', async () => {
          const changes = await across(
            platformIn('extensions'),
            platformIn('public', 'public', 'public', 'gist')
          );

          expect(indexChanges(changes)).toEqual([['items', 'i_method', ['definition']]]);
        });
      });

      // What the gate says differs, across two databases (as of 2026-12-10): each leaf of a stored
      // expression that differs, named as the kind of thing it is, and the whole definition for an
      // expression no leaf can be named for. The replay keeps its extensions in `public` and the
      // target in `extensions`
      describe('what differs, named, across two databases', () => {
        // A person's `norm(text)` in `public`
        const norm = `CREATE FUNCTION public.norm(text) RETURNS text LANGUAGE sql IMMUTABLE
          AS $$ SELECT lower($1) $$;`;

        test('names the function a check calls, a person’s moved to another schema (calls)', async () => {
          const check = `${norm} CREATE TABLE items (code text,
            CONSTRAINT users_code_check CHECK (norm(code) <> ''))`;

          const changes = await acrossPlatforms(
            check,
            `${check}; ALTER FUNCTION public.norm(text) SET SCHEMA extensions`
          );

          expect(namedDifferences(changes)).toEqual([
            [
              {
                part: 'check',
                kind: 'calls',
                before: 'public.norm(text)',
                after: 'extensions.norm(text)'
              }
            ]
          ]);
        });

        test('names whose function a check calls when both print alike (uses)', async () => {
          const check = `CREATE TABLE items (name text,
            CONSTRAINT items_name_check CHECK (similarity(name, 'x') > 0.3))`;

          // The target holds a person's `similarity(text, text)` beside pg_trgm's, which wins
          const changes = await acrossPlatforms(
            check,
            `CREATE FUNCTION public.similarity(text, text) RETURNS real LANGUAGE sql IMMUTABLE
              AS $$ SELECT 0.5::real $$; ${check}`
          );

          expect(namedDifferences(changes)).toEqual([
            [
              {
                part: 'check',
                kind: 'uses',
                before: 'similarity(text, text) of pg_trgm',
                after: 'similarity(text, text) of your own (public)'
              }
            ]
          ]);
        });

        test('names the constant a check holds (constant)', async () => {
          const made = (limit: string) =>
            `CREATE TABLE items (name text,
              CONSTRAINT items_score_check CHECK (similarity(name, 'x') > ${limit}))`;

          const changes = await acrossPlatforms(made('0.3'), made('0.4'));

          expect(namedDifferences(changes)).toEqual([
            [{ part: 'check', kind: 'constant', before: '0.3', after: '0.4' }]
          ]);
        });

        test('names the operator class an index holds, a gin one against a gist one', async () => {
          const made = (method: string) =>
            `CREATE TABLE items (name text);
            CREATE INDEX items_name_idx ON items USING ${method} (name ${method}_trgm_ops)`;

          const changes = await acrossPlatforms(made('gin'), made('gist'));

          expect(namedDifferences(changes)).toEqual([
            [
              {
                part: 'index',
                kind: 'operator_class',
                before: 'gin_trgm_ops (gin)',
                after: 'gist_trgm_ops (gist)'
              }
            ]
          ]);
        });

        test('names the function a default calls, a person’s moved to another schema', async () => {
          const table = `CREATE FUNCTION public.gen_code() RETURNS text LANGUAGE sql
            AS $$ SELECT 'x' $$;
            CREATE TABLE items (code text DEFAULT gen_code())`;

          const changes = await acrossPlatforms(
            table,
            `${table}; ALTER FUNCTION public.gen_code() SET SCHEMA extensions`
          );

          expect(namedDifferences(changes)).toEqual([
            [
              {
                part: 'default',
                kind: 'calls',
                before: 'public.gen_code()',
                after: 'extensions.gen_code()'
              }
            ]
          ]);
        });

        test('names the sequence a default takes its value from (relation)', async () => {
          const made = (sequence: string) =>
            `CREATE SEQUENCE one_seq; CREATE SEQUENCE two_seq;
            CREATE TABLE items (id bigint DEFAULT nextval('${sequence}'))`;

          const changes = await acrossPlatforms(made('one_seq'), made('two_seq'));

          expect(namedDifferences(changes)).toEqual([
            [
              {
                part: 'default',
                kind: 'relation',
                before: 'public.one_seq',
                after: 'public.two_seq'
              }
            ]
          ]);
        });

        test('names the column a check reads (column)', async () => {
          const made = (column: string) =>
            `CREATE TABLE items (a int, b int, CONSTRAINT items_check CHECK (${column} > 0))`;

          const changes = await acrossPlatforms(made('a'), made('b'));

          expect(namedDifferences(changes)).toEqual([
            [{ part: 'check', kind: 'column', before: 'a', after: 'b' }]
          ]);
        });

        test('names the type of a column, and nothing else of a column whose type alone differs', async () => {
          const made = (type: string) => `CREATE TABLE items (id ${type})`;

          const changes = await acrossPlatforms(made('int'), made('bigint'));

          expect(namedDifferences(changes)).toEqual([
            [{ part: 'type', kind: 'type', before: 'integer', after: 'bigint' }]
          ]);
        });

        test('names the operator class of a key whose column is another integer (operator_class)', async () => {
          const changes = await acrossPlatforms(
            'CREATE TABLE items (id int) PARTITION BY RANGE (id)',
            'CREATE TABLE items (id bigint) PARTITION BY RANGE (id)'
          );

          expect(namedDifferences(changes)).toEqual([
            [{ part: 'key', kind: 'operator_class', before: 'int4_ops', after: 'int8_ops' }],
            [{ part: 'type', kind: 'type', before: 'integer', after: 'bigint' }]
          ]);
        });

        test('tells an expression of another shape by both definitions, an extension printed without its schema', async () => {
          const made = (joiner: string) =>
            `CREATE TABLE items (name text, CONSTRAINT items_check
              CHECK (similarity(name, 'x') > 0.3 ${joiner} name <> ''))`;

          const changes = await acrossPlatforms(made('AND'), made('OR'), true);

          // `similarity` is pg_trgm's, in `public` on one side and `extensions` on the other, and
          // each print shows it bare: the display print reads with the extensions' schemas on its
          // path, so the two sides print alike but for what differs
          expect(namedDifferences(changes)).toEqual([
            [
              {
                part: 'check',
                kind: 'shape',
                before:
                  "CHECK (((similarity(name, 'x'::text) > (0.3)::double precision) AND (name <> ''::text)))",
                after:
                  "CHECK (((similarity(name, 'x'::text) > (0.3)::double precision) OR (name <> ''::text)))"
              }
            ]
          ]);
        });

        test('prints a person’s own function bare on both sides, whichever schema holds the extension', async () => {
          // The same check but for its joiner, over a person's `public.norm(text)`, beside pg_trgm
          // in `public` on one database and in `ext` on the other
          const made = (joiner: string) =>
            `CREATE FUNCTION public.norm(text) RETURNS text LANGUAGE sql IMMUTABLE
            AS $$ SELECT lower($1) $$;
          CREATE TABLE items (name text, CONSTRAINT items_check
            CHECK (norm(name) <> '' ${joiner} similarity(name, 'x') > 0.3))`;

          const changes = await across(
            `CREATE EXTENSION pg_trgm SCHEMA public; ${made('AND')}`,
            `CREATE SCHEMA ext; CREATE EXTENSION pg_trgm SCHEMA ext;
          SET search_path = "$user", public, ext; ${made('OR')}`,
            true
          );

          const [[shape]] = namedDifferences(changes);

          expect(shape?.kind).toBe('shape');
          // `public.norm` is bare on both sides, whichever of the two schemas holds the extension
          expect(shape?.before).toContain('(norm(name)');
          expect(shape?.after).toContain('(norm(name)');
          expect(`${shape?.before} ${shape?.after}`).not.toContain('public.');
        });

        test('tells a shape by the plain print where the display print was not read', async () => {
          const made = (joiner: string) =>
            `CREATE TABLE items (name text, CONSTRAINT items_check
              CHECK (similarity(name, 'x') > 0.3 ${joiner} name <> ''))`;

          const changes = await acrossPlatforms(made('AND'), made('OR'));

          expect(namedDifferences(changes)).toEqual([
            [
              {
                part: 'check',
                kind: 'shape',
                before:
                  "CHECK (((public.similarity(name, 'x'::text) > (0.3)::double precision) AND (name <> ''::text)))",
                after:
                  "CHECK (((extensions.similarity(name, 'x'::text) > (0.3)::double precision) OR (name <> ''::text)))"
              }
            ]
          ]);
        });
      });

      // A constraint is the same in two databases when it holds the same kind, columns, flags
      // and objects, named by what they are and where they are, whatever the ids, the column
      // numbers and the schemas of the extensions are, and is not when a name stands for another
      // object (as of 2026-12-10)
      describe('what a constraint refers to, across two databases', () => {
        // A person's function that a check calls, in the schema given
        const norm = (schema: string) =>
          `CREATE FUNCTION ${schema}.norm(text) RETURNS text LANGUAGE sql IMMUTABLE
            AS $$ SELECT lower($1) $$;`;

        // A person's `similarity(text, text)` in `app`, beside pg_trgm's
        const appSimilarity = `CREATE FUNCTION app.similarity(text, text) RETURNS real
          LANGUAGE sql IMMUTABLE AS $$ SELECT 0.5::real $$;`;

        // Each case: what it checks, and the SQL made on both sides, whose objects are the same
        // wherever the extensions sit
        const same: [string, string][] = [
          [
            'a check on a citext column (P06)',
            `CREATE TABLE items (code citext CONSTRAINT items_check CHECK (code <> ''))`
          ],
          [
            'a check that calls an extension’s function (P07)',
            `CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (similarity(name, 'x') > 0.3))`
          ],
          [
            'a foreign key between citext columns (P08)',
            `CREATE TABLE owners (code citext CONSTRAINT owners_code_key UNIQUE);
            CREATE TABLE items (code citext CONSTRAINT items_fk REFERENCES owners (code))`
          ],
          [
            'a unique constraint on a citext column (P09)',
            'CREATE TABLE items (code citext CONSTRAINT items_key UNIQUE)'
          ],
          [
            'an exclusion constraint on btree_gist’s equality (P10)',
            `CREATE TABLE items (room int, during tstzrange,
              CONSTRAINT items_ex EXCLUDE USING gist (room WITH =, during WITH &&))`
          ],
          [
            'an exclusion constraint on pg_trgm’s operator (X09)',
            `CREATE TABLE items (name text,
              CONSTRAINT items_ex EXCLUDE USING gist (name gist_trgm_ops WITH %))`
          ],
          [
            'an exclusion constraint with a person’s collation (X31)',
            `CREATE COLLATION public.c2 FROM "C";
            CREATE TABLE items (name text,
              CONSTRAINT items_ex EXCLUDE USING gist (name COLLATE public.c2 WITH =))`
          ],
          [
            'an exclusion constraint on an expression and a condition',
            `CREATE TABLE items (name text, room int,
              CONSTRAINT items_ex EXCLUDE USING gist ((lower(name)) WITH =) WHERE (room > 0))`
          ],
          [
            'a check over a person’s function (P17)',
            `${norm('public')}
            CREATE TABLE items (name text CONSTRAINT items_check CHECK (public.norm(name) <> ''))`
          ],
          [
            'a check against constants of a person’s composite and range types (P18)',
            `CREATE TYPE public.pair AS (a int, b text);
            CREATE TYPE public.span AS RANGE (subtype = int4);
            CREATE TABLE items (p public.pair, s public.span,
              CONSTRAINT items_pair CHECK (p <> '(1,x)'::public.pair),
              CONSTRAINT items_span CHECK (s <> 'empty'::public.span))`
          ],
          [
            'a check against a constant of a person’s enum, whose ids differ',
            `CREATE TYPE public.mood AS ENUM ('good', 'bad');
            CREATE TABLE items (feel public.mood CONSTRAINT items_check CHECK (feel <> 'bad'))`
          ],
          [
            'a check with an extension’s overloaded function (X08)',
            `CREATE TABLE items (code citext CONSTRAINT items_check CHECK (strpos(code, 'a') > 0))`
          ],
          [
            'a check with a cast to an extension’s type (X11)',
            `CREATE TABLE items (name text CONSTRAINT items_check CHECK (name::citext <> 'x'))`
          ],
          [
            'a check that holds a regclass constant (X12)',
            `CREATE TABLE app.t (id int);
            CREATE TABLE items (rel regclass CONSTRAINT items_check CHECK (rel <> 'app.t'::regclass))`
          ],
          [
            'a NOT VALID check on a citext column (X34)',
            `CREATE TABLE items (code citext);
            ALTER TABLE items ADD CONSTRAINT items_check CHECK (code <> '') NOT VALID`
          ],
          [
            'a person’s similarity(text, text) beside pg_trgm’s, which the check calls (X01)',
            `${appSimilarity}
            CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (similarity(name, 'x') > 0.3))`
          ],
          [
            'a person’s function in the schema `extensions`, where only the target keeps pg_trgm (X03)',
            `CREATE SCHEMA IF NOT EXISTS extensions;
            CREATE FUNCTION extensions.wrap(real) RETURNS real LANGUAGE sql IMMUTABLE
              AS $$ SELECT $1 $$;
            CREATE TABLE items (name text, CONSTRAINT items_check
              CHECK (extensions.wrap(similarity(name, 'x')) > 0.3))`
          ],
          [
            'a key to a table of another schema (X10)',
            `CREATE TABLE app.owners (code citext PRIMARY KEY);
            CREATE TABLE items (code citext CONSTRAINT items_fk REFERENCES app.owners (code))`
          ],
          [
            'a foreign key with actions, a match type and a deferral',
            `CREATE TABLE owners (id int, team int, PRIMARY KEY (id, team));
            CREATE TABLE items (owner int, team int, CONSTRAINT items_fk
              FOREIGN KEY (owner, team) REFERENCES owners (id, team) MATCH FULL
              ON UPDATE CASCADE ON DELETE SET NULL (owner) DEFERRABLE INITIALLY DEFERRED)`
          ],
          [
            'a primary key with columns of several types and an INCLUDE',
            `CREATE TABLE items (id int, code citext, n int,
              CONSTRAINT items_pk PRIMARY KEY (id, code) INCLUDE (n))`
          ],
          [
            'a unique constraint NULLS NOT DISTINCT',
            `CREATE TABLE items (id int, CONSTRAINT items_key UNIQUE NULLS NOT DISTINCT (id))`
          ],
          [
            'the same storage options on the index of each kind of key',
            `CREATE TABLE items (id int, a int, room int,
              CONSTRAINT items_pk PRIMARY KEY (id) WITH (fillfactor = 70),
              CONSTRAINT items_key UNIQUE (a) WITH (fillfactor = 70),
              CONSTRAINT items_ex EXCLUDE USING gist (room WITH =) WITH (fillfactor = 70))`
          ],
          [
            'an exclusion constraint on an operator class with an option',
            `CREATE TABLE items (name text,
              CONSTRAINT items_ex EXCLUDE USING gist (name gist_trgm_ops(siglen=64) WITH %))`
          ]
        ];

        test.each(same)('tells no change for %s', async (_name, sql) => {
          expect(await acrossPlatforms(sql)).toEqual([]);
        });

        test('tells no change for pgcrypto’s function named with its schema, beside the built-in one', async () => {
          const made = (schema: string) => `CREATE TABLE items (id uuid,
            CONSTRAINT items_check CHECK (id IS NULL OR ${schema}.gen_random_uuid() IS NOT NULL))`;

          expect(await acrossPlatforms(made('public'), made('extensions'))).toEqual([]);
        });

        test('tells no change when the columns have other numbers in each database (P16)', async () => {
          const body = `a int, code citext,
            CONSTRAINT items_check CHECK (code <> '' AND a > 0),
            CONSTRAINT items_key UNIQUE (code, a),
            CONSTRAINT items_ex EXCLUDE USING gist (a WITH =)`;

          const changes = await acrossPlatforms(
            `CREATE TABLE items (${body})`,
            `CREATE TABLE items (junk int, ${body}); ALTER TABLE items DROP COLUMN junk`
          );

          expect(changes).toEqual([]);
        });

        // The tables `owners` and `items`, with a key from the second to the first, and the table
        // `owners` made with a column that is dropped again or without it
        const ownersAndItems = (
          junk: boolean
        ) => `CREATE TABLE owners (${junk ? 'junk int, ' : ''}id int, code citext UNIQUE);
            ${junk ? 'ALTER TABLE owners DROP COLUMN junk;' : ''}
            CREATE TABLE items (code citext CONSTRAINT items_fk REFERENCES owners (code))`;

        test('tells no change for a key to a table whose column numbers differ (X01)', async () => {
          expect(await acrossPlatforms(ownersAndItems(false), ownersAndItems(true))).toEqual([]);
        });

        // The tables `owners` and `items`, with a key from the second to the first that sets
        // `owner` null on delete, and `items` made with a column that is dropped again or without
        // it, so `owner` has another number in each database
        const setNullOnDelete = (junk: boolean) => `CREATE TABLE owners (id int, team int,
              PRIMARY KEY (id, team));
            CREATE TABLE items (${junk ? 'junk int, ' : ''}owner int, team int, CONSTRAINT items_fk
              FOREIGN KEY (owner, team) REFERENCES owners (id, team) ON DELETE SET NULL (owner));
            ${junk ? 'ALTER TABLE items DROP COLUMN junk;' : ''}`;

        test('tells no change for ON DELETE SET NULL of a column whose number differs', async () => {
          expect(await acrossPlatforms(setNullOnDelete(false), setNullOnDelete(true))).toEqual([]);
        });

        // Each case: what it checks, the SQL of the replay and of the target, and the one
        // constraint of `items` that differs
        const differ: [string, string, string, string][] = [
          [
            'a person’s function moved to the schema of the extensions (D01)',
            `${norm('public')} CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (norm(name) <> ''))`,
            `${norm('public')} CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (norm(name) <> ''));
            ALTER FUNCTION public.norm(text) SET SCHEMA extensions`,
            'items_check'
          ],
          [
            'a check on another constant (D06)',
            `CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (similarity(name, 'x') > 0.3))`,
            `CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (similarity(name, 'x') > 0.4))`,
            'items_check'
          ],
          [
            'a person’s similarity(text, text) that shadows pg_trgm’s on the target (D08)',
            `CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (similarity(name, 'x') > 0.3))`,
            `CREATE FUNCTION public.similarity(text, text) RETURNS real LANGUAGE sql IMMUTABLE
              AS $$ SELECT 0.5::real $$;
            CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (similarity(name, 'x') > 0.3))`,
            'items_check'
          ],
          [
            'a person’s similarity in `app` against pg_trgm’s, both on each side (X23)',
            `${appSimilarity} CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (similarity(name, 'x') > 0.3))`,
            `${appSimilarity} CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (app.similarity(name, 'x') > 0.3))`,
            'items_check'
          ],
          [
            'a person’s function in `public` against one in `extensions` (X40)',
            `CREATE FUNCTION public.wrap(real) RETURNS real LANGUAGE sql IMMUTABLE
              AS $$ SELECT $1 $$;
            CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (wrap(similarity(name, 'x')) > 0.3))`,
            `CREATE FUNCTION extensions.wrap(real) RETURNS real LANGUAGE sql IMMUTABLE
              AS $$ SELECT $1 $$;
            CREATE TABLE items (name text,
              CONSTRAINT items_check CHECK (wrap(similarity(name, 'x')) > 0.3))`,
            'items_check'
          ],
          [
            'a regclass constant naming a table of `app` against one of `public` (X21)',
            `CREATE TABLE app.t (id int); CREATE TABLE public.t (id int);
            CREATE TABLE items (rel regclass CONSTRAINT items_check CHECK (rel <> 'public.t'::regclass))`,
            `CREATE TABLE app.t (id int); CREATE TABLE public.t (id int);
            CREATE TABLE items (rel regclass CONSTRAINT items_check CHECK (rel <> 'app.t'::regclass))`,
            'items_check'
          ],
          [
            'a cast to the extension’s citext against one to a person’s domain of that name (X28)',
            `CREATE DOMAIN app.citext AS text;
            CREATE TABLE items (v text CONSTRAINT items_check CHECK (v::citext <> ''))`,
            `CREATE DOMAIN app.citext AS text;
            CREATE TABLE items (v text CONSTRAINT items_check CHECK (v::app.citext <> ''))`,
            'items_check'
          ],
          [
            'a check NO INHERIT against one that is not',
            `CREATE TABLE items (a int CONSTRAINT items_check CHECK (a > 0))`,
            `CREATE TABLE items (a int CONSTRAINT items_check CHECK (a > 0) NO INHERIT)`,
            'items_check'
          ],
          [
            'a foreign key to a table of `app` against one of `public` (D09)',
            `CREATE TABLE app.owners (id int PRIMARY KEY); CREATE TABLE public.owners (id int PRIMARY KEY);
            CREATE TABLE items (o int CONSTRAINT items_fk REFERENCES public.owners (id))`,
            `CREATE TABLE app.owners (id int PRIMARY KEY); CREATE TABLE public.owners (id int PRIMARY KEY);
            CREATE TABLE items (o int CONSTRAINT items_fk REFERENCES app.owners (id))`,
            'items_fk'
          ],
          [
            'a foreign key to another column of its table',
            `CREATE TABLE owners (id int UNIQUE, alt int UNIQUE);
            CREATE TABLE items (o int CONSTRAINT items_fk REFERENCES owners (id))`,
            `CREATE TABLE owners (id int UNIQUE, alt int UNIQUE);
            CREATE TABLE items (o int CONSTRAINT items_fk REFERENCES owners (alt))`,
            'items_fk'
          ],
          [
            'a foreign key ON DELETE CASCADE against RESTRICT',
            `CREATE TABLE owners (id int PRIMARY KEY);
            CREATE TABLE items (o int CONSTRAINT items_fk REFERENCES owners (id) ON DELETE CASCADE)`,
            `CREATE TABLE owners (id int PRIMARY KEY);
            CREATE TABLE items (o int CONSTRAINT items_fk REFERENCES owners (id) ON DELETE RESTRICT)`,
            'items_fk'
          ],
          [
            'a foreign key MATCH FULL against MATCH SIMPLE',
            `CREATE TABLE owners (id int PRIMARY KEY);
            CREATE TABLE items (o int CONSTRAINT items_fk REFERENCES owners (id) MATCH FULL)`,
            `CREATE TABLE owners (id int PRIMARY KEY);
            CREATE TABLE items (o int CONSTRAINT items_fk REFERENCES owners (id))`,
            'items_fk'
          ],
          [
            'an exclusion constraint on another operator (X24)',
            `CREATE TABLE items (during tstzrange,
              CONSTRAINT items_ex EXCLUDE USING gist (during WITH &&))`,
            `CREATE TABLE items (during tstzrange,
              CONSTRAINT items_ex EXCLUDE USING gist (during WITH =))`,
            'items_ex'
          ],
          [
            'an exclusion constraint with a collation of `public` against one of `app` (D07)',
            `CREATE COLLATION public.c2 FROM "C"; CREATE COLLATION app.c2 FROM "C";
            CREATE TABLE items (name text,
              CONSTRAINT items_ex EXCLUDE USING btree (name COLLATE public.c2 WITH =))`,
            `CREATE COLLATION public.c2 FROM "C"; CREATE COLLATION app.c2 FROM "C";
            CREATE TABLE items (name text,
              CONSTRAINT items_ex EXCLUDE USING btree (name COLLATE app.c2 WITH =))`,
            'items_ex'
          ],
          [
            'an exclusion constraint on a key sorted DESC against ASC',
            `CREATE TABLE items (room int, CONSTRAINT items_ex EXCLUDE USING btree (room WITH =))`,
            `CREATE TABLE items (room int,
              CONSTRAINT items_ex EXCLUDE USING btree (room DESC WITH =))`,
            'items_ex'
          ],
          [
            'an exclusion constraint on another condition',
            `CREATE TABLE items (room int,
              CONSTRAINT items_ex EXCLUDE USING gist (room WITH =) WHERE (room > 1))`,
            `CREATE TABLE items (room int,
              CONSTRAINT items_ex EXCLUDE USING gist (room WITH =) WHERE (room > 2))`,
            'items_ex'
          ],
          [
            'a primary key over columns in another order',
            `CREATE TABLE items (a int, b int, CONSTRAINT items_key PRIMARY KEY (a, b))`,
            `CREATE TABLE items (a int, b int, CONSTRAINT items_key PRIMARY KEY (b, a))`,
            'items_key'
          ],
          [
            'a unique constraint INCLUDE (a) against INCLUDE (b)',
            `CREATE TABLE items (id int, a int, b int,
              CONSTRAINT items_key UNIQUE (id) INCLUDE (a))`,
            `CREATE TABLE items (id int, a int, b int,
              CONSTRAINT items_key UNIQUE (id) INCLUDE (b))`,
            'items_key'
          ],
          [
            'a unique constraint NULLS NOT DISTINCT against the default',
            `CREATE TABLE items (id int, CONSTRAINT items_key UNIQUE (id))`,
            `CREATE TABLE items (id int, CONSTRAINT items_key UNIQUE NULLS NOT DISTINCT (id))`,
            'items_key'
          ],
          [
            'a unique constraint of another kind under one name',
            `CREATE TABLE items (id int NOT NULL, CONSTRAINT items_key UNIQUE (id))`,
            `CREATE TABLE items (id int NOT NULL, CONSTRAINT items_key PRIMARY KEY (id))`,
            'items_key'
          ],
          [
            'a unique constraint WITH (fillfactor = 70) against none',
            `CREATE TABLE items (id int, CONSTRAINT items_key UNIQUE (id) WITH (fillfactor = 70))`,
            `CREATE TABLE items (id int, CONSTRAINT items_key UNIQUE (id))`,
            'items_key'
          ],
          [
            'a primary key with another fillfactor',
            `CREATE TABLE items (id int, CONSTRAINT items_key PRIMARY KEY (id) WITH (fillfactor = 70))`,
            `CREATE TABLE items (id int, CONSTRAINT items_key PRIMARY KEY (id) WITH (fillfactor = 80))`,
            'items_key'
          ],
          [
            'an exclusion constraint with a storage option against none',
            `CREATE TABLE items (room int,
              CONSTRAINT items_ex EXCLUDE USING gist (room WITH =) WITH (fillfactor = 70))`,
            `CREATE TABLE items (room int,
              CONSTRAINT items_ex EXCLUDE USING gist (room WITH =))`,
            'items_ex'
          ],
          [
            'an exclusion constraint on an operator class option of another value (siglen)',
            `CREATE TABLE items (name text,
              CONSTRAINT items_ex EXCLUDE USING gist (name gist_trgm_ops(siglen=64) WITH %))`,
            `CREATE TABLE items (name text,
              CONSTRAINT items_ex EXCLUDE USING gist (name gist_trgm_ops(siglen=32) WITH %))`,
            'items_ex'
          ],
          [
            'a foreign key ON DELETE SET NULL (a) against SET NULL (b)',
            `CREATE TABLE owners (id int, a int, b int, PRIMARY KEY (id, a, b));
            CREATE TABLE items (id int, a int, b int, CONSTRAINT items_fk
              FOREIGN KEY (id, a, b) REFERENCES owners (id, a, b) ON DELETE SET NULL (a))`,
            `CREATE TABLE owners (id int, a int, b int, PRIMARY KEY (id, a, b));
            CREATE TABLE items (id int, a int, b int, CONSTRAINT items_fk
              FOREIGN KEY (id, a, b) REFERENCES owners (id, a, b) ON DELETE SET NULL (b))`,
            'items_fk'
          ]
        ];

        test.each(differ)('tells %s', async (_name, replay, target, changed) => {
          const changes = await acrossPlatforms(replay, target);

          expect(constraintChanges(changes)).toEqual([['items', changed, ['definition']]]);
        });

        test('carries the definitions as each database prints them, with no other part of the rule', async () => {
          const made = (limit: string) =>
            `CREATE TABLE items (name text, CONSTRAINT items_check CHECK (similarity(name, 'x') > ${limit}))`;

          const changes = await acrossPlatforms(made('0.3'), made('0.4'));

          expect(changes).toEqual([
            expect.objectContaining({
              before: expect.objectContaining({
                definition: "CHECK ((public.similarity(name, 'x'::text) > (0.3)::double precision))"
              }),
              after: expect.objectContaining({
                definition:
                  "CHECK ((extensions.similarity(name, 'x'::text) > (0.4)::double precision))"
              })
            })
          ]);
        });
      });

      // An index is the same in two databases when it holds the same method, keys, expressions,
      // condition, operator classes, collations, options and operator class options, named by
      // what they are and where they are, and is not when a name stands for another object
      // (as of 2026-12-10)
      describe('what an index refers to, across two databases', () => {
        // Each case: what it checks, and the SQL made on both sides
        const same: [string, string][] = [
          [
            'an index on pg_trgm’s gin operator class (P11)',
            `CREATE TABLE items (name text); CREATE INDEX items_idx ON items USING gin (name gin_trgm_ops)`
          ],
          [
            'an index on a gist operator class with an option (P12)',
            `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items USING gist (name gist_trgm_ops(siglen=64))`
          ],
          [
            'an expression index and a partial index on a citext column (P13)',
            `CREATE TABLE items (code citext);
            CREATE INDEX items_expr ON items ((lower(code::text)));
            CREATE INDEX items_part ON items (code) WHERE code <> ''`
          ],
          [
            'a unique index on a citext column',
            'CREATE TABLE items (code citext); CREATE UNIQUE INDEX items_idx ON items (code)'
          ],
          [
            'a person’s operator class of an extension’s name, beside the extension’s default one (X15)',
            `CREATE OPERATOR CLASS app.citext_ops FOR TYPE text USING btree AS
              OPERATOR 1 <, OPERATOR 3 =, OPERATOR 5 >, OPERATOR 2 <=, OPERATOR 4 >=,
              FUNCTION 1 bttextcmp(text, text);
            CREATE TABLE items (code citext); CREATE INDEX items_idx ON items (code)`
          ],
          [
            'an extension’s non-default operator class on a column of a person’s collation (X32)',
            `CREATE COLLATION public.c2 FROM "C";
            CREATE TABLE items (code citext COLLATE public.c2);
            CREATE INDEX items_idx ON items (code citext_pattern_ops)`
          ],
          [
            'an index on a cast column, with a condition that calls an extension’s function',
            `CREATE TABLE items (name text, n int);
            CREATE INDEX items_idx ON items USING gin ((name::text) gin_trgm_ops)
              WHERE similarity(name, 'x') > 0.5`
          ],
          [
            'keys sorted DESC and NULLS FIRST, with an INCLUDE and storage options',
            `CREATE TABLE items (a int, b int, c int);
            CREATE INDEX items_idx ON items (a DESC, b NULLS FIRST) INCLUDE (c) WITH (fillfactor = 70)`
          ],
          [
            'a partial unique index over a constant of a person’s enum, whose ids differ',
            `CREATE TYPE public.mood AS ENUM ('good', 'bad');
            CREATE TABLE items (id int, feel public.mood);
            CREATE UNIQUE INDEX items_idx ON items (id) WHERE feel = 'bad'`
          ],
          [
            'an index over a text search configuration of a person’s',
            `CREATE TEXT SEARCH CONFIGURATION public.my_english (COPY = english);
            CREATE TABLE items (body text);
            CREATE INDEX items_idx ON items USING gin (to_tsvector('public.my_english', body))`
          ],
          [
            'an index of a partitioned table',
            `CREATE TABLE items (id int, name text) PARTITION BY RANGE (id);
            CREATE TABLE items_1 PARTITION OF items FOR VALUES FROM (0) TO (10);
            CREATE INDEX items_idx ON items USING gin (name gin_trgm_ops)`
          ],
          [
            'a unique index NULLS NOT DISTINCT',
            `CREATE TABLE items (id int); CREATE UNIQUE INDEX items_idx ON items (id) NULLS NOT DISTINCT`
          ],
          [
            'a person’s similarity(text, text) beside pg_trgm’s, which the condition calls (X01)',
            `CREATE FUNCTION app.similarity(text, text) RETURNS real LANGUAGE sql IMMUTABLE
              AS $$ SELECT 0.5::real $$;
            CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items (name) WHERE similarity(name, 'x') > 0.5`
          ],
          [
            'a person’s function in the schema `extensions`, where only the target keeps pg_trgm (X03)',
            `CREATE SCHEMA IF NOT EXISTS extensions;
            CREATE FUNCTION extensions.wrap(real) RETURNS real LANGUAGE sql IMMUTABLE
              AS $$ SELECT $1 $$;
            CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items ((extensions.wrap(similarity(name, 'x'))))`
          ]
        ];

        test.each(same)('tells no change for %s', async (_name, sql) => {
          expect(await acrossPlatforms(sql)).toEqual([]);
        });

        test('tells no change when the columns have other numbers in each database (P16)', async () => {
          const body = `a int, code citext`;
          const indexes = `CREATE INDEX items_expr ON items ((lower(code::text)), a) WHERE a > 0;
            CREATE INDEX items_inc ON items (code) INCLUDE (a) WHERE a > 1`;

          const changes = await acrossPlatforms(
            `CREATE TABLE items (${body}); ${indexes}`,
            `CREATE TABLE items (junk int, ${body}); ALTER TABLE items DROP COLUMN junk; ${indexes}`
          );

          expect(changes).toEqual([]);
        });

        test('tells no change for an operator class option, whatever the schema of the extension', async () => {
          const made = `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items USING gist (name gist_trgm_ops(siglen=64))`;

          expect(await acrossPlatforms(made)).toEqual([]);
        });

        // Each case: what it checks, the SQL of the replay and of the target, and the one index
        // of `items` that differs
        const differ: [string, string, string, string][] = [
          [
            'a gin index against a gist one (D03)',
            `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items USING gin (name gin_trgm_ops)`,
            `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items USING gist (name gist_trgm_ops)`,
            'items_idx'
          ],
          [
            'an operator class option of another value',
            `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items USING gist (name gist_trgm_ops(siglen=64))`,
            `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items USING gist (name gist_trgm_ops(siglen=32))`,
            'items_idx'
          ],
          [
            'an operator class option against none',
            `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items USING gist (name gist_trgm_ops(siglen=64))`,
            `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items USING gist (name gist_trgm_ops)`,
            'items_idx'
          ],
          [
            'a collation of `public` against one of `app` (D07)',
            `CREATE COLLATION public.c2 FROM "C"; CREATE COLLATION app.c2 FROM "C";
            CREATE TABLE items (name text); CREATE INDEX items_idx ON items (name COLLATE public.c2)`,
            `CREATE COLLATION public.c2 FROM "C"; CREATE COLLATION app.c2 FROM "C";
            CREATE TABLE items (name text); CREATE INDEX items_idx ON items (name COLLATE app.c2)`,
            'items_idx'
          ],
          [
            'the collation "C" against "POSIX"',
            `CREATE TABLE items (name text); CREATE INDEX items_idx ON items (name COLLATE "C")`,
            `CREATE TABLE items (name text); CREATE INDEX items_idx ON items (name COLLATE "POSIX")`,
            'items_idx'
          ],
          [
            'an extension’s non-default operator class against the default one (X43)',
            `CREATE TABLE items (code citext);
            CREATE INDEX items_idx ON items (code citext_pattern_ops)`,
            `CREATE TABLE items (code citext); CREATE INDEX items_idx ON items (code)`,
            'items_idx'
          ],
          [
            'an extension’s operator class against a person’s of its name (X27)',
            `CREATE OPERATOR CLASS app.text_pattern_ops FOR TYPE text USING btree AS
              OPERATOR 1 <, OPERATOR 3 =, OPERATOR 5 >, OPERATOR 2 <=, OPERATOR 4 >=,
              FUNCTION 1 bttextcmp(text, text);
            CREATE TABLE items (name text); CREATE INDEX items_idx ON items (name text_pattern_ops)`,
            `CREATE OPERATOR CLASS app.text_pattern_ops FOR TYPE text USING btree AS
              OPERATOR 1 <, OPERATOR 3 =, OPERATOR 5 >, OPERATOR 2 <=, OPERATOR 4 >=,
              FUNCTION 1 bttextcmp(text, text);
            CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items (name app.text_pattern_ops)`,
            'items_idx'
          ],
          [
            'a key sorted DESC against ASC',
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a)`,
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a DESC)`,
            'items_idx'
          ],
          [
            'a key NULLS FIRST against NULLS LAST',
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a NULLS FIRST)`,
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a NULLS LAST)`,
            'items_idx'
          ],
          [
            'INCLUDE (a) against INCLUDE (b)',
            `CREATE TABLE items (id int, a int, b int); CREATE INDEX items_idx ON items (id) INCLUDE (a)`,
            `CREATE TABLE items (id int, a int, b int); CREATE INDEX items_idx ON items (id) INCLUDE (b)`,
            'items_idx'
          ],
          [
            'a condition on another constant',
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a) WHERE a > 1`,
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a) WHERE a > 2`,
            'items_idx'
          ],
          [
            'a condition against none',
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a) WHERE a > 1`,
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a)`,
            'items_idx'
          ],
          [
            'an expression of another function',
            `CREATE TABLE items (name text); CREATE INDEX items_idx ON items ((lower(name)))`,
            `CREATE TABLE items (name text); CREATE INDEX items_idx ON items ((upper(name)))`,
            'items_idx'
          ],
          [
            'a condition that calls a person’s function that shadows pg_trgm’s (D08)',
            `CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items (name) WHERE similarity(name, 'x') > 0.5`,
            `CREATE FUNCTION public.similarity(text, text) RETURNS real LANGUAGE sql IMMUTABLE
              AS $$ SELECT 0.5::real $$;
            CREATE TABLE items (name text);
            CREATE INDEX items_idx ON items (name) WHERE similarity(name, 'x') > 0.5`,
            'items_idx'
          ],
          [
            'keys in another order',
            `CREATE TABLE items (a int, b int); CREATE INDEX items_idx ON items (a, b)`,
            `CREATE TABLE items (a int, b int); CREATE INDEX items_idx ON items (b, a)`,
            'items_idx'
          ],
          [
            'a unique index against a plain one',
            `CREATE TABLE items (a int); CREATE UNIQUE INDEX items_idx ON items (a)`,
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a)`,
            'items_idx'
          ],
          [
            'NULLS NOT DISTINCT against the default',
            `CREATE TABLE items (a int); CREATE UNIQUE INDEX items_idx ON items (a)`,
            `CREATE TABLE items (a int); CREATE UNIQUE INDEX items_idx ON items (a) NULLS NOT DISTINCT`,
            'items_idx'
          ],
          [
            'another fillfactor',
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a) WITH (fillfactor = 70)`,
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items (a) WITH (fillfactor = 80)`,
            'items_idx'
          ],
          [
            'a btree index against a hash one',
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items USING btree (a)`,
            `CREATE TABLE items (a int); CREATE INDEX items_idx ON items USING hash (a)`,
            'items_idx'
          ]
        ];

        test.each(differ)('tells %s', async (_name, replay, target, changed) => {
          const changes = await acrossPlatforms(replay, target);

          expect(indexChanges(changes)).toEqual([['items', changed, ['definition']]]);
        });
      });
    });

    // A typed `ROW(…)` holds one argument for each attribute of its type as the database stores
    // it, the place of a dropped attribute too, so production, which dropped one, and a replay,
    // which never made it, store the same row with another number of arguments (as of 2026-12-11)
    describe('a typed row of a type with a dropped attribute, across two databases', () => {
      // The type `pair` made with the attribute `zz` and then without it, as production may have
      // it, or made without it, as the replay does
      const pairType = (dropped: boolean) =>
        dropped
          ? `CREATE TYPE pair AS (zz int, a int, b text); ALTER TYPE pair DROP ATTRIBUTE zz;`
          : `CREATE TYPE pair AS (a int, b text);`;

      // A function of a `pair` that a default or an index can call with a row, and so hold it
      // without a column of the type
      const OK_OF_PAIR = `CREATE FUNCTION ok(p pair) RETURNS boolean LANGUAGE sql IMMUTABLE
        AS 'SELECT true';`;

      // What each table holds, as the SQL that makes it from the type's SQL: a row of `pair` in
      // each place a row is stored, and two controls that hold none (an anonymous row and a
      // constant of the type), which must be the same however the type was made
      const places: [string, (type: string) => string][] = [
        [
          'a column default',
          (type) => `${type} CREATE TABLE t (id int, p pair DEFAULT ROW(1, 'x')::pair)`
        ],
        [
          'a CHECK that compares a column with it',
          (type) => `${type} CREATE TABLE t (p pair, CONSTRAINT chk CHECK (p = ROW(1, 'x')::pair))`
        ],
        [
          'an index expression',
          (type) =>
            `${type} ${OK_OF_PAIR}
            CREATE TABLE t (id int); CREATE INDEX ix ON t ((ok(ROW(id, 'x')::pair)))`
        ],
        [
          'an array of rows',
          (type) => `${type} CREATE TABLE t (id int, ps pair[] DEFAULT ARRAY[ROW(1, 'x')::pair])`
        ],
        [
          'a row cast to a domain over the composite',
          (type) =>
            `${type} CREATE DOMAIN dpair AS pair;
            CREATE TABLE t (id int, p dpair DEFAULT ROW(1, 'x')::dpair)`
        ],
        [
          'a row inside a function call',
          (type) =>
            `${type} ${OK_OF_PAIR}
            CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(1, 'x')::pair))`
        ],
        [
          'an anonymous row, which names no type',
          (type) =>
            `${type} CREATE TABLE t (id int, r boolean DEFAULT (ROW(1, NULL, 'x') IS NOT NULL))`
        ],
        [
          'a constant of the type',
          (type) => `${type} CREATE TABLE t (id int, p pair DEFAULT '(1,x)'::pair)`
        ]
      ];

      // The columns each change of a diff names with their changed fields, a change of any other
      // kind its type alone
      const columnsChanged = (changes: Change[]) =>
        changes.map((change) =>
          change.type === 'column-changed'
            ? [change.table.name, change.column.name, Object.keys(change.fields)]
            : [change.type]
        );

      test.each(places)(
        'tells %s the same, the attribute dropped on production or on the replay',
        async (_place, made) => {
          const dropped = made(pairType(true));
          const plain = made(pairType(false));

          expect(await across(dropped, plain)).toEqual([]);
          expect(await across(plain, dropped)).toEqual([]);
        }
      );

      test('tells the row of the table’s own type the same after a column was dropped', async () => {
        const made = (columns: string, drop: string) => `CREATE TABLE w (${columns}); ${drop}
          CREATE TABLE t (id int, x w DEFAULT ROW(1, 'x')::w,
            CONSTRAINT chk CHECK (x = ROW(1, 'x')::w))`;
        const dropped = made('zzz int, a int, b text', 'ALTER TABLE w DROP COLUMN zzz;');
        const plain = made('a int, b text', '');

        expect(await across(dropped, plain)).toEqual([]);
        expect(await across(plain, dropped)).toEqual([]);
      });

      test('tells a row of an attribute dropped and added again with its name the same', async () => {
        const again = `CREATE TYPE pair AS (a int, b text);
          ALTER TYPE pair DROP ATTRIBUTE b; ALTER TYPE pair ADD ATTRIBUTE b text;`;
        const made = (type: string) =>
          `${type} CREATE TABLE t (id int, p pair DEFAULT ROW(1, 'x')::pair)`;

        expect(await across(made(again), made(pairType(false)))).toEqual([]);
        expect(await across(made(pairType(false)), made(again))).toEqual([]);
      });

      test('tells a default stored before an attribute was added the same as the NULL written', async () => {
        // Production stored `ROW(1, 'x')` and later gained the attribute `c`, which PostgreSQL
        // runs as NULL; the replay makes the type whole and writes the NULL
        const stored = `CREATE TYPE pair AS (a int, b text); ${OK_OF_PAIR}
          CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(1, 'x')::pair));
          ALTER TYPE pair ADD ATTRIBUTE c int`;
        const written = `CREATE TYPE pair AS (a int, b text, c int); ${OK_OF_PAIR}
          CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(1, 'x', NULL)::pair))`;

        expect(await across(stored, written)).toEqual([]);
        expect(await across(written, stored)).toEqual([]);
      });

      test('tells a row with another argument another row, though a place was dropped', async () => {
        const made = (type: string, args: string) =>
          `${type} CREATE TABLE t (id int, p pair DEFAULT ROW(${args})::pair)`;

        const changes = await across(
          made(pairType(true), `2, 'x'`),
          made(pairType(false), `1, 'x'`)
        );

        expect(columnsChanged(changes)).toEqual([['t', 'p', ['default']]]);
      });

      test('tells a NULL argument from a value, though a place was dropped', async () => {
        const made = (type: string, args: string) =>
          `${type} CREATE TABLE t (id int, p pair DEFAULT ROW(${args})::pair)`;

        const changes = await across(
          made(pairType(true), `1, NULL`),
          made(pairType(false), `1, 'x'`)
        );

        expect(columnsChanged(changes)).toEqual([['t', 'p', ['default']]]);
      });

      test('tells a row of a type with an attribute on one side only another row', async () => {
        const changes = await across(
          `CREATE TYPE pair AS (a int, b text);
          CREATE TABLE t (id int, p pair DEFAULT ROW(1, 'x')::pair)`,
          `CREATE TYPE pair AS (a int, b text, c int);
          CREATE TABLE t (id int, p pair DEFAULT ROW(1, 'x', NULL)::pair)`
        );

        expect(columnsChanged(changes)).toEqual([['t', 'p', ['default']]]);
      });

      test('tells a row of the attributes in another order another row', async () => {
        const changes = await across(
          `CREATE TYPE pair AS (a int, b text);
          CREATE TABLE t (id int, p pair DEFAULT ROW(1, 'x')::pair)`,
          `CREATE TYPE pair AS (b text, a int);
          CREATE TABLE t (id int, p pair DEFAULT ROW('x', 1)::pair)`
        );

        expect(columnsChanged(changes)).toEqual([['t', 'p', ['default']]]);
      });

      // The types of an attribute added after a row was stored, whose NULL the replay writes inside
      // a coercion (a length, a precision, a domain) or as a bare constant (the last)
      const addedAttributes = ['varchar(5)', 'numeric(10,2)', 'timestamp(3)', 'dom', 'bigint'];

      test.each(addedAttributes)(
        'tells a default stored before an attribute of type %s was added the same as the NULL written',
        async (attribute) => {
          const domain = `CREATE DOMAIN dom AS int;`;
          const stored = `${domain} CREATE TYPE pair AS (a int, b text); ${OK_OF_PAIR}
            CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(1, 'x')::pair));
            ALTER TYPE pair ADD ATTRIBUTE c ${attribute}`;
          const written = `${domain} CREATE TYPE pair AS (a int, b text, c ${attribute});
            ${OK_OF_PAIR}
            CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(1, 'x', NULL)::pair))`;

          expect(await across(stored, written)).toEqual([]);
          expect(await across(written, stored)).toEqual([]);
        }
      );

      test('tells a row of a type whose attribute has another type another row, both holding NULL', async () => {
        const made = (attribute: string) =>
          `CREATE TYPE pair AS (a int, ${attribute});
          CREATE TABLE t (id int, p pair DEFAULT ROW(1, NULL)::pair)`;

        const changes = await across(made('b int'), made('b bigint'));

        expect(columnsChanged(changes)).toEqual([['t', 'p', ['default']]]);
      });

      test('tells a default stored before an attribute was added another row when its type differs from the NULL written', async () => {
        const stored = `CREATE TYPE pair AS (a int, b text); ${OK_OF_PAIR}
          CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(1, 'x')::pair));
          ALTER TYPE pair ADD ATTRIBUTE c int`;
        const written = `CREATE TYPE pair AS (a int, b text, c bigint); ${OK_OF_PAIR}
          CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(1, 'x', NULL)::pair))`;

        const changes = await across(stored, written);

        expect(columnsChanged(changes)).toEqual([['t', 'fine', ['default']]]);
      });

      test('tells a row stored before an attribute was dropped the same, its dropped place still holding a value', async () => {
        // The default keeps the argument it was written with in the place of `zz`, which no longer
        // exists; the replay never made `zz`
        const stored = `CREATE TYPE pair AS (zz text, a int, b text); ${OK_OF_PAIR}
          CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW('gone', 1, 'x')::pair));
          ALTER TYPE pair DROP ATTRIBUTE zz`;
        const replayed = `${pairType(false)} ${OK_OF_PAIR}
          CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(1, 'x')::pair))`;

        expect(await across(stored, replayed)).toEqual([]);
        expect(await across(replayed, stored)).toEqual([]);
      });

      describe('a type that dropped an attribute and gained another', () => {
        // Production made `pair` with `zz`, stored a row, dropped `zz` and added `c`; the replay
        // made `pair` with `a`, `b` and `c`, and writes the row it holds
        const stored = `CREATE TYPE pair AS (zz int, a int, b text); ${OK_OF_PAIR}
          CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(7, 1, 'x')::pair));
          ALTER TYPE pair DROP ATTRIBUTE zz; ALTER TYPE pair ADD ATTRIBUTE c int`;
        const replayed = (args: string) => `CREATE TYPE pair AS (a int, b text, c int);
          ${OK_OF_PAIR}
          CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW(${args})::pair))`;

        test('is the same as the row the replay writes', async () => {
          expect(await across(stored, replayed(`1, 'x', NULL`))).toEqual([]);
          expect(await across(replayed(`1, 'x', NULL`), stored)).toEqual([]);
        });

        test('is another row when an argument differs', async () => {
          const changes = await across(stored, replayed(`1, 'y', NULL`));

          expect(columnsChanged(changes)).toEqual([['t', 'fine', ['default']]]);
        });
      });

      // A composite type or a table that never had an attribute, and one that had and lost its
      // only one, each as the SQL that makes it
      const withoutAttributes: [string, string, string][] = [
        [
          'a type',
          'CREATE TYPE pair AS ();',
          'CREATE TYPE pair AS (z1 int); ALTER TYPE pair DROP ATTRIBUTE z1;'
        ],
        [
          'a table',
          'CREATE TABLE pair ();',
          'CREATE TABLE pair (z1 int); ALTER TABLE pair DROP COLUMN z1;'
        ]
      ];

      test.each(withoutAttributes)(
        'tells a row of %s with no attributes the same whether it ever had one',
        async (_what, never, lost) => {
          const made = (composite: string) => `${composite} ${OK_OF_PAIR}
            CREATE TABLE t (id int, fine boolean DEFAULT ok(ROW()::pair))`;

          expect(await across(made(never), made(lost))).toEqual([]);
          expect(await across(made(lost), made(never))).toEqual([]);
        }
      );
    });

    // A column that names no collation of its own just follows its type's: `ltree` has none (the
    // id 0) and `text` the database's default (100), and only a collation a column writes after
    // its type is a collation of the column's own
    describe('the collation of a column, across two databases', () => {
      // What each column change of a diff names as changed and as differing, by part, as its
      // table, its column, its changed fields and the parts of the differences it names
      const columnsTold = (changes: Change[]) =>
        changes.map((change) =>
          change.type === 'column-changed'
            ? [
                change.table.name,
                change.column.name,
                Object.keys(change.fields),
                (change.differences ?? []).map(({ part }) => part)
              ]
            : [change.type]
        );

      test('tells a column moved from `ltree` to `text` by its type alone', async () => {
        const ltree = `CREATE EXTENSION ltree; CREATE TABLE t (path ltree)`;
        const text = `CREATE EXTENSION ltree; CREATE TABLE t (path text)`;

        expect(columnsTold(await across(ltree, text))).toEqual([['t', 'path', ['type'], ['type']]]);
        expect(columnsTold(await across(text, ltree))).toEqual([['t', 'path', ['type'], ['type']]]);
      });

      test('tells a collation the column names against the type’s own', async () => {
        const collated = `CREATE TABLE t (a text COLLATE "C")`;
        const own = `CREATE TABLE t (a text)`;

        expect(columnsTold(await across(collated, own))).toEqual([
          ['t', 'a', ['collation'], ['collation']]
        ]);
        expect(columnsTold(await across(own, collated))).toEqual([
          ['t', 'a', ['collation'], ['collation']]
        ]);
      });

      test('tells one collation the column names against another', async () => {
        const made = (collation: string) => `CREATE TABLE t (a text COLLATE "${collation}")`;

        expect(columnsTold(await across(made('C'), made('POSIX')))).toEqual([
          ['t', 'a', ['collation'], ['collation']]
        ]);
      });

      test('tells a collation the column names on one side only, its type moved too', async () => {
        const changes = await across(
          `CREATE EXTENSION ltree; CREATE TABLE t (a ltree)`,
          `CREATE EXTENSION ltree; CREATE TABLE t (a text COLLATE "C")`
        );

        expect(columnsTold(changes)).toEqual([
          ['t', 'a', ['type', 'collation'], ['type', 'collation']]
        ]);
      });

      test('tells the same collation the column names on both sides the same', async () => {
        const made = `CREATE TABLE t (a text COLLATE "C")`;

        expect(await across(made, made)).toEqual([]);
      });

      test('tells a column that names the default collation the same as one that follows its type', async () => {
        // PostgreSQL stores the type's own collation for both, so it is no difference
        const named = `CREATE TABLE t (a text COLLATE "default")`;
        const followed = `CREATE TABLE t (a text)`;

        expect(await across(named, followed)).toEqual([]);
        expect(await across(followed, named)).toEqual([]);
      });

      test('tells the collation a domain gives its columns, whatever each column prints', async () => {
        // A domain `d` over `text COLLATE "C"` against one over `text`: both columns store their
        // type's collation and print none, yet the collations are not the same
        const collated = `CREATE DOMAIN d AS text COLLATE "C"; CREATE TABLE t (a d)`;
        const followed = `CREATE DOMAIN d AS text; CREATE TABLE t (a d)`;

        expect(await across(collated, followed)).toMatchObject([
          {
            type: 'column-changed',
            fields: { collation: { before: null, after: null } },
            differences: [
              {
                part: 'collation',
                kind: 'collation',
                before: `"C" (its type's)`,
                after: "default (its type's)"
              }
            ]
          }
        ]);
        expect(await across(followed, collated)).toMatchObject([
          { differences: [{ before: "default (its type's)", after: `"C" (its type's)` }] }
        ]);
        expect(await across(collated, collated)).toEqual([]);
      });
    });

    // Within one database a collation is a change only where a column names one of its own, as
    // across two: a column that follows its type's has the id its type gives it
    describe('the collation of a column, within one database', () => {
      // What each column change a migration makes names as changed, by table and column
      const fieldsOf = (changes: Change[]) =>
        changes.map((change) =>
          change.type === 'column-changed' ? [change.column.name, Object.keys(change.fields)] : []
        );

      test.each([
        ['ltree', 'text'],
        ['varchar', 'text'],
        ['text', 'ltree']
      ])('tells a column moved from %s to %s by its type alone', async (from, to) => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION ltree; CREATE TABLE t (a ${from})`);

        const changes = await migrate(
          sql,
          connection,
          `ALTER TABLE t ALTER COLUMN a TYPE ${to} USING a::${to}`
        );

        expect(fieldsOf(changes)).toEqual([['a', ['type']]]);
      });

      test('tells a collation the column names, made and dropped', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a text)');

        const made = await migrate(sql, connection, 'ALTER TABLE t ALTER a TYPE text COLLATE "C"');
        const dropped = await migrate(sql, connection, 'ALTER TABLE t ALTER a TYPE text');

        expect(fieldsOf(made)).toEqual([['a', ['collation']]]);
        expect(fieldsOf(dropped)).toEqual([['a', ['collation']]]);
      });
    });
  },
  { versions: 'every' }
);

// What PostgreSQL 18 adds to a constraint, compared across two databases: a key over a period
// (`conperiod`), which a plain key does not tell, and a foreign key that is NOT ENFORCED. They
// exist from 18 only, so the file's other suite, for every major, cannot hold them (as of
// 2026-12-10)
describePostgres(
  'the constraints of PostgreSQL 18, across two databases',
  () => {
    // The table `p` that both databases make, its primary key over a period or plain, and the
    // table `c` whose foreign key to it is over a period or plain. A plain foreign key cannot point
    // at a key over a period, so the two kinds sit in the two databases whole
    const periodTables = (period: boolean) => `CREATE EXTENSION btree_gist;
      CREATE TABLE p (id int, valid daterange,
        PRIMARY KEY (id, valid ${period ? 'WITHOUT OVERLAPS' : ''}));
      CREATE TABLE c (id int, valid daterange, CONSTRAINT c_fk
        FOREIGN KEY (id, ${period ? 'PERIOD' : ''} valid) REFERENCES p (id, ${period ? 'PERIOD' : ''} valid))`;

    test('tells a foreign key over a period against a plain one', async () => {
      const changes = await across(periodTables(true), periodTables(false));

      // The foreign key, and the key it points at, which is over a period on one side
      expect(constraintChanges(changes)).toEqual([
        ['c', 'c_fk', ['definition']],
        ['p', 'p_pkey', ['definition']]
      ]);
    });

    test('tells a primary key WITHOUT OVERLAPS against a plain one', async () => {
      const changes = await across(
        `CREATE EXTENSION btree_gist;
        CREATE TABLE p (id int, valid daterange, PRIMARY KEY (id, valid WITHOUT OVERLAPS))`,
        `CREATE EXTENSION btree_gist;
        CREATE TABLE p (id int, valid daterange, PRIMARY KEY (id, valid))`
      );

      expect(constraintChanges(changes)).toEqual([['p', 'p_pkey', ['definition']]]);
    });

    test('tells no change for the same keys over a period in each database', async () => {
      expect(await across(periodTables(true), periodTables(true))).toEqual([]);
    });

    test('tells a foreign key that is NOT ENFORCED against an enforced one by its flag', async () => {
      const made = (flag: string) => `CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE c (id int, CONSTRAINT c_fk FOREIGN KEY (id) REFERENCES p (id) ${flag})`;

      const changes = await across(made('NOT ENFORCED'), made(''));

      expect(constraintChanges(changes)).toEqual([['c', 'c_fk', ['enforced']]]);
    });
  },
  { versions: 'every', from: 18 }
);
