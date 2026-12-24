// `readSnapshot` and `readSnapshotIn` against the run's PostgreSQL: the tables and columns of a
// database with every field of a column, the ids that survive a rename and change on a drop, what
// is left out, a read that writes nothing and does not depend on the session's settings, and a
// server that can't be reached or a read that fails

import { describe, expect, onTestFinished, spyOn, test } from 'bun:test';
import { Client } from 'pg';

import { PINNED_SEARCH_PATH } from '@bfloo/database/connection/constants';
import { failureSentence } from '@bfloo/database/connection/explain';
import { openConnection } from '@bfloo/database/connection/open';
import { readOnly } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { closedPort, cuttingRelay, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  type DatabaseConnection,
  describePostgres,
  eventually,
  forMajor,
  freshDatabase,
  testRole
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { changesAcross } from '../diff/across.fixtures.ts';
import { onServer } from '../test/node-trees.fixtures.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { CONSTRAINTS, DISPLAY_PATH } from './catalog.ts';
import { PRINT_SETTINGS } from './constants.ts';
import { emptyIdentities } from './identities.ts';
import { readSchemasIn, readSnapshot, readSnapshotIn } from './read.ts';
import { treesByName } from './trees-by-name.ts';
import type {
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotEnum,
  SnapshotIndex,
  SnapshotTable,
  StoredTrees
} from './types.ts';

// The schemas the tests that give one list read: the one every fresh database has
const PUBLIC_ONLY = ['public'];

// What a snapshot of a database that holds no table reads besides its tables: the server's byte
// order (little, on every machine the specs run on), its major, version and encoding, and no id to name
// (as of 2026-12-10)
const NOTHING_NAMED = {
  byteOrder: 'little',
  identities: emptyIdentities(),
  server: { major: expect.any(Number), version: expect.any(String), encoding: 'UTF8' }
} as const;

// The trees of a table whose columns, named here, have no default and no generation expression,
// with no constraint, no index and no partitioning (as of 2026-12-10)
function noTrees(columns: string[]): StoredTrees {
  return {
    columns: columns.map((name) => ({ name, default: null, generated: null })),
    constraints: [],
    indexes: [],
    partition: { bound: null, key: null }
  };
}

// The snapshot of a test's database in every schema it has, read as the CLI reads it (as the login
// given, when there is one), or the test fails with why not
async function snapshotOf(
  connection: DatabaseConnection,
  login: { user?: string; password?: string } = {}
): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection, undefined, login));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// The time limit on each statement of a read-only session, in milliseconds: ten seconds
const LIMIT = 10_000;

// A read's problem as a sentence in plain text; undefined for a read that gave a snapshot
function problemOf(read: Awaited<ReturnType<typeof readSnapshot>>): string | undefined {
  return 'problem' in read ? plain(failureSentence(read.problem)) : undefined;
}

