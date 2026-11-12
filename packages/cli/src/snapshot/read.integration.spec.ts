// `readSnapshot` and `readSnapshotIn` against the run's PostgreSQL 16: the tables and columns of a
// database with every field of a column, the ids that survive a rename and change on a drop, what
// is left out, a read that writes nothing and does not depend on the session's settings, and a
// server that can't be reached or a read that fails

import { describe, expect, onTestFinished, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';

import { openConnection } from '../connection/open.ts';
import { readOnly } from '../connection/session.ts';
import type { Settings } from '../connection/settings.ts';
import { plain } from '../lib/utils/words.ts';
import { closedPort, settingsOf } from '../test/postgres.fixtures.ts';
import { CONSTRAINTS } from './catalog.ts';
import { readSnapshot, readSnapshotIn } from './read.ts';
import type { Snapshot, SnapshotColumn, SnapshotConstraint, SnapshotTable } from './types.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshot(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(read.problem));
  }
  return read.snapshot;
}

// The words of a read's problem as plain text; undefined for a read that gave a snapshot
function problemOf(read: Awaited<ReturnType<typeof readSnapshot>>): string | undefined {
  return 'problem' in read ? plain(read.problem) : undefined;
}

// The oids of the built-in types a test reads, with the oid of the collation a column of each has
// by default: 100 for a type that has collations, 0 for one that has none. PostgreSQL 16 fixes
// them, unlike the oids of a type a test creates
const BUILTIN_TYPES = new Map([
  ['integer', { typeOid: 23, collationOid: 0 }],
  ['bigint', { typeOid: 20, collationOid: 0 }],
  ['text', { typeOid: 25, collationOid: 100 }],
  ['character varying(20)', { typeOid: 1043, collationOid: 100 }],
  ['numeric(10,2)', { typeOid: 1700, collationOid: 0 }],
  ['timestamp with time zone', { typeOid: 1184, collationOid: 0 }],
  ['text[]', { typeOid: 1009, collationOid: 100 }]
]);

// A column with the fields a test doesn't care about at their plain values: no modifier, no
// default and the oids of a built-in type, or any number for the type a test created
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
    typeModifier: -1,
    defaultStored: null,
    generatedStored: null,
    ...(BUILTIN_TYPES.get(type) ?? { typeOid: expect.any(Number), collationOid: 0 }),
    ...rest
  } satisfies SnapshotColumn;
}

// The one table of a snapshot named so, or the test fails with the tables it has
function tableNamed(snapshot: Snapshot, name: string): SnapshotTable {
  const found = snapshot.tables.find((table) => table.name === name);
  if (found === undefined) {
    throw new Error(`no table '${name}' in ${snapshot.tables.map((t) => t.name).join(', ')}`);
  }
  return found;
}

// The [namespace, name] of each table of a snapshot, in its order
function namesOf(snapshot: Snapshot): string[][] {
  return snapshot.tables.map((table) => [table.namespace, table.name]);
}

// The stored form of the default 5, as PostgreSQL 16 writes it without its location
const CONST_5 =
  '{CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 5 0 0 0 0 0 0 0 ]}';
// The stored form of the expression `a * 2` over a table's first column, written the same way
const A_TIMES_2 =
  '{OPEXPR :opno 514 :opfuncid 141 :opresulttype 23 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 1 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 1 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 2 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check `n > 0` over a table's column number n, as PostgreSQL 16 writes
// it without its location
function aGreaterThan0(n: number): string {
  return `{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno ${n} :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn ${n} } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }`;
}

// A constraint with the fields a test doesn't care about at their plain values: not deferrable,
// validated, with no reference and no stored check, and any number for its oid
function constraint(
  name: string,
  kind: SnapshotConstraint['kind'],
  definition: string,
  columns: number[],
  rest: Partial<SnapshotConstraint> = {}
) {
  return {
    oid: expect.any(Number),
    name,
    kind,
    definition,
    columns,
    deferrable: false,
    deferred: false,
    validated: true,
    references: null,
    checkStored: null,
    ...rest
  } satisfies SnapshotConstraint;
}

