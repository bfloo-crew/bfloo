// What a snapshot reads of an index's printed keys and condition on a real server, on every
// PostgreSQL major: each key expression printed alone under the pinned path (null for a plain
// column), the condition, and what they refer to, with each object's real schema, its signature
// and its candidates, for an index of a table, a unique constraint, an exclusion constraint under
// a condition and a primary key (as of 2026-12-11)

import { expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { treesByName } from './trees-by-name.ts';
import type { PrintedKeys, PrintedReference, Snapshot, SnapshotTable } from './types.ts';

// The objects the index refers to, made in a fresh database: pg_trgm in a schema of its own, a
// nondeterministic collation, a domain, overloads of one function (one over the domain, whose type
// prints with its schema only under the pinned path, and an aggregate, a candidate too), an
// operator over two integers with its function and a prefix one of the same name, and the table
// with its primary key, its unique constraint over plain columns with an `INCLUDE` column, an
// exclusion constraint under a condition and the unique index over expressions under a condition
const SETUP = `CREATE SCHEMA ext; CREATE EXTENSION pg_trgm SCHEMA ext;
  CREATE COLLATION public.ci (provider = icu, locale = 'und-u-ks-level2', deterministic = false);
  CREATE DOMAIN public.email_t AS text;
  CREATE FUNCTION public.normalize(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT lower($1)';
  CREATE FUNCTION public.normalize(integer) RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT $1';
  CREATE FUNCTION public.normalize(public.email_t) RETURNS text LANGUAGE sql IMMUTABLE
    AS 'SELECT lower($1)';
  CREATE AGGREGATE public.normalize(bigint) (SFUNC = int8pl, STYPE = bigint);
  CREATE FUNCTION public.combine(integer, integer) RETURNS integer LANGUAGE sql IMMUTABLE
    AS 'SELECT $1 + $2';
  CREATE OPERATOR public.### (LEFTARG = integer, RIGHTARG = integer, FUNCTION = public.combine);
  CREATE OPERATOR public.### (RIGHTARG = integer, FUNCTION = public.normalize);
  CREATE TABLE public.accounts (
    id integer PRIMARY KEY,
    email text NOT NULL,
    code text NOT NULL,
    n integer NOT NULL,
    e integer NOT NULL,
    deleted_at timestamptz,
    CONSTRAINT accounts_email_code_key UNIQUE (email, code) INCLUDE (n),
    CONSTRAINT accounts_live_code_excl EXCLUDE (code WITH =) WHERE (deleted_at IS NULL)
  );
  CREATE UNIQUE INDEX accounts_keys ON public.accounts (
    lower(email),
    public.normalize(code) COLLATE public.ci,
    (n ### 1),
    (e::text),
    ext.similarity(email, code)
  ) WHERE deleted_at IS NULL AND (n ### 2) > 0 AND email::public.email_t IS NOT NULL;`;

// The snapshot of a test's database, read as the CLI reads it, with the display print when
// `display` is set, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection, display = false): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection), display);
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// The table `accounts` of the snapshot, made by `SETUP`, or the test fails because there is none
async function accounts(): Promise<SnapshotTable> {
  const { connection, sql } = await freshDatabase();
  await sql.query(SETUP);
  const found = (await snapshotOf(connection)).tables.find((table) => table.name === 'accounts');
  if (found === undefined) {
    throw new Error('the snapshot has no table accounts');
  }
  return found;
}

// The printed keys of an index of the table, or of the index behind one of its constraints, by
// name; undefined where it holds none
function printedOf(table: SnapshotTable, name: string): PrintedKeys | undefined {
  const trees = treesByName(table);
  return trees.indexes.get(name)?.printed ?? trees.constraints.get(name)?.backing?.printed;
}

// A reference of `pg_catalog`, whose signature is its name with its schema and, for a function or
// an operator, the arguments given
function builtIn(
  catalog: PrintedReference['catalog'],
  name: string,
  signature: string,
  candidates: string[] | null = null
): PrintedReference {
  return { catalog, schema: 'pg_catalog', name, signature, candidates };
}

// Every operator `>` of `pg_catalog`, the candidates of the one the condition calls, the same on
// PostgreSQL 15 to 18 (as of 2026-12-11)
const GREATER_THAN = [
  'pg_catalog.>("char","char")',
  'pg_catalog.>(anyarray,anyarray)',
  'pg_catalog.>(anyenum,anyenum)',
  'pg_catalog.>(anymultirange,anymultirange)',
  'pg_catalog.>(anyrange,anyrange)',
  'pg_catalog.>(bigint,bigint)',
  'pg_catalog.>(bigint,integer)',
  'pg_catalog.>(bigint,smallint)',
  'pg_catalog.>(bit varying,bit varying)',
  'pg_catalog.>(bit,bit)',
  'pg_catalog.>(boolean,boolean)',
  'pg_catalog.>(box,box)',
  'pg_catalog.>(bytea,bytea)',
  'pg_catalog.>(character,character)',
  'pg_catalog.>(circle,circle)',
  'pg_catalog.>(date,date)',
  'pg_catalog.>(date,timestamp with time zone)',
  'pg_catalog.>(date,timestamp without time zone)',
  'pg_catalog.>(double precision,double precision)',
  'pg_catalog.>(double precision,real)',
  'pg_catalog.>(inet,inet)',
  'pg_catalog.>(integer,bigint)',
  'pg_catalog.>(integer,integer)',
  'pg_catalog.>(integer,smallint)',
  'pg_catalog.>(interval,interval)',
  'pg_catalog.>(jsonb,jsonb)',
  'pg_catalog.>(lseg,lseg)',
  'pg_catalog.>(macaddr,macaddr)',
  'pg_catalog.>(macaddr8,macaddr8)',
  'pg_catalog.>(money,money)',
  'pg_catalog.>(name,name)',
  'pg_catalog.>(name,text)',
  'pg_catalog.>(numeric,numeric)',
  'pg_catalog.>(oid,oid)',
  'pg_catalog.>(oidvector,oidvector)',
  'pg_catalog.>(path,path)',
  'pg_catalog.>(pg_lsn,pg_lsn)',
  'pg_catalog.>(real,double precision)',
  'pg_catalog.>(real,real)',
  'pg_catalog.>(record,record)',
  'pg_catalog.>(smallint,bigint)',
  'pg_catalog.>(smallint,integer)',
  'pg_catalog.>(smallint,smallint)',
  'pg_catalog.>(text,name)',
  'pg_catalog.>(text,text)',
  'pg_catalog.>(tid,tid)',
  'pg_catalog.>(time with time zone,time with time zone)',
  'pg_catalog.>(time without time zone,time without time zone)',
  'pg_catalog.>(timestamp with time zone,date)',
  'pg_catalog.>(timestamp with time zone,timestamp with time zone)',
  'pg_catalog.>(timestamp with time zone,timestamp without time zone)',
  'pg_catalog.>(timestamp without time zone,date)',
  'pg_catalog.>(timestamp without time zone,timestamp with time zone)',
  'pg_catalog.>(timestamp without time zone,timestamp without time zone)',
  'pg_catalog.>(tsquery,tsquery)',
  'pg_catalog.>(tsvector,tsvector)',
  'pg_catalog.>(uuid,uuid)',
  'pg_catalog.>(xid8,xid8)'
];

describePostgres(
  'the printed keys of a snapshot’s indexes',
  () => {
    test('prints each key expression alone, null for a plain column, and the condition, under the pinned path', async () => {
      const table = await accounts();

      expect(printedOf(table, 'accounts_keys')).toEqual({
        keys: [
          'lower(email)',
          'public."normalize"(code)',
          '(n OPERATOR(public.###) 1)',
          '(e::text)',
          'ext.similarity(email, code)'
        ],
        predicate:
          'deleted_at IS NULL AND (n OPERATOR(public.###) 2) > 0 AND email::public.email_t IS NOT NULL',
        references: expect.any(Array)
      });
    });

    test('names what the keys and the condition refer to, with the real schema, the signature and the candidates', async () => {
      const table = await accounts();

      // The functions, the operators, the types and the collations, each in byte order: an
      // extension's function by the schema it lives in, every overload of a name a candidate, the
      // collation of a key (`COLLATE public.ci`) though no print shows it; the function behind
      // `###` is not one, as the tree names the operator
      expect(printedOf(table, 'accounts_keys')?.references).toEqual([
        {
          catalog: 'function',
          schema: 'ext',
          name: 'similarity',
          signature: 'ext.similarity(text,text)',
          candidates: ['ext.similarity(text,text)']
        },
        builtIn('function', 'lower', 'pg_catalog.lower(text)', [
          'pg_catalog.lower(anymultirange)',
          'pg_catalog.lower(anyrange)',
          'pg_catalog.lower(text)'
        ]),
        {
          catalog: 'function',
          schema: 'public',
          name: 'normalize',
          signature: 'public."normalize"(text)',
          candidates: [
            'public."normalize"(bigint)',
            'public."normalize"(integer)',
            'public."normalize"(public.email_t)',
            'public."normalize"(text)'
          ]
        },
        builtIn('operator', '>', 'pg_catalog.>(integer,integer)', GREATER_THAN),
        {
          catalog: 'operator',
          schema: 'public',
          name: '###',
          signature: 'public.###(integer,integer)',
          candidates: ['public.###(NONE,integer)', 'public.###(integer,integer)']
        },
        builtIn('type', 'bool', 'pg_catalog.bool'),
        builtIn('type', 'float4', 'pg_catalog.float4'),
        builtIn('type', 'int4', 'pg_catalog.int4'),
        builtIn('type', 'text', 'pg_catalog.text'),
        builtIn('type', 'timestamptz', 'pg_catalog.timestamptz'),
        {
          catalog: 'type',
          schema: 'public',
          name: 'email_t',
          signature: 'public.email_t',
          candidates: null
        },
        builtIn('collation', 'default', 'pg_catalog."default"'),
        {
          catalog: 'collation',
          schema: 'public',
          name: 'ci',
          signature: 'public.ci',
          candidates: null
        }
      ]);
    });

    test('prints the same under the pinned path when the display print is read too', async () => {
      // The display print sets a path that leaves `ext` and `public` bare, and puts the pinned one
      // back before the references are named: left on it, the candidate over `public.email_t`
      // would print its type bare
      const { connection, sql } = await freshDatabase();
      await sql.query(SETUP);
      const printedIn = (snapshot: Snapshot) =>
        snapshot.tables.map((table) => printedOf(table, 'accounts_keys'));

      expect(printedIn(await snapshotOf(connection, true))).toEqual(
        printedIn(await snapshotOf(connection))
      );
    });

    test('prints the keys of a unique constraint and a primary key as plain columns, with no condition and no INCLUDE column', async () => {
      const table = await accounts();

      expect([
        printedOf(table, 'accounts_email_code_key'),
        printedOf(table, 'accounts_pkey')
      ]).toEqual([
        {
          keys: [null, null],
          predicate: null,
          references: [builtIn('collation', 'default', 'pg_catalog."default"')]
        },
        { keys: [null], predicate: null, references: [] }
      ]);
    });

    test('prints the condition of the index behind an exclusion constraint', async () => {
      const table = await accounts();

      expect(printedOf(table, 'accounts_live_code_excl')).toEqual({
        keys: [null],
        predicate: 'deleted_at IS NULL',
        references: [
          builtIn('type', 'timestamptz', 'pg_catalog.timestamptz'),
          builtIn('collation', 'default', 'pg_catalog."default"')
        ]
      });
    });
  },
  { versions: 'every' }
);