// The snapshot of the public schema read with a time limit of `limit` milliseconds while another
// session holds `table` in ACCESS EXCLUSIVE mode, the lock let go once the read has ended (as of
// 2026-12-23)
async function readWhileLocked(
  connection: DatabaseConnection,
  table: string,
  limit: number
): Promise<Awaited<ReturnType<typeof readSnapshot>>> {
  // 1. The other session, its errors left to the read's own checks
  const holder = new Client({ ...connection });
  holder.on('error', () => {});
  await holder.connect();

  // 2. The lock taken in a transaction left open, the read made, and the session ended either way
  try {
    await holder.query('BEGIN');
    await holder.query(`LOCK TABLE ${holder.escapeIdentifier(table)} IN ACCESS EXCLUSIVE MODE`);
    return await readSnapshot(
      { ...settingsOf(connection), limits: { connect: 10_000, query: limit } },
      PUBLIC_ONLY
    );
  } finally {
    await holder.end().catch(() => {});
  }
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
// default, a NOT NULL that is validated, a generated column stored unless a test says otherwise,
// and the oids of a built-in type, or any number for the type a test created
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

// The snapshot of the schema `public` as `connection` reads it, or the test fails with why not
async function readPublic(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshot(settingsOf(connection), ['public']);
  if ('problem' in read) throw new Error(problemOf(read));
  return read.snapshot;
}

// One table of the schema `public` as `connection` reads it, or the test fails with why not
async function readTable(connection: DatabaseConnection, table: string): Promise<SnapshotTable> {
  return tableNamed(await readPublic(connection), table);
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
// validated and enforced, with no reference, no stored check and not NO INHERIT, and any number
// for its oid and, for a primary key, unique or exclusion constraint, for its backing index's
function constraint(
  name: string,
  kind: SnapshotConstraint['kind'],
  definition: string,
  columns: number[],
  columnNames: string[],
  rest: Partial<SnapshotConstraint> = {}
) {
  const backed = ['primary-key', 'unique', 'exclusion'].includes(kind);
  return {
    oid: expect.any(Number),
    name,
    kind,
    definition,
    columns,
    columnNames,
    deferrable: false,
    deferred: false,
    validated: true,
    enforced: true,
    references: null,
    checkStored: null,
    noInherit: false,
    backingIndexOid: backed ? expect.any(Number) : null,
    backingStored: backed ? { includes: [], expressions: null, predicate: null } : null,
    ...rest
  } satisfies SnapshotConstraint;
}

// An index with the fields a test doesn't care about at their plain values: a btree, not unique,
// over columns only, with no condition, valid, and any number for its oid
function index(
  name: string,
  definition: string,
  columns: number[],
  keyNames: string[],
  rest: Partial<SnapshotIndex> = {}
) {
  return {
    oid: expect.any(Number),
    name,
    definition,
    method: 'btree',
    unique: false,
    columns,
    keyNames,
    includes: [],
    includeNames: [],
    expressionsStored: null,
    predicateStored: null,
    nullsNotDistinct: false,
    valid: true,
    options: null,
    ...rest
  } satisfies SnapshotIndex;
}

// The indexes of one table of a snapshot, by name
function indexesOf(snapshot: Snapshot, table: string): SnapshotIndex[] {
  return tableNamed(snapshot, table).indexes;
}

// The name and oid of each index of one table of a snapshot, in its order
function indexOids(snapshot: Snapshot, table: string): [string, number][] {
  return indexesOf(snapshot, table).map((found) => [found.name, found.oid]);
}

// An enum type with the labels given, in their order, and any number for every oid
function enumType(name: string, labels: string[], namespace = 'public') {
  return {
    oid: expect.any(Number),
    arrayOid: expect.any(Number),
    namespace,
    name,
    labels: labels.map((label) => ({ oid: expect.any(Number), label }))
  } satisfies SnapshotEnum;
}

describePostgres(
  "the run's server",
  () => {
    describe('readSnapshot', () => {
      // The server is told the settings' query limit, not their connect limit, which differs here
      test('holds the read to the settings query limit, not the connect limit', async () => {
        const { connection } = await freshDatabase();
        const spy = spyOn(Client.prototype, 'query');
        onTestFinished(() => spy.mockRestore());

        await readSnapshot(
          { ...settingsOf(connection), limits: { connect: 20_000, query: 3_000 } },
          PUBLIC_ONLY
        );

        const statements = spy.mock.calls.map(([statement]) => statement);

        expect(statements).toContainEqual(
          expect.stringContaining('SET LOCAL statement_timeout = 3000')
        );
      });

      // A relay ends the connection as the tables are asked for (it cuts on the first statement that
      // mentions `pg_class`), with no word from the server, as a dropped network does
      test('says a connection closed partway through the read, and to try again', async () => {
        const { connection } = await freshDatabase();
        const relay = await cuttingRelay(connection, 'pg_class');

        const read = await readSnapshot({ ...settingsOf(connection), ...relay }, PUBLIC_ONLY);

        expect(read).toEqual({
          problem: {
            what: [`127.0.0.1:${relay.port} closed the connection partway`],
            next: ['try again']
          }
        });
      });

      test('gives no tables for an empty database', async () => {
        const { connection } = await freshDatabase();

        expect(await snapshotOf(connection)).toEqual({
          tables: [],
          enums: [],
          leftOut: [],
          schemas: ['public'],
          references: [],
          ...NOTHING_NAMED
        });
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
          partitionOf: null,
          partitionKey: null,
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
          constraints: [],
          indexes: [],
          clonedConstraints: [],
          clonedIndexes: [],
          trees: noTrees('abcdefgh'.split(''))
        });
      });

      test('reads the types under a domain of a column, and none for any other type', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE s AS ENUM ('a');
        CREATE DOMAIN d AS integer;
        CREATE DOMAIN v AS varchar(5);
        CREATE DOMAIN d1 AS integer;
        CREATE DOMAIN d2 AS d1;
        CREATE DOMAIN e AS s;
        CREATE TABLE t (
          a d, b v, c d2, x d[], f e, i integer, j integer[], k s
        )`);

        const columns = tableNamed(await snapshotOf(connection), 't').columns;

        expect(columns.map(({ name, typeOver }) => [name, typeOver])).toEqual([
          ['a', 'integer'],
          ['b', 'character varying(5)'],
          ['c', 'public.d1 over integer'],
          ['x', 'integer'],
          ['f', 'public.s'],
          ['i', null],
          ['j', null],
          ['k', null]
        ]);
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

        expect<unknown>(tableNamed(snapshot, 'fields').columns).toEqual(
          onServer(connection, [
            column(1, 'a', 'integer', { notNull: true }),
            column(2, 'b', 'integer', { default: '5', defaultStored: CONST_5 }),
            column(3, 'c', 'integer', { notNull: true, identity: 'always' }),
            column(4, 'd', 'integer', { notNull: true, identity: 'by default' }),
            column(5, 'e', 'integer', { generated: '(a * 2)', generatedStored: A_TIMES_2 }),
            column(6, 'f', 'text', { collation: '"C"', collationOid: 950 })
          ])
        );
      });

      test('names the type and the collation of every column in the identities', async () => {
        const { connection, sql } = await freshDatabase();
        // A person's enum and a person's collation, which no other part of the snapshot names
        await sql.query(`CREATE TYPE mood AS ENUM ('ok');
          CREATE COLLATION shouting FROM "C";
          CREATE TABLE t (m mood, s text COLLATE shouting)`);

        const snapshot = await snapshotOf(connection);

        const { identities } = snapshot;
        const [m, s] = tableNamed(snapshot, 't').columns;

        expect([
          identities.names.type.get(m?.typeOid ?? 0),
          identities.names.collation.get(s?.collationOid ?? 0)
        ]).toMatchObject([
          { identity: { kind: 'type', owner: { schema: 'public' }, name: 'mood' } },
          { identity: { kind: 'collation', owner: { schema: 'public' }, name: 'shouting' } }
        ]);
      });

      test('reads the stored form of a default without its locations', async () => {
        const { connection, sql } = await freshDatabase();
        // The same default set at two places in the SQL, which differ only by ':location'
        await sql.query(`CREATE TABLE t (a int DEFAULT 5);
        ALTER TABLE t ADD COLUMN b int DEFAULT      5`);

        const columns = tableNamed(await snapshotOf(connection), 't').columns;

        // Typed as unknown, as `onServer` gives its value
        expect<unknown>(columns.map((c) => c.defaultStored)).toEqual(
          onServer(connection, [CONST_5, CONST_5])
        );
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
          expect.stringMatching(/^(?!.*location)\{"tag":"FUNCEXPR",/s),
          expect.stringMatching(/^(?!.*location)\{"tag":"FUNCEXPR",/s),
          expect.stringMatching(/^(?!.*location)\{"tag":"OPEXPR",/s)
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
                  `^(?!.*location)\\{"tag":"CONST","fields":\\{"consttype":${moodArray},.*\\}\\}$`,
                  's'
                )
              )
            }),
            column(2, 's', 'integer', {
              notNull: true,
              default: "nextval('app.t_s_seq'::regclass)",
              defaultStored: expect.stringMatching(
                /^(?!.*location)\{"tag":"FUNCEXPR","fields":\{"funcid":480,.*\}\}$/s
              )
            }),
            column(3, 'd', 'app.dom', { typeOid: dom, typeOver: 'integer' })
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

        expect(await snapshotOf(connection)).toEqual({
          tables: [],
          enums: [],
          leftOut: [],
          schemas: ['public'],
          references: [],
          ...NOTHING_NAMED
        });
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
        const role = await testRole(connection, sql, 'app');

        const read = await readSnapshot(settingsOf(connection, undefined, role), PUBLIC_ONLY);

        const sessions = await sql.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND usename = $2',
          [connection.database, role.user]
        );

        expect({ said: problemOf(read), sessions: sessions.rows }).toEqual({
          said: `${connection.host}:${connection.port} answered with an error: permission denied for table pg_attrdef.`,
          sessions: [{ n: 0 }]
        });
      });

      // Another session holds a table the read needs (ACCESS EXCLUSIVE, as a migration running in
      // production would): the read waits past its short limit, and the words say the server
      // answered, and the next step names a lock, a busy server and the network, not one cause
      // (as of 2026-12-23)
      test('says a read held up by another session’s lock did not finish in time, and a lock may be why', async () => {
        const { connection, sql } = await freshDatabase();
        // A table with a check, whose expression the read prints and so needs the table for
        await sql.query('CREATE TABLE held (id int, CHECK (id > 0))');

        const read = await readWhileLocked(connection, 'held', 1_000);

        expect({ read, said: problemOf(read) }).toMatchObject({
          read: { problem: { timedOut: true } },
          said: `${connection.host}:${connection.port} answered, but a read did not finish in time: look in pg_stat_activity and pg_locks for another session's lock or a busy server, or check the network, then run it again.`
        });
      });

      describe('constraints', () => {
        test('reads a composite primary key with its columns in key order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int, c int, CONSTRAINT pk PRIMARY KEY (c, a))');

          const snapshot = await snapshotOf(connection);

          expect(tableNamed(snapshot, 't').constraints).toEqual([
            constraint('pk', 'primary-key', 'PRIMARY KEY (c, a)', [3, 1], ['c', 'a'])
          ]);
        });

        test('reads a unique constraint over two columns', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE (a, b))');

          const snapshot = await snapshotOf(connection);

          expect(tableNamed(snapshot, 't').constraints).toEqual([
            constraint('u', 'unique', 'UNIQUE (a, b)', [1, 2], ['a', 'b'])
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
              ['a', 'b'],
              {
                references: {
                  tableOid: Number(parent.rows[0].o),
                  namespace: 'other',
                  name: 'parent',
                  columns: [2, 1],
                  columnNames: ['y', 'x'],
                  onUpdate: 'set null',
                  onDelete: 'cascade',
                  onDeleteColumns: [],
                  onDeleteColumnNames: [],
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

        test('reads the columns of ON DELETE SET NULL (...) and SET DEFAULT (...), none for a plain action or a non-key', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (x int, y int, PRIMARY KEY (x, y));
          CREATE TABLE t (a int, b int, c int, CONSTRAINT u UNIQUE (c),
            CONSTRAINT dflt FOREIGN KEY (a, b) REFERENCES p ON DELETE SET DEFAULT (b),
            CONSTRAINT named FOREIGN KEY (a, b) REFERENCES p ON DELETE SET NULL (b),
            CONSTRAINT plain FOREIGN KEY (a, b) REFERENCES p ON DELETE SET NULL)`);

          const snapshot = await snapshotOf(connection);

          expect(
            tableNamed(snapshot, 't').constraints.map((c) => [
              c.name,
              c.references?.onDeleteColumns ?? null
            ])
          ).toEqual([
            ['dflt', [2]],
            ['named', [2]],
            ['plain', []],
            ['u', null]
          ]);
        });

        test('reads NO INHERIT of a check, false for a plain check, a primary key and a foreign key', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (x int PRIMARY KEY);
          CREATE TABLE t (a int, CONSTRAINT pk PRIMARY KEY (a),
            CONSTRAINT fk FOREIGN KEY (a) REFERENCES p,
            CONSTRAINT plain CHECK (a > 0),
            CONSTRAINT noinh CHECK (a > 1) NO INHERIT)`);

          const snapshot = await snapshotOf(connection);

          expect(tableNamed(snapshot, 't').constraints.map((c) => [c.name, c.noInherit])).toEqual([
            ['fk', false],
            ['noinh', true],
            ['pk', false],
            ['plain', false]
          ]);
        });

        test('reads a deferrable constraint that starts deferred', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int,
          CONSTRAINT d1 UNIQUE (a) DEFERRABLE INITIALLY DEFERRED,
          CONSTRAINT d2 UNIQUE (a) DEFERRABLE INITIALLY IMMEDIATE)`);

          const snapshot = await snapshotOf(connection);

          expect(tableNamed(snapshot, 't').constraints).toEqual([
            constraint('d1', 'unique', 'UNIQUE (a) DEFERRABLE INITIALLY DEFERRED', [1], ['a'], {
              deferrable: true,
              deferred: true
            }),
            constraint('d2', 'unique', 'UNIQUE (a) DEFERRABLE', [1], ['a'], { deferrable: true })
          ]);
        });

        test('reads a check with its stored form, without its locations', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (z int, a int, CONSTRAINT ck CHECK (a > 0))');

          const snapshot = await snapshotOf(connection);

          expect<unknown>(tableNamed(snapshot, 't').constraints).toEqual(
            onServer(connection, [
              constraint('ck', 'check', 'CHECK ((a > 0))', [2], ['a'], {
                checkStored: aGreaterThan0(2)
              })
            ])
          );
        });

        test('reads a check added NOT VALID as not validated', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int);
          ALTER TABLE t ADD CONSTRAINT nv CHECK (a > 0) NOT VALID`);

          const snapshot = await snapshotOf(connection);

          expect<unknown>(tableNamed(snapshot, 't').constraints).toEqual(
            onServer(connection, [
              constraint('nv', 'check', 'CHECK ((a > 0)) NOT VALID', [1], ['a'], {
                validated: false,
                checkStored: aGreaterThan0(1)
              })
            ])
          );
        });

        // A range type's gist operator class is built in, so no extension is needed
        test('reads an exclusion constraint over a range', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (id int, r int4range,
          CONSTRAINT ex EXCLUDE USING gist (r WITH &&))`);

          const snapshot = await snapshotOf(connection);

          expect(tableNamed(snapshot, 't').constraints).toEqual([
            constraint('ex', 'exclusion', 'EXCLUDE USING gist (r WITH &&)', [2], ['r'])
          ]);
        });

        test('reads an exclusion over an expression with column 0', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, b int,
          CONSTRAINT ex EXCLUDE USING gist ((int4range(a, b)) WITH &&))`);

          const snapshot = await snapshotOf(connection);

          expect(tableNamed(snapshot, 't').constraints).toEqual([
            constraint(
              'ex',
              'exclusion',
              'EXCLUDE USING gist (int4range(a, b) WITH &&)',
              [0],
              ['int4range(a, b)'],
              {
                backingStored: {
                  includes: [],
                  expressions: expect.stringContaining('"varattno":1'),
                  predicate: null
                }
              }
            )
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
        test('asks only for the constraints of the tables of the schemas given', async () => {
          const { sql } = await freshDatabase();
          // A table in the schema asked for, and one in another, and PostgreSQL's own catalogs
          await sql.query(`CREATE TABLE t (a int PRIMARY KEY);
            CREATE SCHEMA other; CREATE TABLE other.u (a int PRIMARY KEY)`);

          const asked = await sql.query(CONSTRAINTS, [['public']]);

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

          expect(after.map((c) => [c.oid, c.name, c.definition, c.columns, c.checkStored])).toEqual(
            [
              [before[0]?.oid, 'ck', 'CHECK ((aa > 0))', [1], before[0]?.checkStored],
              [before[1]?.oid, 'u2', 'UNIQUE (aa, b)', [1, 2], null]
            ]
          );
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

        test('leaves out NOT NULL, whichever way the server keeps it', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int NOT NULL)');

          const snapshot = await snapshotOf(connection);

          expect(tableNamed(snapshot, 't').constraints).toEqual([]);
        });
      });

      describe('indexes', () => {
        test('reads a btree index over one column, with its printed definition', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int); CREATE INDEX t_b ON t (b)');

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't')).toEqual([
            index('t_b', 'CREATE INDEX t_b ON public.t USING btree (b)', [2], ['b'])
          ]);
        });

        test('reads a unique index over two columns in key order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int); CREATE UNIQUE INDEX t_ba ON t (b, a)');

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't')).toEqual([
            index(
              't_ba',
              'CREATE UNIQUE INDEX t_ba ON public.t USING btree (b, a)',
              [2, 1],
              ['b', 'a'],
              {
                unique: true
              }
            )
          ]);
        });

        test('reads an expression as 0 in the key, with its stored form and no location', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, c text);
          CREATE INDEX t_e ON t (a, lower(c), (a + 1))`);

          const [found] = indexesOf(await snapshotOf(connection), 't');

          expect({
            columns: found?.columns,
            expressions: found?.expressionsStored,
            predicate: found?.predicateStored
          }).toEqual({
            columns: [1, 0, 0],
            expressions: expect.stringMatching(/^\[\{"tag":"FUNCEXPR".*\{"tag":"OPEXPR".*\}\]$/),
            predicate: null
          });
          expect(found?.expressionsStored).not.toContain('location');
        });

        test('reads the stored form of a WHERE condition, without its location', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, b int);
          CREATE INDEX t_p ON t (a) WHERE b > 3`);

          const [found] = indexesOf(await snapshotOf(connection), 't');

          expect(found).toEqual(
            index('t_p', 'CREATE INDEX t_p ON public.t USING btree (a) WHERE (b > 3)', [1], ['a'], {
              predicateStored: expect.stringMatching(/^\{"tag":"OPEXPR".*"varattno":2,.*\}$/)
            })
          );
          expect(found?.predicateStored).not.toContain('location');
        });

        test('reads the INCLUDE columns apart from the key', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, b int, c int);
          CREATE INDEX t_i ON t (a) INCLUDE (c, b)`);

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't')).toEqual([
            index(
              't_i',
              'CREATE INDEX t_i ON public.t USING btree (a) INCLUDE (c, b)',
              [1],
              ['a'],
              {
                includes: [3, 2],
                includeNames: ['c', 'b']
              }
            )
          ]);
        });

        test('reads the access method of an index of each kind', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, j jsonb, tags text[], p point, s text);
          CREATE INDEX i_brin ON t USING brin (a);
          CREATE INDEX i_btree ON t (a);
          CREATE INDEX i_gin_jsonb ON t USING gin (j);
          CREATE INDEX i_gin_tags ON t USING gin (tags);
          CREATE INDEX i_gist ON t USING gist (p);
          CREATE INDEX i_hash ON t USING hash (a);
          CREATE INDEX i_spgist ON t USING spgist (s)`);

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't').map((found) => [found.name, found.method])).toEqual([
            ['i_brin', 'brin'],
            ['i_btree', 'btree'],
            ['i_gin_jsonb', 'gin'],
            ['i_gin_tags', 'gin'],
            ['i_gist', 'gist'],
            ['i_hash', 'hash'],
            ['i_spgist', 'spgist']
          ]);
        });

        test('reads NULLS NOT DISTINCT', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int);
          CREATE UNIQUE INDEX t_n ON t (a) NULLS NOT DISTINCT;
          CREATE UNIQUE INDEX t_d ON t (a)`);

          const snapshot = await snapshotOf(connection);

          expect(
            indexesOf(snapshot, 't').map((found) => [found.name, found.nullsNotDistinct])
          ).toEqual([
            ['t_d', false],
            ['t_n', true]
          ]);
        });

        test('reads the storage options of an index sorted, and null for none', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int);
          CREATE INDEX t_o ON t (a) WITH (fillfactor = 50, deduplicate_items = off);
          CREATE INDEX t_p ON t (a)`);

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't').map((found) => [found.name, found.options])).toEqual([
            ['t_o', ['deduplicate_items=off', 'fillfactor=50']],
            ['t_p', null]
          ]);
        });

        test('keeps the oid of an index whose storage options are changed, and reads the new ones', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int); CREATE INDEX t_a ON t (a)');
          const [before] = indexesOf(await snapshotOf(connection), 't');

          await sql.query('ALTER INDEX t_a SET (fillfactor = 50)');
          const [after] = indexesOf(await snapshotOf(connection), 't');

          expect([after?.oid, after?.options]).toEqual([before?.oid, ['fillfactor=50']]);
        });

        // A concurrent build that fails on a duplicate leaves its index behind, marked invalid
        test('reads an index a failed concurrent build left invalid', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int); INSERT INTO t VALUES (1), (1)`);
          await sql.query('CREATE INDEX t_ok ON t (a)');

          await expect(sql.query('CREATE UNIQUE INDEX CONCURRENTLY t_u ON t (a)')).rejects.toThrow(
            'could not create unique index'
          );

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't').map((found) => [found.name, found.valid])).toEqual([
            ['t_ok', true],
            ['t_u', false]
          ]);
        });

        // On a partitioned table that has a partition, CREATE INDEX ... ON ONLY leaves the index
        // invalid until the partitions' indexes are attached to it
        test('reads a partitioned table’s index made with ONLY as invalid', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE pt (id int) PARTITION BY RANGE (id);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          CREATE INDEX pt_id ON ONLY pt (id)`);

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 'pt').map((found) => [found.name, found.valid])).toEqual([
            ['pt_id', false]
          ]);
        });

        test('leaves out the index of a primary key, a unique and an exclusion constraint', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int PRIMARY KEY, b int UNIQUE, c int,
          CONSTRAINT t_x EXCLUDE USING btree (c WITH =));
          CREATE INDEX t_plain ON t (c)`);

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't').map((found) => found.name)).toEqual(['t_plain']);
        });

        test('reads the oid of the index that backs a primary key, a unique and an exclusion constraint', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (a int PRIMARY KEY, b int UNIQUE, c int, d int REFERENCES parent (id),
            CONSTRAINT t_x EXCLUDE USING btree (c WITH =), CONSTRAINT t_ck CHECK (a > 0))`);
          const asked = await sql.query(
            `SELECT c.relname AS name, c.oid FROM pg_class c WHERE c.relname IN ('t_pkey', 't_b_key', 't_x')`
          );
          const oids = new Map(asked.rows.map((row) => [row.name, Number(row.oid)]));
          // -1 for an index the query did not find, which no constraint can have
          const oidOf = { get: (name: string) => oids.get(name) ?? -1 };

          const snapshot = await snapshotOf(connection);

          expect(
            tableNamed(snapshot, 't').constraints.map((c) => [c.name, c.backingIndexOid])
          ).toEqual([
            ['t_b_key', oidOf.get('t_b_key')],
            ['t_ck', null],
            ['t_d_fkey', null],
            ['t_pkey', oidOf.get('t_pkey')],
            ['t_x', oidOf.get('t_x')]
          ]);
        });

        // A foreign key's conindid is the referenced table's index: it backs no constraint of the
        // table that has it, so a unique index made by hand stays
        test('keeps a unique index a foreign key points at, when no constraint made it', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE parent (id int); CREATE UNIQUE INDEX parent_id ON parent (id);
          CREATE TABLE child (p int REFERENCES parent (id))`);

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 'parent').map((found) => found.name)).toEqual(['parent_id']);
        });

        test('orders a table’s indexes by name in byte order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int);
          CREATE INDEX b ON t (a); CREATE INDEX "B" ON t (a); CREATE INDEX a ON t (a)`);

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't').map((found) => found.name)).toEqual(['B', 'a', 'b']);
        });

        test('puts each index with its own table, and none with a table that has none', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE a (x int); CREATE INDEX a_x ON a (x);
          CREATE TABLE b (y int); CREATE INDEX b_y ON b (y);
          CREATE TABLE empty (z int)`);

          const snapshot = await snapshotOf(connection);

          expect(
            ['a', 'b', 'empty'].map((n) => indexesOf(snapshot, n).map((found) => found.name))
          ).toEqual([['a_x'], ['b_y'], []]);
        });

        test('reads an index in a schema other than public with the table’s schema in its definition', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE SCHEMA other;
          CREATE TABLE other.t (a int); CREATE INDEX t_a ON other.t (a)`);

          const snapshot = await snapshotOf(connection);

          expect(indexesOf(snapshot, 't').map((found) => found.definition)).toEqual([
            'CREATE INDEX t_a ON other.t USING btree (a)'
          ]);
        });

        test('gives the oids and the attnums as numbers', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int, b int); CREATE INDEX t_i ON t (a) INCLUDE (b)');

          const [found] = indexesOf(await snapshotOf(connection), 't');

          expect([typeof found?.oid, typeof found?.columns[0], typeof found?.includes[0]]).toEqual([
            'number',
            'number',
            'number'
          ]);
        });

        test('keeps the oid, the columns and the stored forms when columns, the table and the index are renamed', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, b int);
          CREATE INDEX t_e ON t ((a + b)) WHERE a > 0`);
          const [before] = indexesOf(await snapshotOf(connection), 't');

          await sql.query(`ALTER TABLE t RENAME COLUMN a TO aa;
          ALTER TABLE t RENAME TO u;
          ALTER INDEX t_e RENAME TO u_e`);
          const [after] = indexesOf(await snapshotOf(connection), 'u');

          expect([after?.oid, after?.name, after?.columns, after?.expressionsStored]).toEqual([
            before?.oid,
            'u_e',
            [0],
            before?.expressionsStored
          ]);
          expect(after?.definition).toBe(
            'CREATE INDEX u_e ON public.u USING btree (((aa + b))) WHERE (aa > 0)'
          );
        });

        test('gives a new oid to an index dropped and created again under its name', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int); CREATE INDEX t_a ON t (a)');
          const before = indexOids(await snapshotOf(connection), 't');

          await sql.query('DROP INDEX t_a; CREATE INDEX t_a ON t (a)');
          const after = indexOids(await snapshotOf(connection), 't');

          expect(after[0]?.[1]).not.toBe(before[0]?.[1]);
        });

        // ALTER COLUMN ... TYPE rebuilds the indexes on the column, and only those (PostgreSQL 16)
        test('gives a new oid to the indexes on a column whose type is changed, and keeps the others', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, b int);
          CREATE INDEX t_a ON t (a); CREATE INDEX t_ab ON t (b, a); CREATE INDEX t_b ON t (b)`);
          const before = indexOids(await snapshotOf(connection), 't');

          await sql.query('ALTER TABLE t ALTER COLUMN a TYPE bigint');
          const after = indexOids(await snapshotOf(connection), 't');

          expect(after.map(([name, oid], i) => [name, oid === before[i]?.[1]])).toEqual([
            ['t_a', false],
            ['t_ab', false],
            ['t_b', true]
          ]);
        });

        // The attached copies of a partitioned table's index (relispartition) are the table's index,
        // not the partitions': one is read, on the table that declares it
        test('reads a partitioned table’s index once, and none of its partitions’ copies', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE pt (id int, k int) PARTITION BY RANGE (id);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          CREATE TABLE pt2 PARTITION OF pt FOR VALUES FROM (10) TO (20);
          CREATE INDEX pt_k ON pt (k)`);

          const snapshot = await snapshotOf(connection);

          expect(
            ['pt', 'pt1', 'pt2'].map((n) => indexesOf(snapshot, n).map((found) => found.name))
          ).toEqual([['pt_k'], [], []]);
        });

        test('reads the index a partition declares for itself, and adds none for a new partition', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE pt (id int, k int) PARTITION BY RANGE (id);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          CREATE INDEX pt1_own ON pt1 (id);
          CREATE INDEX pt_k ON pt (k);
          CREATE TABLE pt2 PARTITION OF pt FOR VALUES FROM (10) TO (20)`);

          const snapshot = await snapshotOf(connection);

          expect(
            ['pt', 'pt1', 'pt2'].map((n) => indexesOf(snapshot, n).map((found) => found.name))
          ).toEqual([['pt_k'], ['pt1_own'], []]);
        });
      });

      describe('partitions and the clones PostgreSQL keeps', () => {
        // The names of a table's clones in a snapshot: its cloned constraints, then its cloned
        // indexes, each in the snapshot's order
        function clonesOf(snapshot: Snapshot, name: string): [string[], string[]] {
          const found = tableNamed(snapshot, name);
          return [
            found.clonedConstraints.map((clone) => clone.name),
            found.clonedIndexes.map((clone) => clone.name)
          ];
        }

        test('reads the parent of a partition, and none for a plain table or a root', async () => {
          const { connection, sql } = await freshDatabase();
          // A plain table, a partitioned root, a partition of it that is itself partitioned, and
          // that one's partition
          await sql.query(`CREATE TABLE plain (id int);
          CREATE TABLE root (id int) PARTITION BY RANGE (id);
          CREATE TABLE mid PARTITION OF root FOR VALUES FROM (0) TO (100) PARTITION BY RANGE (id);
          CREATE TABLE leaf PARTITION OF mid FOR VALUES FROM (0) TO (10)`);

          const snapshot = await snapshotOf(connection);
          const oidOf = (name: string) => tableNamed(snapshot, name).oid;

          expect(
            ['plain', 'root', 'mid', 'leaf'].map((name) => tableNamed(snapshot, name).partitionOf)
          ).toEqual([
            null,
            null,
            {
              oid: oidOf('root'),
              namespace: 'public',
              name: 'root',
              bound: 'FOR VALUES FROM (0) TO (100)'
            },
            {
              oid: oidOf('mid'),
              namespace: 'public',
              name: 'mid',
              bound: 'FOR VALUES FROM (0) TO (10)'
            }
          ]);
        });

        test('reads the bounds of a range, a list, a hash and a default partition as PostgreSQL prints them', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE by_range (id int) PARTITION BY RANGE (id);
          CREATE TABLE by_range_1 PARTITION OF by_range FOR VALUES FROM (1) TO (10);
          CREATE TABLE by_list (k text) PARTITION BY LIST (k);
          CREATE TABLE by_list_1 PARTITION OF by_list FOR VALUES IN ('a', 'b');
          CREATE TABLE by_hash (id int) PARTITION BY HASH (id);
          CREATE TABLE by_hash_1 PARTITION OF by_hash FOR VALUES WITH (MODULUS 4, REMAINDER 0);
          CREATE TABLE by_default (id int) PARTITION BY RANGE (id);
          CREATE TABLE by_default_1 PARTITION OF by_default DEFAULT`);

          const snapshot = await snapshotOf(connection);

          expect(
            ['by_range_1', 'by_list_1', 'by_hash_1', 'by_default_1'].map(
              (name) => tableNamed(snapshot, name).partitionOf?.bound
            )
          ).toEqual([
            'FOR VALUES FROM (1) TO (10)',
            "FOR VALUES IN ('a', 'b')",
            'FOR VALUES WITH (modulus 4, remainder 0)',
            'DEFAULT'
          ]);
        });

        test('reads how a partitioned table is split as PostgreSQL prints it, and none for any other', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE by_range (id int, at date) PARTITION BY RANGE (id, at);
          CREATE TABLE by_list (k text) PARTITION BY LIST (lower(k));
          CREATE TABLE by_hash (id int) PARTITION BY HASH (id);
          CREATE TABLE by_hash_1 PARTITION OF by_hash FOR VALUES WITH (MODULUS 4, REMAINDER 0)
            PARTITION BY LIST (id);
          CREATE TABLE plain (id int)`);

          const snapshot = await snapshotOf(connection);

          expect(
            ['by_range', 'by_list', 'by_hash', 'by_hash_1', 'plain'].map(
              (name) => tableNamed(snapshot, name).partitionKey
            )
          ).toEqual(['RANGE (id, at)', 'LIST (lower(k))', 'HASH (id)', 'LIST (id)', null]);
        });

        test('prints the bounds of a range of dates as under the defaults, whatever the database’s DateStyle', async () => {
          // The same partition in a database of the defaults and in one that sets DateStyle
          const bounded = `CREATE TABLE d (day date) PARTITION BY RANGE (day);
          CREATE TABLE d1 PARTITION OF d FOR VALUES FROM ('2026-03-04') TO ('2026-04-01')`;
          const byDefault = await freshDatabase();
          await byDefault.sql.query(bounded);
          const set = await freshDatabase();
          await set.sql.query(bounded);
          await set.sql.query(
            `ALTER DATABASE "${set.connection.database}" SET datestyle = 'SQL, DMY'`
          );

          const [plainBound, setBound] = [
            tableNamed(await snapshotOf(byDefault.connection), 'd1').partitionOf?.bound,
            tableNamed(await snapshotOf(set.connection), 'd1').partitionOf?.bound
          ];

          expect([plainBound, setBound]).toEqual([
            "FOR VALUES FROM ('2026-03-04') TO ('2026-04-01')",
            "FOR VALUES FROM ('2026-03-04') TO ('2026-04-01')"
          ]);
        });

        // Reads while `ALTER TABLE p DETACH PARTITION p1 CONCURRENTLY` is half done, then lets it
        // finish. That statement commits its first transaction, which marks the partition's
        // `pg_inherits` row `inhdetachpending`, and then waits for every transaction that holds a
        // lock on the parent: a second connection holds one, a third runs the detach. Gives what
        // `read` gave; fails if the detach is not pending within the wait (10 seconds). A failure
        // leaves no transaction open and no detach waiting.
        async function whileDetachPending<Result>(
          connection: DatabaseConnection,
          sql: Client,
          read: () => Promise<Result>
        ): Promise<Result> {
          // The two extra connections
          const holder = new Client({ ...connection });
          const detacher = new Client({ ...connection });
          holder.on('error', () => {});
          detacher.on('error', () => {});
          let detach: Promise<unknown> = Promise.resolve();
          try {
            // 1. The lock held in an open transaction
            await holder.connect();
            await detacher.connect();
            await holder.query('BEGIN');
            await holder.query('SELECT count(*) FROM p');

            // 2. The detach started and not awaited, then waited for until its first transaction
            // has committed
            detach = detacher.query('ALTER TABLE p DETACH PARTITION p1 CONCURRENTLY');
            detach.catch(() => {});
            await eventually(
              async () => {
                const found = await sql.query<{ pending: boolean }>(
                  `SELECT inhdetachpending AS pending FROM pg_inherits WHERE inhrelid = 'p1'::regclass`
                );
                if (found.rows[0]?.pending !== true) {
                  throw new Error(
                    'the detach of p1 is not pending: the first transaction is not done'
                  );
                }
              },
              { timeout: 10_000 }
            );

            // 3. The read while it waits, then the lock let go so the detach finishes
            const result = await read();
            await holder.query('COMMIT');
            await detach;
            return result;
          } finally {
            await holder.query('ROLLBACK').catch(() => {});
            await detach.catch(() => {});
            await holder.end();
            await detacher.end();
          }
        }

        test('reads a partition whose detach is pending as detached, its copies not yet its own', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE p (id int PRIMARY KEY) PARTITION BY RANGE (id);
          CREATE TABLE p1 PARTITION OF p FOR VALUES FROM (1) TO (10)`);

          // Read while the detach waits: detached, and the key's copy still a clone, not yet one of
          // the table's constraints (PostgreSQL adds a check of its own meanwhile)
          const during = tableNamed(
            await whileDetachPending(connection, sql, () => snapshotOf(connection)),
            'p1'
          );

          expect({
            partitionOf: during.partitionOf,
            owns: during.constraints.map((found) => found.name).includes('p1_pkey'),
            cloned: during.clonedConstraints.map((found) => found.name)
          }).toEqual({ partitionOf: null, owns: false, cloned: ['p1_pkey'] });

          // Read after it finished: the copy is the table's own
          const after = tableNamed(await snapshotOf(connection), 'p1');

          expect({
            partitionOf: after.partitionOf,
            owns: after.constraints.map((found) => found.name).includes('p1_pkey'),
            cloned: [after.clonedConstraints, after.clonedIndexes]
          }).toEqual({ partitionOf: null, owns: true, cloned: [[], []] });
        });

        test('reads the clones of a partition apart from its constraints and indexes', async () => {
          const { connection, sql } = await freshDatabase();
          // A parent with a primary key, a unique key, a foreign key and a plain index, a partition
          // of it, and the partition's own index
          await sql.query(`CREATE TABLE ref (id int PRIMARY KEY);
          CREATE TABLE pt (id int, k int, r int REFERENCES ref (id), x int,
            PRIMARY KEY (id), UNIQUE (id, k)) PARTITION BY RANGE (id);
          CREATE INDEX pt_x ON pt (x);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          CREATE INDEX pt1_own ON pt1 (k)`);

          const snapshot = await snapshotOf(connection);

          // The copies are in the clone lists, in byte order, and the backing indexes of the
          // primary and the unique key in neither list of indexes
          expect(clonesOf(snapshot, 'pt1')).toEqual([
            ['pt1_id_k_key', 'pt1_pkey', 'pt_r_fkey'],
            ['pt1_x_idx']
          ]);
          expect(tableNamed(snapshot, 'pt1').constraints).toEqual([]);
          expect(indexesOf(snapshot, 'pt1').map((found) => found.name)).toEqual(['pt1_own']);
          // The parent has none, and keeps what a person wrote
          expect(clonesOf(snapshot, 'pt')).toEqual([[], []]);
          expect(tableNamed(snapshot, 'pt').constraints.map((found) => found.name)).toEqual([
            'pt_id_k_key',
            'pt_pkey',
            'pt_r_fkey'
          ]);
          expect(indexesOf(snapshot, 'pt').map((found) => found.name)).toEqual(['pt_x']);
        });

        test('reads the foreign keys per partition of the table a foreign key points at', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE tgt (id int PRIMARY KEY) PARTITION BY RANGE (id);
          CREATE TABLE tgt1 PARTITION OF tgt FOR VALUES FROM (0) TO (10);
          CREATE TABLE tgt2 PARTITION OF tgt FOR VALUES FROM (10) TO (20);
          CREATE TABLE src (id int, t int, CONSTRAINT src_t_fkey FOREIGN KEY (t) REFERENCES tgt (id))`);

          const snapshot = await snapshotOf(connection);

          // The one a person wrote stays a constraint; the per-partition copies are clones, which
          // PostgreSQL 18 names with an underscore before the number (measured 2026-11-25)
          expect(tableNamed(snapshot, 'src').constraints.map((found) => found.name)).toEqual([
            'src_t_fkey'
          ]);
          expect(clonesOf(snapshot, 'src')).toEqual([
            forMajor(connection, {
              15: ['src_t_fkey1', 'src_t_fkey2'],
              16: ['src_t_fkey1', 'src_t_fkey2'],
              17: ['src_t_fkey1', 'src_t_fkey2'],
              18: ['src_t_fkey_1', 'src_t_fkey_2']
            }),
            []
          ]);
        });

        test('reads an INHERITS child with no parent and no clones, its inherited check its own', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE base (id int, CONSTRAINT base_id CHECK (id > 0));
          CREATE INDEX base_id_idx ON base (id);
          CREATE TABLE child () INHERITS (base)`);

          const snapshot = await snapshotOf(connection);

          expect(tableNamed(snapshot, 'child').partitionOf).toBeNull();
          expect(clonesOf(snapshot, 'child')).toEqual([[], []]);
          expect(tableNamed(snapshot, 'child').constraints.map((found) => found.name)).toEqual([
            'base_id'
          ]);
        });
      });

      describe('enum types', () => {
        test('gives no enum type for a database that has none', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query('CREATE TABLE t (a int)');

          const snapshot = await snapshotOf(connection);

          expect(snapshot.enums).toEqual([]);
        });

        test('reads an enum type with its labels in their order, each with an oid', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy')`);

          const snapshot = await snapshotOf(connection);

          expect(snapshot.enums).toEqual([enumType('mood', ['sad', 'ok', 'happy'])]);
        });

        test('reads the place of a label added BEFORE or AFTER another', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad', 'happy');
          ALTER TYPE mood ADD VALUE 'ok' AFTER 'sad';
          ALTER TYPE mood ADD VALUE 'down' BEFORE 'sad';
          ALTER TYPE mood ADD VALUE 'ecstatic'`);

          const snapshot = await snapshotOf(connection);

          expect(snapshot.enums).toEqual([
            enumType('mood', ['down', 'sad', 'ok', 'happy', 'ecstatic'])
          ]);
        });

        test('keeps the oid of a label renamed, and gives a label added one of its own', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad', 'ok')`);
          const before = (await snapshotOf(connection)).enums[0]?.labels ?? [];

          await sql.query(`ALTER TYPE mood RENAME VALUE 'ok' TO 'fine';
          ALTER TYPE mood ADD VALUE 'happy'`);
          const after = (await snapshotOf(connection)).enums[0]?.labels ?? [];

          expect(after).toEqual([
            before[0],
            { oid: before[1]?.oid, label: 'fine' },
            { oid: expect.any(Number), label: 'happy' }
          ]);
          expect(new Set(after.map((found) => found.oid)).size).toBe(3);
        });

        test('keeps the oid of a type renamed or moved to another schema', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('sad'); CREATE SCHEMA other`);
          const before = (await snapshotOf(connection)).enums[0]?.oid;

          await sql.query('ALTER TYPE mood RENAME TO feeling; ALTER TYPE feeling SET SCHEMA other');
          const [after] = (await snapshotOf(connection)).enums;

          expect([after?.oid, after?.namespace, after?.name]).toEqual([before, 'other', 'feeling']);
        });

        test('orders types by schema and then name in byte order', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE SCHEMA other;
          CREATE TYPE public.b AS ENUM ('x'); CREATE TYPE public."B" AS ENUM ('x');
          CREATE TYPE other.z AS ENUM ('x'); CREATE TYPE public.a AS ENUM ('x')`);

          const snapshot = await snapshotOf(connection);

          expect(snapshot.enums.map((found) => [found.namespace, found.name])).toEqual([
            ['other', 'z'],
            ['public', 'B'],
            ['public', 'a'],
            ['public', 'b']
          ]);
        });

        test('reads a type with no label', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query("CREATE TYPE nothing AS ENUM (); CREATE TYPE mood AS ENUM ('a')");

          const snapshot = await snapshotOf(connection);

          expect(snapshot.enums).toEqual([enumType('mood', ['a']), enumType('nothing', [])]);
        });

        test('leaves out the other types: arrays, composites, ranges and domains', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE pair AS (a int, b int);
          CREATE TYPE span AS RANGE (subtype = int);
          CREATE DOMAIN positive AS int CHECK (VALUE > 0);
          CREATE TYPE mood AS ENUM ('a')`);

          const snapshot = await snapshotOf(connection);

          expect(snapshot.enums.map((found) => found.name)).toEqual(['mood']);
        });

        test('leaves out the enum types of bfloo’s namespace, and says nothing of them', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE SCHEMA bfloo;
          CREATE TYPE bfloo.state AS ENUM ('a'); CREATE TYPE mood AS ENUM ('a')`);

          const snapshot = await snapshotOf(connection);

          expect({
            enums: snapshot.enums.map((found) => found.name),
            leftOut: snapshot.leftOut
          }).toEqual({
            enums: ['mood'],
            leftOut: []
          });
        });

        // No contrib extension of the image creates an enum type, so one is made to own a type with
        // ALTER EXTENSION ... ADD TYPE, which records the same dependency (`deptype` `e`)
        test('leaves out an enum type an extension owns', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE EXTENSION pg_trgm;
          CREATE TYPE owned AS ENUM ('a'); CREATE TYPE mood AS ENUM ('a');
          ALTER EXTENSION pg_trgm ADD TYPE owned`);

          const snapshot = await snapshotOf(connection);

          expect(snapshot.enums.map((found) => found.name)).toEqual(['mood']);
        });

        test('reads the oid of the type’s array type, which a column of that array has', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('a'); CREATE TABLE t (m mood[])`);
          const catalog = await sql.query(`SELECT typarray::int AS array_oid FROM pg_type
          WHERE oid = 'mood'::regtype`);

          const snapshot = await snapshotOf(connection);

          expect({
            arrayOid: snapshot.enums[0]?.arrayOid,
            columnTypeOid: tableNamed(snapshot, 't').columns[0]?.typeOid
          }).toEqual({
            arrayOid: catalog.rows[0].array_oid,
            columnTypeOid: catalog.rows[0].array_oid
          });
        });

        test('gives the oids as numbers', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TYPE mood AS ENUM ('a')`);

          const [found] = (await snapshotOf(connection)).enums;

          expect([typeof found?.oid, typeof found?.labels[0]?.oid]).toEqual(['number', 'number']);
        });
      });

      // What a constraint and an index hold for a comparison across two databases beside their
      // printed forms (as of 2026-12-10): the names of a foreign key's referenced columns, whether
      // a constraint is over a period, the index behind a key or an exclusion with its storage
      // options, and the options of each key column's operator class
      describe('what a constraint and an index hold for a comparison across two databases', () => {
        // The trees of the constraint named so in the table named so, or the test fails
        async function constraintTreesOf(
          connection: DatabaseConnection,
          table: string,
          name: string
        ) {
          const found = treesByName(await readTable(connection, table)).constraints.get(name);
          if (found === undefined) throw new Error(`no constraint '${name}' in '${table}'`);
          return found;
        }

        // The trees of the index named so in the table named so, or the test fails
        async function indexTreesOf(connection: DatabaseConnection, table: string, name: string) {
          const found = treesByName(await readTable(connection, table)).indexes.get(name);
          if (found === undefined) throw new Error(`no index '${name}' in '${table}'`);
          return found;
        }

        test('names the columns a foreign key points at, in the key’s order, and none for another constraint', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE owners (a integer, b text, c integer, UNIQUE (c, a));
          CREATE TABLE items (x integer, y integer, CONSTRAINT ck CHECK (x > 0),
            CONSTRAINT fk FOREIGN KEY (y, x) REFERENCES owners (c, a))`);

          expect(
            [
              await constraintTreesOf(connection, 'items', 'fk'),
              await constraintTreesOf(connection, 'items', 'ck')
            ].map((trees) => trees.referencedColumns)
          ).toEqual([['c', 'a'], []]);
        });

        test('names the columns of a foreign key to a table of another schema, which the snapshot does not hold', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE SCHEMA other;
          CREATE TABLE other.owners (id integer PRIMARY KEY);
          CREATE TABLE items (x integer REFERENCES other.owners (id))`);

          expect(
            (await constraintTreesOf(connection, 'items', 'items_x_fkey')).referencedColumns
          ).toEqual(['id']);
        });

        test('holds the index behind a primary key, a unique and an exclusion constraint, and none behind a check or a foreign key', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE EXTENSION btree_gist;
          CREATE TABLE owners (id integer PRIMARY KEY);
          CREATE TABLE items (
            id integer, name text, tag text, ref integer, span int4range,
            CONSTRAINT pk PRIMARY KEY (id) INCLUDE (name),
            CONSTRAINT uq UNIQUE (name, tag),
            CONSTRAINT ex EXCLUDE USING gist (tag WITH =, span WITH &&),
            CONSTRAINT ck CHECK (id > 0),
            CONSTRAINT fk FOREIGN KEY (ref) REFERENCES owners (id)
          )`);

          const found = Object.fromEntries(
            await Promise.all(
              ['pk', 'uq', 'ex', 'ck', 'fk'].map(
                async (name) =>
                  [name, (await constraintTreesOf(connection, 'items', name)).backing] as const
              )
            )
          );

          expect({
            pk: [found.pk?.method, found.pk?.includes, found.pk?.nullsNotDistinct],
            uq: [found.uq?.method, found.uq?.includes, found.uq?.operatorClasses.length],
            ex: [found.ex?.method, found.ex?.operatorClasses.length],
            ck: found.ck,
            fk: found.fk
          }).toEqual({
            pk: ['btree', [2], false],
            uq: ['btree', [], 2],
            ex: ['gist', 2],
            ck: null,
            fk: null
          });
        });

        // `NULLS NOT DISTINCT` is PostgreSQL 15's, so the spec runs on the majors that have it
        test('holds whether a unique constraint counts nulls as equal', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(
            'CREATE TABLE items (a integer, CONSTRAINT uq UNIQUE NULLS NOT DISTINCT (a))'
          );

          expect(
            (await constraintTreesOf(connection, 'items', 'uq')).backing?.nullsNotDistinct
          ).toBe(true);
        });

        test('holds the options of each key column’s operator class, and none where it has none', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE EXTENSION pg_trgm;
          CREATE TABLE items (id integer, name text, tag text,
            CONSTRAINT x_trgm EXCLUDE USING gist (name gist_trgm_ops (siglen = 32) WITH =));
          CREATE INDEX i_gist ON items USING gist (name gist_trgm_ops (siglen = 64), tag gist_trgm_ops);
          CREATE INDEX i_plain ON items (id, name)`);

          expect({
            index: (await indexTreesOf(connection, 'items', 'i_gist')).classOptions,
            plain: (await indexTreesOf(connection, 'items', 'i_plain')).classOptions,
            backing: (await constraintTreesOf(connection, 'items', 'x_trgm')).backing?.classOptions
          }).toEqual({
            index: [['siglen=64'], []],
            plain: [[], []],
            backing: [['siglen=32']]
          });
        });

        test('holds the storage options of the index behind a key, sorted, and none where it has none', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE items (id integer, a integer, b integer, ck integer,
            CONSTRAINT pk PRIMARY KEY (id) WITH (fillfactor = 70, deduplicate_items = off),
            CONSTRAINT uq UNIQUE (a),
            CONSTRAINT ck CHECK (ck > 0))`);

          const options = async (name: string) =>
            (await constraintTreesOf(connection, 'items', name)).backing?.options;

          expect([await options('pk'), await options('uq'), await options('ck')]).toEqual([
            ['deduplicate_items=off', 'fillfactor=70'],
            null,
            undefined
          ]);
        });

        // `conperiod` exists from PostgreSQL 18, so the snapshot holds false before it
        test('holds that no key of a plain constraint is over a period, on every major', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE TABLE owners (id integer PRIMARY KEY);
          CREATE TABLE items (id integer CONSTRAINT fk REFERENCES owners (id),
            CONSTRAINT uq UNIQUE (id), CONSTRAINT ck CHECK (id > 0))`);

          expect(
            await Promise.all(
              ['fk', 'uq', 'ck'].map(
                async (name) => (await constraintTreesOf(connection, 'items', name)).period
              )
            )
          ).toEqual([false, false, false]);
        });

        test('names an operator class that sits in the schema of an extension as the extension’s', async () => {
          const { connection, sql } = await freshDatabase();
          await sql.query(`CREATE SCHEMA extensions;
          CREATE EXTENSION pg_trgm SCHEMA extensions;
          CREATE TABLE items (name text);
          CREATE INDEX i_gin ON items USING gin (name extensions.gin_trgm_ops)`);
          const snapshot = await readPublic(connection);
          const { operatorClasses } = await indexTreesOf(connection, 'items', 'i_gin');

          // The id the index holds for its one key column is named by the extension's access
          // method and its own name, whatever schema the extension sits in
          expect(
            operatorClasses.map((id) => snapshot.identities.names['operator-class'].get(id))
          ).toEqual([
            {
              identity: expect.objectContaining({
                kind: 'operator-class',
                name: 'gin_trgm_ops',
                accessMethod: 'gin'
              })
            }
          ]);
        });
      });
    });

    describe('readSnapshot, whatever the database or the role sets', () => {
      // What each test reads: one table whose defaults, check and index print differently under the
      // settings below (a date, an interval, a bytea, a backslash, a non-ASCII letter, a float of 17
      // significant digits, a money amount), under names that need quoting
      const PRINTED_SQL = `CREATE TABLE "Mixed Case" (
        at timestamptz DEFAULT '2026-01-01 00:00:00+00',
        gap interval DEFAULT '1 day 2 hours',
        d date DEFAULT '2026-03-04',
        raw bytea DEFAULT '\\xdeadbeef01',
        slash text DEFAULT E'a\\\\b',
        word text DEFAULT 'é',
        f float8 DEFAULT '0.30000000000000004'::float8,
        m money DEFAULT '1234.50',
        CONSTRAINT "Positive" CHECK (at > '2026-01-01 00:00:00+00' AND d > '2026-03-04'
          AND gap > '1 day 2 hours' AND slash <> E'a\\\\b' AND raw <> '\\xdeadbeef01'
          AND word <> 'é' AND f < '0.30000000000000004'::float8 AND m < '5000.00')
      );
      CREATE INDEX "Mixed Idx" ON "Mixed Case" (lower(slash)) WHERE d > '2026-03-04';`;

      // What the table prints under the default settings, as the snapshot holds it
      const PRINTED = {
        columns: [
          ['at', 'timestamp with time zone', "'2026-01-01 00:00:00+00'::timestamp with time zone"],
          ['gap', 'interval', "'1 day 02:00:00'::interval"],
          ['d', 'date', "'2026-03-04'::date"],
          ['raw', 'bytea', "'\\xdeadbeef01'::bytea"],
          ['slash', 'text', "'a\\b'::text"],
          ['word', 'text', "'é'::text"],
          ['f', 'double precision', "'0.30000000000000004'::double precision"],
          ['m', 'money', "'$1,234.50'::money"]
        ],
        constraints: [
          `CHECK (((at > '2026-01-01 00:00:00+00'::timestamp with time zone) AND (d > '2026-03-04'::date) AND (gap > '1 day 02:00:00'::interval) AND (slash <> 'a\\b'::text) AND (raw <> '\\xdeadbeef01'::bytea) AND (word <> 'é'::text) AND (f < '0.30000000000000004'::double precision) AND (m < '$5,000.00'::money)))`
        ],
        indexes: [
          `CREATE INDEX "Mixed Idx" ON public."Mixed Case" USING btree (lower(slash)) WHERE (d > '2026-03-04'::date)`
        ]
      };

      // The table's printed forms in a snapshot
      function printedIn(snapshot: Snapshot) {
        const table = tableNamed(snapshot, 'Mixed Case');
        return {
          columns: table.columns.map((c) => [c.name, c.type, c.default]),
          constraints: table.constraints.map((c) => c.definition),
          indexes: table.indexes.map((i) => i.definition)
        };
      }

      // A database of the test's own holding the table, which a setting is then put on
      async function printedDatabase() {
        const made = await freshDatabase();
        await made.sql.query(PRINTED_SQL);
        return made;
      }

      // One row per setting the read pins, in the order of `PRINT_SETTINGS`: the setting, the value a
      // database or a role gives it that changes the print, as measured on PostgreSQL 16 (as of
      // 2026-11-13). The run's server has no second locale, so the locale setting is given
      // `C`, which prints the same: it holds only that the read works with it set
      const SETTINGS: [string, string][] = [
        ['timezone', "'America/New_York'"],
        ['datestyle', "'SQL, DMY'"],
        ['intervalstyle', "'iso_8601'"],
        ['bytea_output', "'escape'"],
        ['quote_all_identifiers', 'on'],
        ['standard_conforming_strings', 'off'],
        ['extra_float_digits', '0'],
        ['lc_monetary', "'C'"]
      ];

      // A pinned setting without a row here, or a row without a pin, would go untested
      test('has a row for every setting the read pins', () => {
        expect(SETTINGS.map(([name]) => name)).toEqual(
          PRINT_SETTINGS.map((setting) => setting.name.toLowerCase())
        );
      });

      test.each(SETTINGS)(
        'prints the same under a database that sets %s',
        async (setting, value) => {
          const plainDatabase = await printedDatabase();
          const set = await printedDatabase();
          await set.sql.query(
            `ALTER DATABASE "${set.connection.database}" SET ${setting} = ${value}`
          );

          const [byDefault, withSetting] = [
            await snapshotOf(plainDatabase.connection),
            await snapshotOf(set.connection)
          ];

          expect({
            defaults: printedIn(byDefault),
            set: printedIn(withSetting),
            diff: changesAcross(byDefault, withSetting)
          }).toEqual({ defaults: PRINTED, set: PRINTED, diff: [] });
        }
      );

      test('prints the same under a role that sets a time zone and a date style', async () => {
        const plainDatabase = await printedDatabase();
        const { connection, sql } = await printedDatabase();
        const role = await testRole(connection, sql, 'app');
        await sql.query(
          `ALTER ROLE "${role.user}" SET timezone = 'America/New_York'; ALTER ROLE "${role.user}" SET datestyle = 'SQL, DMY'`
        );

        const byDefault = await snapshotOf(plainDatabase.connection);
        const asRole = await snapshotOf(connection, role);

        expect({
          defaults: printedIn(byDefault),
          role: printedIn(asRole),
          diff: changesAcross(byDefault, asRole)
        }).toEqual({ defaults: PRINTED, role: PRINTED, diff: [] });
      });
    });

    describe('the schemas a snapshot is given, and the schemas the database has', () => {
      // The snapshot of a test's database in the schemas given, as the login given when there is
      // one, or the test fails with why not
      async function listedSnapshot(
        connection: DatabaseConnection,
        schemas: string[],
        login: { user?: string; password?: string } = {}
      ): Promise<Snapshot> {
        const read = await readSnapshot(settingsOf(connection, undefined, login), schemas);
        if ('problem' in read) {
          throw new Error(plain(failureSentence(read.problem)));
        }
        return read.snapshot;
      }

      // The schemas a test's database has, as `readSchemasIn` reads them in a read-only session of
      // the login given, which starts with the session's own search_path
      async function schemasOf(
        connection: DatabaseConnection,
        login: { user?: string; password?: string } = {}
      ): Promise<string[]> {
        const opened = await openConnection(settingsOf(connection, undefined, login));
        if ('problem' in opened) {
          throw new Error(plain(failureSentence(opened.problem)));
        }
        try {
          return await readOnly(opened.client, readSchemasIn, LIMIT);
        } finally {
          await opened.client.end();
        }
      }

      // What a snapshot of `app` says of the database `APP_AND_PUBLIC` made, and what the schemas
      // read say, as the login given: the one answer every variant of the search_path must give
      async function answersOf(
        connection: DatabaseConnection,
        login: { user?: string; password?: string } = {}
      ) {
        const snapshot = await listedSnapshot(connection, ['app'], login);
        return {
          tables: namesOf(snapshot),
          columnTypes: tableNamed(snapshot, 'orders').columns.map((found) => found.type),
          enums: snapshot.enums.map((found) => [found.namespace, found.name]),
          had: snapshot.schemas,
          schemas: await schemasOf(connection, login)
        };
      }

      // Two schemas that each hold a table (a column of an enum type of its own schema) and the
      // enum type: `app`, to be read, and `public`, not to be
      const APP_AND_PUBLIC = `CREATE SCHEMA app;
        CREATE TYPE app.status AS ENUM ('open');
        CREATE TABLE app.orders (id int PRIMARY KEY, state app.status);
        CREATE TYPE public.mood AS ENUM ('ok');
        CREATE TABLE public.users (id int PRIMARY KEY, feeling public.mood);`;

      // The answer for `APP_AND_PUBLIC`, whatever the search_path or the role
      const APP_ANSWERS = {
        tables: [['app', 'orders']],
        columnTypes: ['integer', 'app.status'],
        enums: [['app', 'status']],
        had: ['app', 'public'],
        schemas: ['app', 'public']
      };

      test('reads the tables and enum types of the schemas given, and none of the others', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(APP_AND_PUBLIC);

        expect(await answersOf(connection)).toEqual(APP_ANSWERS);
      });

      test('reads the constraints, indexes and clones of the schemas given only', async () => {
        const { connection, sql } = await freshDatabase();
        // A check, an index and a partitioned table with one partition, in each of the two schemas
        await sql.query(
          `CREATE SCHEMA app;
          ${['app', 'public']
            .map(
              (schema) => `CREATE TABLE ${schema}.items (n int CHECK (n > 0));
                CREATE INDEX ${schema}_items_n ON ${schema}.items (n);
                CREATE TABLE ${schema}.events (id int PRIMARY KEY) PARTITION BY RANGE (id);
                CREATE TABLE ${schema}.events_1 PARTITION OF ${schema}.events
                  FOR VALUES FROM (0) TO (10);`
            )
            .join('\n')}`
        );

        const snapshot = await listedSnapshot(connection, ['app']);

        expect({
          tables: namesOf(snapshot),
          items: {
            constraints: tableNamed(snapshot, 'items').constraints.length,
            indexes: indexesOf(snapshot, 'items').map((found) => found.name)
          },
          clones: tableNamed(snapshot, 'events_1').clonedConstraints.length
        }).toEqual({
          tables: [
            ['app', 'events'],
            ['app', 'events_1'],
            ['app', 'items']
          ],
          items: { constraints: 1, indexes: ['app_items_n'] },
          clones: 1
        });
      });

      test('reads no table for an empty list, and still says the schemas the database has', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(APP_AND_PUBLIC);

        const snapshot = await listedSnapshot(connection, []);

        expect({ tables: snapshot.tables, enums: snapshot.enums, had: snapshot.schemas }).toEqual({
          tables: [],
          enums: [],
          had: ['app', 'public']
        });
      });

      test('says every schema the database has, empty ones too, but not PostgreSQL’s or bfloo’s', async () => {
        const { connection, sql } = await freshDatabase();
        // Made out of order; `pgxa` only starts like PostgreSQL's prefix; a temporary table
        // makes a pg_temp_N schema, and any table with a long column a pg_toast one
        await sql.query(`CREATE SCHEMA zeta; CREATE SCHEMA alpha; CREATE SCHEMA bfloo;
          CREATE SCHEMA "Mixed"; CREATE SCHEMA pgxa;
          CREATE TEMPORARY TABLE scratch (id int);
          CREATE TABLE public.docs (body text)`);

        expect(await schemasOf(connection)).toEqual(['Mixed', 'alpha', 'pgxa', 'public', 'zeta']);
      });

      test('reads schemas whose names need exact matching, and lists them', async () => {
        const { connection, sql } = await freshDatabase();
        // Three names no pattern may blur (a capital, a quote, a dot and a space), each with a table
        // and an enum type, and two look-alikes holding a table of their own that must stay unread
        await sql.query(`CREATE SCHEMA "Mixed"; CREATE SCHEMA "with""quote";
          CREATE SCHEMA "dot.and space"; CREATE SCHEMA mixed; CREATE SCHEMA "dotxand space";
          CREATE TABLE "Mixed".in_mixed (id int);
          CREATE TABLE "with""quote".in_quote (id int);
          CREATE TABLE "dot.and space".in_dot (id int);
          CREATE TYPE "with""quote".kind AS ENUM ('a');
          CREATE TABLE mixed.decoy_lower (id int);
          CREATE TABLE "dotxand space".decoy_dot (id int);`);

        const snapshot = await listedSnapshot(connection, ['Mixed', 'with"quote', 'dot.and space']);

        expect({
          tables: namesOf(snapshot),
          enums: snapshot.enums.map((found) => [found.namespace, found.name]),
          had: snapshot.schemas
        }).toEqual({
          tables: [
            ['Mixed', 'in_mixed'],
            ['dot.and space', 'in_dot'],
            ['with"quote', 'in_quote']
          ],
          enums: [['with"quote', 'kind']],
          had: ['Mixed', 'dot.and space', 'dotxand space', 'mixed', 'public', 'with"quote']
        });
      });

      test('reads nothing of the schemas PostgreSQL owns, though they are listed', async () => {
        const { connection } = await freshDatabase();

        const snapshot = await listedSnapshot(connection, [
          'pg_catalog',
          'information_schema',
          'pg_toast'
        ]);

        expect({
          tables: namesOf(snapshot),
          enums: snapshot.enums.length,
          leftOut: snapshot.leftOut,
          references: snapshot.references
        }).toEqual({ tables: [], enums: 0, leftOut: [], references: [] });
      });

      // The helper that keeps today's behaviour until the config's list replaces it: every schema
      // the database has but PostgreSQL's own, bfloo's tables listed as left out, names that need
      // exact matching passed through, an empty schema listed in `schemas`
      test('reads every schema the database has, bfloo’s own as left out and not as a schema', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA blank; CREATE SCHEMA "Mixed Case"; CREATE SCHEMA "a.b";
          CREATE SCHEMA bfloo;
          CREATE TABLE public.p (id int); CREATE TABLE "Mixed Case".m (id int);
          CREATE TABLE "a.b".d (id int); CREATE TABLE bfloo.state (id int);
          CREATE TYPE "a.b".kind AS ENUM ('x')`);

        const snapshot = await snapshotOf(connection);

        expect({
          tables: namesOf(snapshot),
          enums: snapshot.enums.map((found) => [found.namespace, found.name]),
          leftOut: snapshot.leftOut.map((found) => [found.namespace, found.name, found.why]),
          schemas: snapshot.schemas
        }).toEqual({
          tables: [
            ['Mixed Case', 'm'],
            ['a.b', 'd'],
            ['public', 'p']
          ],
          enums: [['a.b', 'kind']],
          leftOut: [['bfloo', 'state', 'bfloo']],
          schemas: ['Mixed Case', 'a.b', 'blank', 'public']
        });
      });

      // The session's search_path does not change what is read: a role's or a database's, which
      // names the schema read first, or the schema not read
      test.each([
        [
          'the role',
          ({ user }: { user: string }) => `ALTER ROLE "${user}" SET search_path = app, public`
        ],
        [
          'the database',
          ({ database }: { database: string }) =>
            `ALTER DATABASE "${database}" SET search_path = app, public`
        ]
      ])('gives the same answers when %s sets the search_path', async (_title, statement) => {
        const { connection, sql } = await freshDatabase();
        await sql.query(APP_AND_PUBLIC);
        const role = await testRole(connection, sql, 'app');
        await sql.query(statement({ database: connection.database, user: role.user }));

        expect(await answersOf(connection, role)).toEqual(APP_ANSWERS);
      });

      test('reads as a role that is no superuser and owns the objects', async () => {
        const { connection, sql } = await freshDatabase();
        const role = await testRole(connection, sql, 'app');
        // The role owns the schema, its table and its enum type, and so has no right the others lack
        await sql.query(`CREATE SCHEMA app AUTHORIZATION "${role.user}";
          CREATE TYPE app.status AS ENUM ('open');
          CREATE TABLE app.orders (id int PRIMARY KEY, state app.status);
          ALTER TYPE app.status OWNER TO "${role.user}";
          ALTER TABLE app.orders OWNER TO "${role.user}";
          CREATE TABLE public.users (id int PRIMARY KEY)`);

        const answers = await answersOf(connection, role);
        const superuser = await sql.query<{ rolsuper: boolean }>(
          'SELECT rolsuper FROM pg_roles WHERE rolname = $1',
          [role.user]
        );

        expect({ superuser: superuser.rows, answers }).toEqual({
          superuser: [{ rolsuper: false }],
          answers: APP_ANSWERS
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
          throw new Error(plain(failureSentence(opened.problem)));
        }
        try {
          return await readOnly(opened.client, work, LIMIT);
        } finally {
          await opened.client.end();
        }
      }

      test('leaves the search_path at the pinned path after a read', async () => {
        const { connection } = await freshDatabase();

        const path = await inSession(connection, async (session) => {
          await readSnapshotIn(session, PUBLIC_ONLY);
          return await session.query("SELECT current_setting('search_path') AS path");
        });

        expect(path.rows).toEqual([{ path: PINNED_SEARCH_PATH }]);
      });

      test('turns JIT compilation off for the read, though the session had it on', async () => {
        const { connection } = await freshDatabase();

        const jit = await inSession(connection, async (session) => {
          await session.query('SET LOCAL jit = on');
          await readSnapshotIn(session, PUBLIC_ONLY);
          return await session.query("SELECT current_setting('jit') AS jit");
        });

        expect(jit.rows).toEqual([{ jit: 'off' }]);
      });

      test('reads in a session that refuses a write, and changes nothing', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE users (id int)');

        const read = await inSession(connection, async (session) => ({
          snapshot: await readSnapshotIn(session, PUBLIC_ONLY),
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
      // The statements a read of the public schema asks in a session, with the tables and columns
      // it found, and the display print too when `display` is given
      const counted = async (connection: DatabaseConnection, display = false) =>
        inSession(connection, async (session) => {
          const asked: string[] = [];
          const original = session.query.bind(session);
          session.query = (...args: unknown[]) => {
            asked.push(String(args[0]));
            return Reflect.apply(original, session, args);
          };
          const snapshot = await readSnapshotIn(session, PUBLIC_ONLY, { display });
          return {
            queries: asked.length,
            tables: snapshot.tables.length,
            columns: snapshot.tables.reduce((n, table) => n + table.columns.length, 0)
          };
        });

      test('asks the same number of queries however many tables there are', async () => {
        // Tables that hold no id at all: the names of the ids are asked for all the same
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

        // Fifteen statements: the transaction asked, the search_path pinned, the print settings
        // pinned, then the tables, the columns, the constraints, the indexes, the clones of the
        // constraints, the clones of the indexes, the enum types, the schemas the database has and
        // the references onto schemas not given, then the server's byte order, the first statement
        // that names the ids the snapshot holds and the one that names what the indexes' printed
        // keys and the constraints' printed checks and equalities refer to, both sent whether it
        // holds any (as of 2026-12-24)
        expect([await counted(small.connection), await counted(large.connection)]).toEqual([
          { queries: 15, tables: 1, columns: 2 },
          { queries: 15, tables: 60, columns: 600 }
        ]);
      });

      test('asks no more queries for the constraints and indexes of many tables', async () => {
        // A key, a foreign key, a check and an index with an operator class option on each of sixty
        // tables: what they hold for a comparison across two databases comes with the statements
        // that read them, never one for each
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION pg_trgm; CREATE TABLE owners (id integer PRIMARY KEY);
          ${Array.from(
            { length: 60 },
            (_, i) => `CREATE TABLE t${i} (id integer PRIMARY KEY, o integer REFERENCES owners (id),
              n text, CONSTRAINT ck${i} CHECK (id > 0));
              CREATE INDEX i${i} ON t${i} USING gist (n gist_trgm_ops (siglen = 32));`
          ).join('\n')}`);

        expect(await counted(connection)).toEqual({ queries: 15, tables: 61, columns: 181 });
      });

      test('asks one more query when a constant holds ids that only the first answer lets be read, however many tables hold one', async () => {
        // An array of registered objects, as a constant and inside a composite: the ids in them are
        // found once the types of the arrays are known, which the first statement brings
        const small = await freshDatabase();
        await small.sql.query(`CREATE TYPE holder AS (kinds regtype[], n int);
          CREATE TABLE t1 (r regclass[] DEFAULT '{pg_class}', h holder DEFAULT '("{int4,text}",1)')`);
        const large = await freshDatabase();
        await large.sql.query(
          `CREATE TYPE holder AS (kinds regtype[], n int);
          ${Array.from(
            { length: 30 },
            (_, i) =>
              `CREATE TABLE t${i} (r regclass[] DEFAULT '{pg_class}', h holder DEFAULT '("{int4,text}",1)');`
          ).join('\n')}`
        );

        // Sixteen: the fifteen of a snapshot that holds no such constant, and the second
        // statement of the names, which names the relation and the types the arrays hold (as of
        // 2026-12-11)
        expect([await counted(small.connection), await counted(large.connection)]).toEqual([
          { queries: 16, tables: 1, columns: 2 },
          { queries: 16, tables: 30, columns: 60 }
        ]);
      });

      test('asks three more queries for the display print, however many tables there are', async () => {
        const small = await freshDatabase();
        await small.sql.query('CREATE TABLE t1 (a int, b int)');
        const large = await freshDatabase();
        await large.sql.query(
          Array.from(
            { length: 60 },
            (_, i) =>
              `CREATE TABLE t${i} (${Array.from({ length: 10 }, (_, j) => `c${j} int DEFAULT ${j}`).join(', ')});`
          ).join('\n')
        );

        // Eighteen: the fifteen, and the display path set, the definitions read and the pinned
        // path put back (as of 2026-12-11)
        expect([
          await counted(small.connection, true),
          await counted(large.connection, true)
        ]).toEqual([
          { queries: 18, tables: 1, columns: 2 },
          { queries: 18, tables: 60, columns: 600 }
        ]);
      });

      test('asks the display print with the second statement of the names, nineteen in all', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE holder AS (kinds regtype[], n int);
          CREATE TABLE t1 (r regclass[] DEFAULT '{pg_class}', h holder DEFAULT '("{int4,text}",1)')`);

        expect(await counted(connection, true)).toEqual({ queries: 19, tables: 1, columns: 2 });
      });

      // The snapshot of the public schema read with the display print, in a session
      const readWithDisplay = async (connection: DatabaseConnection) =>
        inSession(connection, (session) => readSnapshotIn(session, PUBLIC_ONLY, { display: true }));

      test('prints an extension’s objects without their schema in the display print, and with it in the printed fields', async () => {
        // pg_trgm in a schema of its own, as a platform keeps its extensions, and a default, a
        // generation expression, a check and an index that use it
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA ext; CREATE EXTENSION pg_trgm SCHEMA ext;
          CREATE TABLE items (
            n text DEFAULT left(ext.show_trgm('a')::text, 1),
            m boolean GENERATED ALWAYS AS (ext.similarity(n, 'a') > 0.5) STORED,
            CONSTRAINT items_n_check CHECK (ext.similarity(n, 'a') > 0.3)
          );
          CREATE INDEX items_n_idx ON items USING gin (n ext.gin_trgm_ops);`);

        const [items] = (await readWithDisplay(connection)).tables;

        expect({
          constraint: items?.display?.constraints,
          index: items?.display?.indexes,
          columns: items?.display?.columns
        }).toEqual({
          constraint: [{ name: 'items_n_check', definition: expect.not.stringContaining('ext.') }],
          index: [{ name: 'items_n_idx', definition: expect.not.stringContaining('ext.') }],
          columns: [
            { name: 'n', default: expect.not.stringContaining('ext.'), generated: null },
            { name: 'm', default: null, generated: expect.not.stringContaining('ext.') }
          ]
        });
        expect(items?.constraints[0]?.definition).toContain('ext.similarity');
        expect(items?.indexes[0]?.definition).toContain('ext.gin_trgm_ops');
        expect(items?.columns[0]?.default).toContain('ext.show_trgm');
      });

      test('sets the display path to pg_catalog, the extensions’ schemas, the covered ones and pg_temp last', async () => {
        // pg_trgm in `ext`, a schema that needs quotes, and the schemas of the read: one an
        // extension holds, one that a person's own objects are in, and `public`
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA ext; CREATE SCHEMA "Mixed"; CREATE SCHEMA app;
          CREATE EXTENSION pg_trgm SCHEMA ext`);

        const path = await inSession(connection, async (session) => {
          await session.query(DISPLAY_PATH, [['public', 'app', 'ext', 'Mixed']]);
          return await session.query("SELECT current_setting('search_path') AS path");
        });

        // The extensions' schemas first, then the covered ones not yet listed, each in byte order
        expect(path.rows).toEqual([{ path: 'pg_catalog, ext, "Mixed", app, public, pg_temp' }]);
      });

      test('prints the key and the bound of a partitioned table in the display print', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE events (at date) PARTITION BY RANGE (at);
          CREATE TABLE events_2026 PARTITION OF events FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')`);

        const tables = (await readWithDisplay(connection)).tables;

        expect(
          tables.map(({ name, display }) => [name, display?.partitionKey, display?.bound])
        ).toEqual([
          ['events', 'RANGE (at)', null],
          ['events_2026', null, "FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')"]
        ]);
      });

      test('runs nothing but PostgreSQL’s own in the display print, whatever a schema on the display path holds', async () => {
        // A schema `team` on the path (it is one of the covered ones) with an operator for each of
        // these pairs of types, none of which PostgreSQL's own catalog has exactly, each of which
        // raises when it runs, and a table with every kind of definition the print reads
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA team;
          CREATE FUNCTION team.refuse() RETURNS boolean LANGUAGE plpgsql
            AS $$ BEGIN RAISE EXCEPTION 'a function of the team ran'; END $$;
          CREATE FUNCTION team.refuse(oid, int) RETURNS boolean LANGUAGE sql AS 'SELECT team.refuse()';
          CREATE FUNCTION team.refuse(int, oid) RETURNS boolean LANGUAGE sql AS 'SELECT team.refuse()';
          CREATE FUNCTION team.refuse("char", text) RETURNS boolean LANGUAGE sql AS 'SELECT team.refuse()';
          CREATE FUNCTION team.refuse(name, text) RETURNS boolean LANGUAGE sql AS 'SELECT team.refuse()';
          CREATE FUNCTION team.refuse(int2, int8) RETURNS boolean LANGUAGE sql AS 'SELECT team.refuse()';
          CREATE FUNCTION team.refuse(oid, int8) RETURNS boolean LANGUAGE sql AS 'SELECT team.refuse()';
          CREATE OPERATOR team.= (LEFTARG = oid, RIGHTARG = int, FUNCTION = team.refuse);
          CREATE OPERATOR team.= (LEFTARG = int, RIGHTARG = oid, FUNCTION = team.refuse);
          CREATE OPERATOR team.= (LEFTARG = "char", RIGHTARG = text, FUNCTION = team.refuse);
          CREATE OPERATOR team.= (LEFTARG = name, RIGHTARG = text, FUNCTION = team.refuse);
          CREATE OPERATOR team.= (LEFTARG = oid, RIGHTARG = int8, FUNCTION = team.refuse);
          CREATE OPERATOR team.> (LEFTARG = int2, RIGHTARG = int8, FUNCTION = team.refuse);
          CREATE TABLE events (
            id int, n int DEFAULT 1 + 1, m int GENERATED ALWAYS AS (n * 2) STORED,
            at date, PRIMARY KEY (id, at), CONSTRAINT events_n_check CHECK (n > 0)
          ) PARTITION BY RANGE (at);
          CREATE UNIQUE INDEX events_n_idx ON events (at, n);
          CREATE TABLE events_2026 PARTITION OF events FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')`);

        const tables = await inSession(
          connection,
          async (session) =>
            (await readSnapshotIn(session, ['public', 'team'], { display: true })).tables
        );

        expect(tables.map(({ name, display }) => [name, display?.bound])).toEqual([
          ['events', null],
          ['events_2026', "FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')"]
        ]);
        expect(tables[0]?.display).toMatchObject({
          partitionKey: 'RANGE (at)',
          columns: [
            { name: 'n', default: '(1 + 1)' },
            { name: 'm', generated: '(n * 2)' }
          ],
          constraints: [
            { name: 'events_n_check', definition: 'CHECK ((n > 0))' },
            { name: 'events_pkey', definition: 'PRIMARY KEY (id, at)' }
          ],
          indexes: [
            {
              name: 'events_n_idx',
              definition:
                'CREATE UNIQUE INDEX events_n_idx ON ONLY public.events USING btree (at, n)'
            }
          ]
        });
      });

      test('leaves the display print out of a read that is not asked for it, and keeps the pinned path for what follows', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA ext; CREATE EXTENSION pg_trgm SCHEMA ext;
          CREATE TABLE items (n text, CONSTRAINT items_n_check CHECK (ext.similarity(n, 'a') > 0.3))`);

        const plain = await inSession(connection, (session) =>
          readSnapshotIn(session, PUBLIC_ONLY)
        );
        const displayed = await readWithDisplay(connection);

        expect(plain.tables.map(({ display }) => display)).toEqual([undefined]);
        // The printed fields are the same whether or not the display print was read
        expect(displayed.tables.map(({ constraints }) => constraints)).toEqual(
          plain.tables.map(({ constraints }) => constraints)
        );
      });

      // Reads in a session that is not read-only, `begin` saying how it starts (a plain transaction,
      // or nothing), as the login given when there is one, and gives what the read threw with the
      // statements it asked; the connection is ended after
      async function readOutsideReadOnly(
        connection: DatabaseConnection,
        begin: string | null,
        login: { user?: string; password?: string } = {}
      ) {
        const opened = await openConnection(settingsOf(connection, undefined, login));
        if ('problem' in opened) {
          throw new Error(plain(failureSentence(opened.problem)));
        }
        const { client } = opened;
        try {
          if (begin !== null) {
            await client.query(begin);
          }
          const asked: string[] = [];
          const original = client.query.bind(client);
          client.query = (...args: unknown[]) => {
            asked.push(String(args[0]));
            return Reflect.apply(original, client, args);
          };
          const thrown = await readSnapshotIn(client, PUBLIC_ONLY).then(
            () => undefined,
            (error: unknown) => error
          );
          return { thrown: thrown instanceof Error ? thrown.message : thrown, asked: asked.length };
        } finally {
          await client.end();
        }
      }

      // Only the one question to the server is asked before the refusal, however the session starts
      test.each([
        ['a plain transaction', 'BEGIN'],
        ['no transaction at all', null]
      ])('refuses %s before any catalog query', async (_title, begin) => {
        const { connection } = await freshDatabase();

        const read = await readOutsideReadOnly(connection, begin);

        expect(read).toEqual({
          thrown: 'The snapshot is read only in a transaction that can change nothing.',
          asked: 1
        });
      });

      // A read-only transaction that is read committed would show each query a different moment
      test('refuses a read-only transaction that is read committed before any catalog query', async () => {
        const { connection } = await freshDatabase();

        const read = await readOutsideReadOnly(connection, 'BEGIN READ ONLY');

        expect(read).toEqual({
          thrown: 'The snapshot is read only in a transaction that sees one moment.',
          asked: 1
        });
      });

      // Reads on a new connection to the test's database after the statements given, the caller
      // naming the reader (the read alone, for statements that begin the transaction, or the read in
      // a transaction `readOnly` starts); the connection is ended after
      async function readAfter(
        connection: DatabaseConnection,
        statements: string[],
        read: (client: Client) => Promise<Snapshot>
      ) {
        const opened = await openConnection(settingsOf(connection));
        if ('problem' in opened) {
          throw new Error(plain(failureSentence(opened.problem)));
        }
        try {
          for (const statement of statements) {
            await opened.client.query(statement);
          }
          return await read(opened.client);
        } finally {
          await opened.client.end();
        }
      }

      // The read in a transaction that `readOnly` starts
      const readInOwnTransaction = (client: Client) =>
        readOnly(client, (session) => readSnapshotIn(session, PUBLIC_ONLY), LIMIT);

      test('reads in a serializable read-only transaction too', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE users (id int)');

        const snapshot = await readAfter(
          connection,
          ['BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE READ ONLY'],
          (session) => readSnapshotIn(session, PUBLIC_ONLY)
        );

        expect(namesOf(snapshot)).toEqual([['public', 'users']]);
      });

      // PostgreSQL searches the session's temporary schema first unless the path names it
      test('reads the catalogs though the session holds temporary tables named as they are', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE users (id int)');

        const snapshot = await readAfter(
          connection,
          [
            'CREATE TEMPORARY TABLE pg_class (n int)',
            'CREATE TEMPORARY TABLE pg_attribute (n int)'
          ],
          readInOwnTransaction
        );

        expect(namesOf(snapshot)).toEqual([['public', 'users']]);
      });

      // A role whose path names pg_catalog late would find a public `current_setting` first, one
      // that answers as a read-only transaction at one moment; the guard still refuses a plain one
      test('refuses a plain transaction though the role’s search_path finds another current_setting', async () => {
        const { connection, sql } = await freshDatabase();
        const role = await testRole(connection, sql, 'app');
        await sql.query(`CREATE FUNCTION public.current_setting(text) RETURNS text LANGUAGE sql
        AS $$ SELECT CASE $1 WHEN 'transaction_isolation' THEN 'repeatable read' ELSE 'on' END $$`);
        await sql.query(`ALTER ROLE "${role.user}" SET search_path = public, pg_catalog`);

        const read = await readOutsideReadOnly(connection, 'BEGIN', role);

        expect(read).toEqual({
          thrown: 'The snapshot is read only in a transaction that can change nothing.',
          asked: 1
        });
      });

      // The session's settings as they are now: the search_path and each setting the read pins
      async function sessionSettings(client: Client) {
        const names = ['search_path', ...PRINT_SETTINGS.map((setting) => setting.name)];
        const { rows } = await client.query<{ name: string; value: string }>(
          'SELECT name, current_setting(name) AS value FROM unnest($1::text[]) AS n(name)',
          [names]
        );
        return Object.fromEntries(rows.map((row) => [row.name, row.value]));
      }

      // On one connection as the login given: the session's settings, a read, its settings, a read
      // that fails after the snapshot (division by zero), its settings; the connection is ended after
      async function settingsAroundReads(
        connection: DatabaseConnection,
        login: { user?: string; password?: string }
      ) {
        const opened = await openConnection(settingsOf(connection, undefined, login));
        if ('problem' in opened) {
          throw new Error(plain(failureSentence(opened.problem)));
        }
        const { client } = opened;
        try {
          const initial = await sessionSettings(client);
          await readOnly(client, (session) => readSnapshotIn(session, PUBLIC_ONLY), LIMIT);
          const afterRead = await sessionSettings(client);
          const failure = await readOnly(
            client,
            async (session) => {
              await readSnapshotIn(session, PUBLIC_ONLY);
              await session.query('SELECT 1/0');
            },
            LIMIT
          ).then(
            () => undefined,
            (error: unknown) => error
          );
          return { initial, afterRead, failure, afterFailure: await sessionSettings(client) };
        } finally {
          await client.end();
        }
      }

      // The pins last to the end of the transaction: a session that read, and one whose read failed,
      // has the settings its role gave it
      test('leaves the session’s settings as they were, after a read and after a failed one', async () => {
        const { connection, sql } = await freshDatabase();
        const role = await testRole(connection, sql, 'app');
        await sql.query(
          `ALTER ROLE "${role.user}" SET timezone = 'America/New_York';
         ALTER ROLE "${role.user}" SET datestyle = 'SQL, DMY';
         ALTER ROLE "${role.user}" SET search_path = public, pg_catalog`
        );

        const seen = await settingsAroundReads(connection, role);

        expect(seen).toEqual({
          initial: expect.objectContaining({ TimeZone: 'America/New_York', DateStyle: 'SQL, DMY' }),
          afterRead: seen.initial,
          failure: expect.objectContaining({ code: '22012' }),
          afterFailure: seen.initial
        });
      });
    });
  },
  { versions: 'every' }
);

// What PostgreSQL 18 adds to a key's operators: `WITHOUT OVERLAPS` records them in `conexclop`
// (as of 2026-12-10), as an exclusion constraint's, and the index behind the key is a gist one
describePostgres(
  'the operators and the index of a key WITHOUT OVERLAPS',
  () => {
    test('holds one operator for each column of the key and a gist index behind it', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE EXTENSION btree_gist;
      CREATE TABLE bookings (
        id integer, valid daterange,
        CONSTRAINT bk PRIMARY KEY (id, valid WITHOUT OVERLAPS)
      )`);

      const trees = treesByName(await readTable(connection, 'bookings')).constraints.get('bk');

      expect([trees?.exclusion.length, trees?.backing?.method]).toEqual([2, 'gist']);
    });

    test('holds that a foreign key and a key over a period are, and a plain one is not', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE EXTENSION btree_gist;
      CREATE TABLE bookings (id integer, valid daterange, CONSTRAINT bk PRIMARY KEY (id, valid WITHOUT OVERLAPS));
      CREATE TABLE stays (id integer, valid daterange, CONSTRAINT st
        FOREIGN KEY (id, PERIOD valid) REFERENCES bookings (id, PERIOD valid));
      CREATE TABLE rooms (id integer PRIMARY KEY)`);

      const periodOf = async (table: string, name: string) =>
        treesByName(await readTable(connection, table)).constraints.get(name)?.period;

      expect([
        await periodOf('bookings', 'bk'),
        await periodOf('stays', 'st'),
        await periodOf('rooms', 'rooms_pkey')
      ]).toEqual([true, true, false]);
    });
  },
  { versions: 'every', from: 18 }
);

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
      ignored: [],
      limits: { connect: 10_000, query: 10_000 }
    };

    const read = await readSnapshot(settings, PUBLIC_ONLY);

    expect(problemOf(read)).toBe(
      `127.0.0.1:${port} refused the connection: start PostgreSQL there, or check the host and port.`
    );
  });
});