// A login role of the test's own, not a superuser; dropped when the test ends, after the test's
// database, from the server's own database
async function loginRole(connection: DatabaseConnection, sql: Client) {
  // The role, with a password made for it
  const user = `app_${randomUUID().replaceAll('-', '')}`;
  const password = randomUUID();
  await sql.query(`CREATE ROLE "${user}" LOGIN PASSWORD '${password}'`);

  // Dropped once its database is gone, as roles outlive a database
  onTestFinished(async () => {
    const client = new Client({ ...connection, database: 'postgres' });
    client.on('error', () => {});
    try {
      await client.connect();
      await client.query(`DROP ROLE "${user}"`);
    } finally {
      await client.end();
    }
  });
  return { user, password };
}

describePostgres("the run's server", () => {
  describe('readSnapshot', () => {
    test('gives no tables for an empty database', async () => {
      const { connection } = await freshDatabase();

      expect(await snapshotOf(connection)).toEqual({ tables: [], leftOut: [] });
    });

    test('orders tables by namespace and then name', async () => {
      const { connection, sql } = await freshDatabase();
      // Three tables made out of order, two schemas, one name in both
      await sql.query(`CREATE SCHEMA audit;
        CREATE TABLE public.users (id int);
        CREATE TABLE audit.users (id int);
        CREATE TABLE public.accounts (id int);`);

      const snapshot = await snapshotOf(connection);

      expect(namesOf(snapshot)).toEqual([
        ['audit', 'users'],
        ['public', 'accounts'],
        ['public', 'users']
      ]);
    });

    // Byte order puts upper case first, then '_' (0x5F), then lower case; a locale order does not
    test('orders tables in byte order, not in the database’s locale order', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE "apple" (id int);
        CREATE TABLE "Zebra" (id int);
        CREATE TABLE "_scratch" (id int);
        CREATE SCHEMA "Zed";
        CREATE TABLE "Zed".t (id int);
        CREATE SCHEMA audit;
        CREATE TABLE audit.logs (id int);`);

      const snapshot = await snapshotOf(connection);

      expect(namesOf(snapshot)).toEqual([
        ['Zed', 't'],
        ['audit', 'logs'],
        ['public', 'Zebra'],
        ['public', '_scratch'],
        ['public', 'apple']
      ]);
    });

    test('gives the oid and the attnum as numbers', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (id int)');

      const [table] = (await snapshotOf(connection)).tables;

      expect([typeof table?.oid, typeof table?.columns[0]?.attnum]).toEqual(['number', 'number']);
    });

    test('reads each column with its type as PostgreSQL writes it, in attnum order', async () => {
      const { connection, sql } = await freshDatabase();
      // An enum, and a column of each type the snapshot must write as format_type does
      await sql.query(`CREATE TYPE mood AS ENUM ('happy', 'sad');
        CREATE TABLE kinds (
          a integer, b bigint, c text, d varchar(20), e numeric(10,2),
          f timestamptz, g text[], h mood
        )`);

      const snapshot = await snapshotOf(connection);
      // The oid PostgreSQL gave the enum, which the last column's type oid has to be
      const mood = await sql.query(`SELECT 'public.mood'::regtype::oid AS o`);

      // The enum is written with its schema, as the read pins the search_path to pg_catalog
      expect(tableNamed(snapshot, 'kinds')).toEqual({
        oid: expect.any(Number),
        namespace: 'public',
        name: 'kinds',
        kind: 'table',
        columns: [
          column(1, 'a', 'integer'),
          column(2, 'b', 'bigint'),
          column(3, 'c', 'text'),
          column(4, 'd', 'character varying(20)', { typeModifier: 24 }),
          column(5, 'e', 'numeric(10,2)', { typeModifier: 655366 }),
          column(6, 'f', 'timestamp with time zone'),
          column(7, 'g', 'text[]'),
          column(8, 'h', 'public.mood', { typeOid: Number(mood.rows[0].o) })
        ],
        constraints: []
      });
    });

    test('puts each column with its own table, and none with a table that has none', async () => {
      const { connection, sql } = await freshDatabase();
      // Two tables with columns of their own, and one with none
      await sql.query(`CREATE TABLE a (x int, y text);
        CREATE TABLE b (z bigint);
        CREATE TABLE empty ();`);

      const snapshot = await snapshotOf(connection);

      expect([
        tableNamed(snapshot, 'a').columns,
        tableNamed(snapshot, 'b').columns,
        tableNamed(snapshot, 'empty').columns
      ]).toEqual([
        [column(1, 'x', 'integer'), column(2, 'y', 'text')],
        [column(1, 'z', 'bigint')],
        []
      ]);
    });

    test('lists a table’s columns by attnum, not by name', async () => {
      const { connection, sql } = await freshDatabase();
      // Names out of alphabetical order, and one added last that sorts first
      await sql.query(`CREATE TABLE t (z int, m int);
        ALTER TABLE t ADD COLUMN a int;`);

      const snapshot = await snapshotOf(connection);

      expect(tableNamed(snapshot, 't').columns.map((c) => [c.attnum, c.name])).toEqual([
        [1, 'z'],
        [2, 'm'],
        [3, 'a']
      ]);
    });

    test('reads NOT NULL, a default, both identities, a generated column and a collation', async () => {
      const { connection, sql } = await freshDatabase();
      // One column for each field: not null, a default, identity always and by default, a
      // stored expression, and a collation the type doesn't have
      await sql.query(`CREATE TABLE fields (
          a int NOT NULL,
          b int DEFAULT 5,
          c int GENERATED ALWAYS AS IDENTITY,
          d int GENERATED BY DEFAULT AS IDENTITY,
          e int GENERATED ALWAYS AS (a * 2) STORED,
          f text COLLATE "C"
        )`);

      const snapshot = await snapshotOf(connection);

      expect(tableNamed(snapshot, 'fields').columns).toEqual([
        column(1, 'a', 'integer', { notNull: true }),
        column(2, 'b', 'integer', { default: '5', defaultStored: CONST_5 }),
        column(3, 'c', 'integer', { notNull: true, identity: 'always' }),
        column(4, 'd', 'integer', { notNull: true, identity: 'by default' }),
        column(5, 'e', 'integer', { generated: '(a * 2)', generatedStored: A_TIMES_2 }),
        column(6, 'f', 'text', { collation: '"C"', collationOid: 950 })
      ]);
    });

    test('reads the stored form of a default without its locations', async () => {
      const { connection, sql } = await freshDatabase();
      // The same default set at two places in the SQL, which differ only by ':location'
      await sql.query(`CREATE TABLE t (a int DEFAULT 5);
        ALTER TABLE t ADD COLUMN b int DEFAULT      5`);

      const columns = tableNamed(await snapshotOf(connection), 't').columns;

      expect(columns.map((c) => c.defaultStored)).toEqual([CONST_5, CONST_5]);
    });

    test('leaves every location out of a stored form, the negative ones and the many', async () => {
      const { connection, sql } = await freshDatabase();
      // Defaults whose trees carry ':location -1' (a cast PostgreSQL adds itself) and several
      // positions in one tree (as of 2026-11-12, PostgreSQL 16)
      await sql.query(`CREATE TABLE t (
        b varchar(5) DEFAULT 'x', c numeric DEFAULT 1, d int DEFAULT (1 + 2 * 3)
      )`);
      const first = tableNamed(await snapshotOf(connection), 't').columns;

      // The same defaults set again, spaced otherwise, so every position in them moves
      await sql.query(`ALTER TABLE t ALTER COLUMN b SET DEFAULT   'x';
        ALTER TABLE t ALTER COLUMN c SET DEFAULT      1;
        ALTER TABLE t ALTER COLUMN d SET DEFAULT   (1+2*3)`);
      const again = tableNamed(await snapshotOf(connection), 't').columns;

      expect(first.map((c) => c.defaultStored)).toEqual([
        expect.stringMatching(/^(?!.*:location)\{FUNCEXPR /s),
        expect.stringMatching(/^(?!.*:location)\{FUNCEXPR /s),
        expect.stringMatching(/^(?!.*:location)\{OPEXPR /s)
      ]);
      expect(again.map((c) => c.defaultStored)).toEqual(first.map((c) => c.defaultStored));
    });

    test('names a collation with its schema, so two of one name differ', async () => {
      const { connection, sql } = await freshDatabase();
      // Collations of one name in two schemas, one named C beside the built-in C, and a column
      // of each
      await sql.query(`CREATE SCHEMA s1; CREATE SCHEMA s2;
        CREATE COLLATION s1.c1 (provider = libc, locale = 'C');
        CREATE COLLATION s2.c1 (provider = libc, locale = 'POSIX');
        CREATE COLLATION s2."C" (provider = libc, locale = 'C');
        CREATE TABLE t (
          a text COLLATE s1.c1, b text COLLATE s2.c1, c text COLLATE s2."C", d text COLLATE "C"
        )`);

      const snapshot = await snapshotOf(connection);

      expect(tableNamed(snapshot, 't').columns.map((c) => c.collation)).toEqual([
        's1.c1',
        's2.c1',
        's2."C"',
        '"C"'
      ]);
    });

    test('reads types and defaults the same whatever search_path the session has', async () => {
      const { connection, sql } = await freshDatabase();
      // An enum, a domain and a serial column outside public, a default in an array of the enum
      await sql.query(`CREATE SCHEMA app;
        CREATE TYPE app.mood AS ENUM ('a', 'b');
        CREATE DOMAIN app.dom AS int;
        CREATE TABLE app.t (m app.mood[] DEFAULT '{a}', s serial, d app.dom)`);
      const byDefault = await snapshotOf(connection);
      // Every session of this database now starts with app visible
      await sql.query(`ALTER DATABASE "${connection.database}" SET search_path = app, public`);

      const withAppVisible = await snapshotOf(connection);

      // The oids PostgreSQL gave the types the test created, to tie each column's to its own
      const oids = await sql.query(`SELECT 'app.mood[]'::regtype::oid AS mood_array,
        'app.dom'::regtype::oid AS dom`);
      const moodArray = Number(oids.rows[0].mood_array);
      const dom = Number(oids.rows[0].dom);

      expect({ same: withAppVisible, columns: tableNamed(byDefault, 't').columns }).toEqual({
        same: byDefault,
        columns: [
          column(1, 'm', 'app.mood[]', {
            default: "'{a}'::app.mood[]",
            typeOid: moodArray,
            defaultStored: expect.stringMatching(
              new RegExp(
                `^(?!.*:location)\\{CONST :consttype ${moodArray} :consttypmod -1 .*\\}$`,
                's'
              )
            )
          }),
          column(2, 's', 'integer', {
            notNull: true,
            default: "nextval('app.t_s_seq'::regclass)",
            defaultStored: expect.stringMatching(/^(?!.*:location)\{FUNCEXPR :funcid 480 .*\}$/s)
          }),
          column(3, 'd', 'app.dom', { typeOid: dom })
        ]
      });
    });

    test('leaves out a dropped column', async () => {
      const { connection, sql } = await freshDatabase();
      // The middle column dropped, which leaves a gap in the attnums
      await sql.query(`CREATE TABLE users (a int, b int, c int);
        ALTER TABLE users DROP COLUMN b;`);

      const snapshot = await snapshotOf(connection);

      expect(tableNamed(snapshot, 'users').columns).toEqual([
        column(1, 'a', 'integer'),
        column(3, 'c', 'integer')
      ]);
    });

    test('keeps the attnum of a renamed column', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (a int, b int)');
      const before = await snapshotOf(connection);
      // The second column renamed
      await sql.query('ALTER TABLE users RENAME COLUMN b TO renamed');

      const after = await snapshotOf(connection);

      expect([
        tableNamed(before, 'users').columns.map((c) => [c.attnum, c.name]),
        tableNamed(after, 'users').columns.map((c) => [c.attnum, c.name])
      ]).toEqual([
        [
          [1, 'a'],
          [2, 'b']
        ],
        [
          [1, 'a'],
          [2, 'renamed']
        ]
      ]);
    });

    test('gives a new attnum to a column dropped and added again under the same name', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (a int, b int)');
      // The second column dropped and added again
      await sql.query(`ALTER TABLE users DROP COLUMN b;
        ALTER TABLE users ADD COLUMN b int;`);

      const snapshot = await snapshotOf(connection);

      expect(tableNamed(snapshot, 'users').columns.map((c) => [c.attnum, c.name])).toEqual([
        [1, 'a'],
        [3, 'b']
      ]);
    });

    test('keeps the oid of a renamed table', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (a int)');
      const before = tableNamed(await snapshotOf(connection), 'users');
      // The table renamed
      await sql.query('ALTER TABLE users RENAME TO people');

      const after = tableNamed(await snapshotOf(connection), 'people');

      expect(after.oid).toBe(before.oid);
    });

    test('gives a new oid to a table dropped and created again under the same name', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (a int)');
      const before = tableNamed(await snapshotOf(connection), 'users');
      await sql.query(`DROP TABLE users; CREATE TABLE users (a int);`);

      const after = tableNamed(await snapshotOf(connection), 'users');

      expect(after.oid).not.toBe(before.oid);
    });

    test('reads a partitioned table and each partition as a table of its own', async () => {
      const { connection, sql } = await freshDatabase();
      // A table partitioned by range, and one partition of it
      await sql.query(`CREATE TABLE events (at int, note text) PARTITION BY RANGE (at);
        CREATE TABLE events_low PARTITION OF events FOR VALUES FROM (0) TO (100);`);

      const snapshot = await snapshotOf(connection);

      expect(
        snapshot.tables.map((table) => [table.name, table.kind, table.columns.length])
      ).toEqual([
        ['events', 'partitioned', 2],
        ['events_low', 'table', 2]
      ]);
    });

    test('leaves out the other relations, such as views, foreign tables and composite types', async () => {
      const { connection, sql } = await freshDatabase();
      // One table, and one of each other relation made on it or beside it
      await sql.query(`CREATE TABLE users (id int);
        CREATE VIEW users_view AS SELECT id FROM users;
        CREATE MATERIALIZED VIEW users_cached AS SELECT id FROM users;
        CREATE SEQUENCE counter;
        CREATE INDEX users_id ON users (id);
        CREATE FOREIGN DATA WRAPPER stub;
        CREATE SERVER stub_server FOREIGN DATA WRAPPER stub;
        CREATE FOREIGN TABLE remote_users (id int) SERVER stub_server;
        CREATE TYPE pair AS (x int, y int);`);

      const snapshot = await snapshotOf(connection);

      expect(namesOf(snapshot)).toEqual([['public', 'users']]);
    });

    test('leaves out the tables of a session’s temporary schema', async () => {
      const { connection, sql } = await freshDatabase();
      // A temporary table, which lives in a pg_temp_N schema of the harness's session
      await sql.query('CREATE TEMPORARY TABLE scratch (id int)');

      expect(await snapshotOf(connection)).toEqual({ tables: [], leftOut: [] });
    });

    test('keeps the tables of a schema whose name only starts with pg', async () => {
      const { connection, sql } = await freshDatabase();
      // A schema named pgtools, which 'pg_%' would match were '_' a wildcard
      await sql.query('CREATE SCHEMA pgtools; CREATE TABLE pgtools.jobs (id int);');

      const snapshot = await snapshotOf(connection);

      expect(namesOf(snapshot)).toEqual([['pgtools', 'jobs']]);
    });

    test('keeps those tables with standard_conforming_strings off', async () => {
      const { connection, sql } = await freshDatabase();
      // A schema named pgx, and every session of this database reading '\' as an escape
      await sql.query(`CREATE SCHEMA pgx; CREATE TABLE pgx.visible (id int);
        ALTER DATABASE "${connection.database}" SET standard_conforming_strings = off`);

      const snapshot = await snapshotOf(connection);

      expect(namesOf(snapshot)).toEqual([['pgx', 'visible']]);
    });

    test('says why a read that fails after connecting failed, and leaves no session behind', async () => {
      const { connection, sql } = await freshDatabase();
      // A role that can connect but cannot read the defaults the columns query joins
      await sql.query('REVOKE SELECT ON pg_catalog.pg_attrdef FROM PUBLIC');
      const role = await loginRole(connection, sql);

      const read = await readSnapshot(settingsOf(connection, undefined, role));

      const sessions = await sql.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND usename = $2',
        [connection.database, role.user]
      );

      expect({ said: problemOf(read), sessions: sessions.rows }).toEqual({
        said: `${connection.host}:${connection.port} answered with an error: permission denied for table pg_attrdef`,
        sessions: [{ n: 0 }]
      });
    });

    describe('constraints', () => {
      test('reads a composite primary key with its columns in key order', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, b int, c int, CONSTRAINT pk PRIMARY KEY (c, a))');

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([
          constraint('pk', 'primary-key', 'PRIMARY KEY (c, a)', [3, 1])
        ]);
      });

      test('reads a unique constraint over two columns', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE (a, b))');

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([
          constraint('u', 'unique', 'UNIQUE (a, b)', [1, 2])
        ]);
      });

      test('reads a foreign key to another schema’s table with its actions and match', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA other;
          CREATE TABLE other.parent (x int, y int, PRIMARY KEY (y, x));
          CREATE TABLE t (a int, b int, CONSTRAINT fk FOREIGN KEY (a, b)
            REFERENCES other.parent (y, x) MATCH FULL ON DELETE CASCADE ON UPDATE SET NULL)`);
        const parent = await sql.query(`SELECT 'other.parent'::regclass::oid AS o`);

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([
          constraint(
            'fk',
            'foreign-key',
            'FOREIGN KEY (a, b) REFERENCES other.parent(y, x) MATCH FULL ON UPDATE SET NULL ON DELETE CASCADE',
            [1, 2],
            {
              references: {
                tableOid: Number(parent.rows[0].o),
                namespace: 'other',
                name: 'parent',
                columns: [2, 1],
                onUpdate: 'set null',
                onDelete: 'cascade',
                match: 'full'
              }
            }
          )
        ]);
      });

      test('reads the other actions of a foreign key, and its default ones', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
          CREATE TABLE t (a int DEFAULT 1, b int, c int,
            CONSTRAINT f1 FOREIGN KEY (a) REFERENCES p ON DELETE SET DEFAULT ON UPDATE RESTRICT,
            CONSTRAINT f2 FOREIGN KEY (b) REFERENCES p,
            CONSTRAINT f3 FOREIGN KEY (c) REFERENCES p ON DELETE NO ACTION)`);

        const snapshot = await snapshotOf(connection);

        expect(
          tableNamed(snapshot, 't').constraints.map((c) => [
            c.name,
            c.references?.onUpdate,
            c.references?.onDelete,
            c.references?.match
          ])
        ).toEqual([
          ['f1', 'restrict', 'set default', 'simple'],
          ['f2', 'no action', 'no action', 'simple'],
          ['f3', 'no action', 'no action', 'simple']
        ]);
      });

      test('reads a deferrable constraint that starts deferred', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int,
          CONSTRAINT d1 UNIQUE (a) DEFERRABLE INITIALLY DEFERRED,
          CONSTRAINT d2 UNIQUE (a) DEFERRABLE INITIALLY IMMEDIATE)`);

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([
          constraint('d1', 'unique', 'UNIQUE (a) DEFERRABLE INITIALLY DEFERRED', [1], {
            deferrable: true,
            deferred: true
          }),
          constraint('d2', 'unique', 'UNIQUE (a) DEFERRABLE', [1], { deferrable: true })
        ]);
      });

      test('reads a check with its stored form, without its locations', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (z int, a int, CONSTRAINT ck CHECK (a > 0))');

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([
          constraint('ck', 'check', 'CHECK ((a > 0))', [2], { checkStored: aGreaterThan0(2) })
        ]);
      });

      test('reads a check added NOT VALID as not validated', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int);
          ALTER TABLE t ADD CONSTRAINT nv CHECK (a > 0) NOT VALID`);

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([
          constraint('nv', 'check', 'CHECK ((a > 0)) NOT VALID', [1], {
            validated: false,
            checkStored: aGreaterThan0(1)
          })
        ]);
      });

      // A range type's gist operator class is built in, so no extension is needed
      test('reads an exclusion constraint over a range', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, r int4range,
          CONSTRAINT ex EXCLUDE USING gist (r WITH &&))`);

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([
          constraint('ex', 'exclusion', 'EXCLUDE USING gist (r WITH &&)', [2])
        ]);
      });

      test('reads an exclusion over an expression with column 0', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, b int,
          CONSTRAINT ex EXCLUDE USING gist ((int4range(a, b)) WITH &&))`);

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([
          constraint('ex', 'exclusion', 'EXCLUDE USING gist (int4range(a, b) WITH &&)', [0])
        ]);
      });

      test('reads a check over no column with no columns', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, CONSTRAINT no_column CHECK (true))');

        const snapshot = await snapshotOf(connection);

        expect(
          tableNamed(snapshot, 't').constraints.map((c) => [c.name, c.kind, c.columns])
        ).toEqual([['no_column', 'check', []]]);
      });

      // The query is restricted to the covered tables: PostgreSQL's own catalogs hold constraints
      // of their own, which a snapshot attaches to no table
      test('asks only for the constraints of the covered tables', async () => {
        const { sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int PRIMARY KEY)');

        const asked = await sql.query(CONSTRAINTS);

        expect(asked.rows.map((row) => row.name)).toEqual(['t_pkey']);
      });

      // A partition is a table of its own: it lists what it receives from its parent without a
      // clone (a check, as of PostgreSQL 16), as an INHERITS child does, but not the clone of
      // its parent's primary key, which has the parent's constraint as its `conparentid`
      test('reads what a partition and an inheriting child receive, but not a partition’s clones', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE pt (id int, k int, CONSTRAINT pt_pk PRIMARY KEY (id, k),
            CONSTRAINT pt_ck CHECK (id > 0)) PARTITION BY RANGE (id);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          CREATE TABLE c0 (a int, CONSTRAINT c0_ck CHECK (a > 0));
          CREATE TABLE ch () INHERITS (c0)`);

        const snapshot = await snapshotOf(connection);

        expect(
          ['pt', 'pt1', 'c0', 'ch'].map((n) =>
            tableNamed(snapshot, n).constraints.map((c) => [c.name, c.kind])
          )
        ).toEqual([
          [
            ['pt_ck', 'check'],
            ['pt_pk', 'primary-key']
          ],
          [['pt_ck', 'check']],
          [['c0_ck', 'check']],
          [['c0_ck', 'check']]
        ]);
      });

      test('gives a detached partition the keys it had only as clones', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE pt (id int PRIMARY KEY) PARTITION BY RANGE (id);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          ALTER TABLE pt DETACH PARTITION pt1`);

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 'pt1').constraints.map((c) => c.name)).toEqual(['pt1_pkey']);
      });

      // PostgreSQL adds a foreign key to the referencing table for each partition it points at,
      // under a name of its own: the person wrote one
      test('reads one foreign key to a partitioned table, not its clones per partition', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE tgt (id int, k int, PRIMARY KEY (id, k))
            PARTITION BY RANGE (id);
          CREATE TABLE tgt1 PARTITION OF tgt FOR VALUES FROM (0) TO (10);
          CREATE TABLE tgt2 PARTITION OF tgt FOR VALUES FROM (10) TO (20);
          CREATE TABLE src (id int, k int);
          ALTER TABLE src ADD CONSTRAINT sfk FOREIGN KEY (id, k) REFERENCES tgt (id, k)`);

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 'src').constraints.map((c) => c.name)).toEqual(['sfk']);
      });

      test('reads every kind on one table, ordered by name in byte order', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
          CREATE TABLE t (id int, a int, r int4range,
            CONSTRAINT "b_unique" UNIQUE (a), CONSTRAINT "Z_pk" PRIMARY KEY (id),
            CONSTRAINT "_ex" EXCLUDE USING gist (r WITH &&),
            CONSTRAINT "a_fk" FOREIGN KEY (a) REFERENCES p, CONSTRAINT "a_check" CHECK (a > 0))`);

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints.map((c) => [c.name, c.kind])).toEqual([
          ['Z_pk', 'primary-key'],
          ['_ex', 'exclusion'],
          ['a_check', 'check'],
          ['a_fk', 'foreign-key'],
          ['b_unique', 'unique']
        ]);
      });

      test('puts each constraint with its own table, and none with a table that has none', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE a (x int UNIQUE);
          CREATE TABLE b (y int PRIMARY KEY);
          CREATE TABLE empty (z int)`);

        const snapshot = await snapshotOf(connection);

        expect(
          ['a', 'b', 'empty'].map((n) => tableNamed(snapshot, n).constraints.map((c) => c.name))
        ).toEqual([['a_x_key'], ['b_pkey'], []]);
      });

      test('gives the oids and the attnums as numbers', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
          CREATE TABLE t (a int REFERENCES p)`);

        const [fk] = tableNamed(await snapshotOf(connection), 't').constraints;

        expect([
          typeof fk?.oid,
          typeof fk?.columns[0],
          typeof fk?.references?.tableOid,
          typeof fk?.references?.columns[0]
        ]).toEqual(['number', 'number', 'number', 'number']);
      });

      test('keeps the oid, the columns and the stored check when columns and constraints are renamed', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE (a, b),
          CONSTRAINT ck CHECK (a > 0))`);
        const before = tableNamed(await snapshotOf(connection), 't').constraints;

        await sql.query(`ALTER TABLE t RENAME COLUMN a TO aa;
          ALTER TABLE t RENAME CONSTRAINT u TO u2`);
        const after = tableNamed(await snapshotOf(connection), 't').constraints;

        expect(after.map((c) => [c.oid, c.name, c.definition, c.columns, c.checkStored])).toEqual([
          [before[0]?.oid, 'ck', 'CHECK ((aa > 0))', [1], before[0]?.checkStored],
          [before[1]?.oid, 'u2', 'UNIQUE (aa, b)', [1, 2], null]
        ]);
      });

      test('gives a new oid to a constraint dropped and added under its name', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, CONSTRAINT u UNIQUE (a))');
        const before = tableNamed(await snapshotOf(connection), 't').constraints;

        await sql.query(
          'ALTER TABLE t DROP CONSTRAINT u; ALTER TABLE t ADD CONSTRAINT u UNIQUE (a)'
        );
        const after = tableNamed(await snapshotOf(connection), 't').constraints;

        expect(after[0]?.oid).not.toBe(before[0]?.oid);
      });

      test('leaves out NOT NULL, which PostgreSQL 16 does not keep as a constraint', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int NOT NULL)');

        const snapshot = await snapshotOf(connection);

        expect(tableNamed(snapshot, 't').constraints).toEqual([]);
      });
    });
  });

  describe('readSnapshotIn', () => {
    // Runs work in a read-only session on the test's database, the connection ended after
    async function inSession<Result>(
      connection: DatabaseConnection,
      work: (client: Client) => Promise<Result>
    ): Promise<Result> {
      const opened = await openConnection(settingsOf(connection));
      if ('problem' in opened) {
        throw new Error(plain(opened.problem));
      }
      try {
        return await readOnly(opened.client, work);
      } finally {
        await opened.client.end();
      }
    }

    test('reads in a session that refuses a write, and changes nothing', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (id int)');

      const read = await inSession(connection, async (session) => ({
        snapshot: await readSnapshotIn(session),
        // Named with its schema, as the read leaves the session's search_path at pg_catalog
        write: await session.query('INSERT INTO public.users VALUES (1)').then(
          () => undefined,
          (error: unknown) => error
        )
      }));

      expect({ names: read.snapshot.tables.map((t) => t.name), write: read.write }).toEqual({
        names: ['users'],
        write: expect.objectContaining({ code: '25006' })
      });
    });

    // No query per table (no N+1). The queries are counted because the harness has no timing
    // helper yet; this does not rule out slow work inside a query.
    test('asks the same number of queries however many tables there are', async () => {
      const small = await freshDatabase();
      await small.sql.query('CREATE TABLE t1 (a int, b int)');
      const large = await freshDatabase();
      // Sixty tables of ten columns each
      await large.sql.query(
        Array.from(
          { length: 60 },
          (_, i) =>
            `CREATE TABLE t${i} (${Array.from({ length: 10 }, (_, j) => `c${j} int`).join(', ')});`
        ).join('\n')
      );

      const counted = async (connection: DatabaseConnection) =>
        inSession(connection, async (session) => {
          const asked: string[] = [];
          const original = session.query.bind(session);
          session.query = (...args: unknown[]) => {
            asked.push(String(args[0]));
            return Reflect.apply(original, session, args);
          };
          const snapshot = await readSnapshotIn(session);
          return {
            queries: asked.length,
            tables: snapshot.tables.length,
            columns: snapshot.tables.reduce((n, table) => n + table.columns.length, 0)
          };
        });

      // Four statements: the search_path pinned, then the tables, the columns and the constraints
      expect([await counted(small.connection), await counted(large.connection)]).toEqual([
        { queries: 4, tables: 1, columns: 2 },
        { queries: 4, tables: 60, columns: 600 }
      ]);
    });
  });
});

// What needs no server of the run's: a port nothing listens on
describe("readSnapshot, without the run's server", () => {
  test('says why a server that can’t be reached can’t be read, and throws nothing', async () => {
    const port = await closedPort();
    // Settings for a server at 127.0.0.1 and the closed port, everything else made up
    const settings: Settings = {
      host: '127.0.0.1',
      port,
      database: 'app',
      user: 'app',
      password: 'secret',
      tls: { mode: 'disable', chosen: true },
      channelBinding: 'prefer',
      ignored: []
    };

    const read = await readSnapshot(settings);

    expect(problemOf(read)).toBe(
      `127.0.0.1:${port} refused the connection: is PostgreSQL running there?`
    );
  });
});
