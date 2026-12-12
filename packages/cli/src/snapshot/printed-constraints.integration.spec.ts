// What a snapshot reads of a constraint's printed check and of a foreign key's equality operators
// and their types on a real server, on every PostgreSQL major: a check over a column, one calling a function in
// `public`, one over the table's whole row, a foreign key from an integer to a bigint key, from a
// varchar(10) to a text key, from a domain to an integer key, over a composite key, on an enum and
// on an array column (whose operators take a pseudo-type), and on a type outside `pg_catalog`, and
// a check and a foreign key on a partition and on an `INHERITS` child, read as on any other table
// (as of 2026-12-12)

import { expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { treesByName } from './trees-by-name.ts';
import type { PrintedConstraint, Snapshot, SnapshotTable } from './types.ts';

// The equality operator of a key column whose types are in `pg_catalog`, as a snapshot names it
const PG_EQUALS = { schema: 'pg_catalog', name: '=' };

// What the specs read, made in a fresh database: a function in `public`, a table with a check over
// a column, one calling the function and one over its whole row; a bigint key, a text key, an
// integer key, an enum key, an array key, a citext key in the schema `ext` and a composite key, and
// a table for each foreign key to them (an integer to the bigint, a varchar(10) to the text, a
// domain over integer to the integer, an enum column, an `integer[]` column, a citext column and
// three columns of types the composite key's columns do not have); a partitioned table with a
// check, a partition with a check of its own and one with a foreign key of its own; and an
// `INHERITS` parent with a check and a child with a foreign key of its own
const SETUP = `CREATE FUNCTION public.positive(integer) RETURNS boolean LANGUAGE sql IMMUTABLE
    AS 'SELECT $1 > 0';
  CREATE TABLE public.w (
    id integer PRIMARY KEY,
    v integer,
    price numeric,
    CONSTRAINT w_price_check CHECK (price > 0),
    CONSTRAINT w_positive CHECK (public.positive(v))
  );
  ALTER TABLE public.w ADD CONSTRAINT w_whole CHECK (w IS NOT NULL);
  CREATE TABLE public.big (id bigint PRIMARY KEY);
  CREATE TABLE public.codes (code text PRIMARY KEY);
  CREATE TABLE public.int_keys (id integer PRIMARY KEY);
  CREATE TYPE public.mood AS ENUM ('calm', 'wild');
  CREATE TABLE public.moods (m public.mood PRIMARY KEY);
  CREATE TABLE public.lists (l integer[] PRIMARY KEY);
  CREATE SCHEMA ext;
  CREATE EXTENSION citext SCHEMA ext;
  CREATE TABLE public.names (n ext.citext PRIMARY KEY);
  CREATE DOMAIN public.whole AS integer;
  CREATE TABLE public.trios (a integer, b smallint, c bigint, PRIMARY KEY (a, b, c));
  CREATE TABLE public.from_int (
    id integer PRIMARY KEY,
    big_id integer,
    CONSTRAINT from_int_fk FOREIGN KEY (big_id) REFERENCES public.big (id)
  );
  CREATE TABLE public.from_varchar (
    id integer PRIMARY KEY,
    code varchar(10),
    CONSTRAINT from_varchar_fk FOREIGN KEY (code) REFERENCES public.codes (code)
  );
  CREATE TABLE public.from_domain (
    id integer PRIMARY KEY,
    whole_id public.whole,
    CONSTRAINT from_domain_fk FOREIGN KEY (whole_id) REFERENCES public.int_keys (id)
  );
  CREATE TABLE public.from_enum (
    id integer PRIMARY KEY,
    m public.mood,
    CONSTRAINT from_enum_fk FOREIGN KEY (m) REFERENCES public.moods (m)
  );
  CREATE TABLE public.from_list (
    id integer PRIMARY KEY,
    l integer[],
    CONSTRAINT from_list_fk FOREIGN KEY (l) REFERENCES public.lists (l)
  );
  CREATE TABLE public.from_name (
    id integer PRIMARY KEY,
    n ext.citext,
    CONSTRAINT from_name_fk FOREIGN KEY (n) REFERENCES public.names (n)
  );
  CREATE TABLE public.from_trio (
    id integer PRIMARY KEY,
    x smallint,
    y bigint,
    z integer,
    CONSTRAINT from_trio_fk FOREIGN KEY (x, y, z) REFERENCES public.trios (a, b, c)
  );
  CREATE TABLE public.events (
    id integer,
    amount numeric,
    big_id integer,
    CONSTRAINT events_amount_check CHECK (amount > 0)
  ) PARTITION BY RANGE (id);
  CREATE TABLE public.events_1 PARTITION OF public.events FOR VALUES FROM (0) TO (100);
  ALTER TABLE public.events_1 ADD CONSTRAINT events_1_own_check CHECK (amount < 1000);
  CREATE TABLE public.events_2 (
    id integer,
    amount numeric,
    big_id integer,
    CONSTRAINT events_amount_check CHECK (amount > 0),
    CONSTRAINT events_2_fk FOREIGN KEY (big_id) REFERENCES public.big (id)
  );
  ALTER TABLE public.events ATTACH PARTITION public.events_2 FOR VALUES FROM (100) TO (200);
  CREATE TABLE public.parent_t (v integer, CONSTRAINT parent_v_check CHECK (v > 0));
  CREATE TABLE public.child_t (
    big_id integer,
    CONSTRAINT child_fk FOREIGN KEY (big_id) REFERENCES public.big (id)
  ) INHERITS (public.parent_t);`;

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// The table of the name given in `public`, from a database made by `SETUP`, or the test fails
// because there is none
async function tableNamed(name: string): Promise<SnapshotTable> {
  const { connection, sql } = await freshDatabase();
  await sql.query(SETUP);
  const found = (await snapshotOf(connection)).tables.find((table) => table.name === name);
  if (found === undefined) {
    throw new Error(`the snapshot has no table ${name}`);
  }
  return found;
}

// What a table's constraint of the name given prints, or the test fails because there is none
function printedOf(table: SnapshotTable, name: string): PrintedConstraint {
  const found = treesByName(table).constraints.get(name)?.printed;
  if (found === undefined) {
    throw new Error(`the table ${table.name} has no constraint ${name}`);
  }
  return found;
}

// What each constraint named prints, for a pair of its table's name and its own, all read from one
// snapshot of a database made by `SETUP`, in the order given; the test fails where one is missing
async function printedInEach(
  pairs: readonly (readonly [table: string, constraint: string])[]
): Promise<PrintedConstraint[]> {
  const { connection, sql } = await freshDatabase();
  await sql.query(SETUP);
  const { tables } = await snapshotOf(connection);
  return pairs.map(([table, constraint]) => {
    const found = tables.find((one) => one.name === table);
    if (found === undefined) {
      throw new Error(`the snapshot has no table ${table}`);
    }
    return printedOf(found, constraint);
  });
}

// The signature of each reference of a print, in their order
function signaturesOf(printed: PrintedConstraint): string[] {
  return printed.references.map((reference) => reference.signature);
}

describePostgres(
  'the printed checks and foreign key equalities of a snapshot’s constraints',
  () => {
    test('prints a check over a column as PostgreSQL does under the pinned path, and what it refers to', async () => {
      const printed = printedOf(await tableNamed('w'), 'w_price_check');

      expect([printed.check, printed.equality, signaturesOf(printed)]).toEqual([
        'price > 0::numeric',
        [],
        // The cast of the constant 0 to numeric is a call of the function `numeric(integer)`
        [
          'pg_catalog."numeric"(integer)',
          'pg_catalog.>(numeric,numeric)',
          'pg_catalog."numeric"',
          'pg_catalog.bool',
          'pg_catalog.int4'
        ]
      ]);
    });

    test('prints a function in public with its schema, and names it among the references', async () => {
      const printed = printedOf(await tableNamed('w'), 'w_positive');

      expect([printed.check, signaturesOf(printed)]).toEqual([
        'public.positive(v)',
        ['public.positive(integer)', 'pg_catalog.bool', 'pg_catalog.int4']
      ]);
    });

    test('prints a reference to the whole row as the table’s own name, which a count must alias', async () => {
      const printed = printedOf(await tableNamed('w'), 'w_whole');

      // The row type of the table is the one reference
      expect([printed.check, signaturesOf(printed)]).toEqual(['w.* IS NOT NULL', ['public.w']]);
    });

    test('prints the equality of an integer key column that points at a bigint key as =(bigint,integer)', async () => {
      const printed = printedOf(await tableNamed('from_int'), 'from_int_fk');

      // `conpfeqop` is "PK = FK": the referenced bigint on the left, the referencing integer on
      // the right
      expect([printed.check, printed.equality, signaturesOf(printed)]).toEqual([
        null,
        [{ referenced: 'bigint', referencing: 'integer', operator: PG_EQUALS }],
        ['pg_catalog.=(bigint,integer)']
      ]);
    });

    test('prints the equality of a varchar(10) column that points at a text key as =(text,text), with no typmod', async () => {
      const printed = printedOf(await tableNamed('from_varchar'), 'from_varchar_fk');

      expect([printed.equality, signaturesOf(printed)]).toEqual([
        [{ referenced: 'text', referencing: 'text', operator: PG_EQUALS }],
        ['pg_catalog.=(text,text)']
      ]);
    });

    test('prints the equality of a domain over integer as the integer it is over', async () => {
      const printed = printedOf(await tableNamed('from_domain'), 'from_domain_fk');

      expect([printed.equality, signaturesOf(printed)]).toEqual([
        [{ referenced: 'integer', referencing: 'integer', operator: PG_EQUALS }],
        ['pg_catalog.=(integer,integer)']
      ]);
    });

    test('prints no type for the sides of an enum column’s equality, a pseudo-type, and names the operator', async () => {
      const printed = printedOf(await tableNamed('from_enum'), 'from_enum_fk');

      expect([printed.equality, signaturesOf(printed)]).toEqual([
        [{ referenced: null, referencing: null, operator: PG_EQUALS }],
        ['pg_catalog.=(anyenum,anyenum)']
      ]);
    });

    test('prints no type for the sides of an array column’s equality, a pseudo-type, and names the operator', async () => {
      const printed = printedOf(await tableNamed('from_list'), 'from_list_fk');

      expect([printed.equality, signaturesOf(printed)]).toEqual([
        [{ referenced: null, referencing: null, operator: PG_EQUALS }],
        ['pg_catalog.=(anyarray,anyarray)']
      ]);
    });

    test('prints a type outside pg_catalog with its schema, and names the operator by it', async () => {
      const printed = printedOf(await tableNamed('from_name'), 'from_name_fk');

      expect([printed.equality, signaturesOf(printed)]).toEqual([
        [
          {
            referenced: 'ext.citext',
            referencing: 'ext.citext',
            operator: { schema: 'ext', name: '=' }
          }
        ],
        ['ext.=(ext.citext,ext.citext)']
      ]);
    });

    test('prints the equality of each column of a composite key in key order, whatever the types sort as', async () => {
      const printed = printedOf(await tableNamed('from_trio'), 'from_trio_fk');

      // The keys are a integer, b smallint and c bigint; the columns x smallint, y bigint and z
      // integer point at them in that order. The key's types by position (integer, smallint,
      // bigint) and the columns' (smallint, bigint, integer) both sort otherwise by name, so an
      // order by anything but position fails here. The references are sorted by signature
      expect([printed.equality, signaturesOf(printed)]).toEqual([
        [
          { referenced: 'integer', referencing: 'smallint', operator: PG_EQUALS },
          { referenced: 'smallint', referencing: 'bigint', operator: PG_EQUALS },
          { referenced: 'bigint', referencing: 'integer', operator: PG_EQUALS }
        ],
        [
          'pg_catalog.=(bigint,integer)',
          'pg_catalog.=(integer,smallint)',
          'pg_catalog.=(smallint,bigint)'
        ]
      ]);
    });

    test('prints no check, no equality and no reference for a primary key', async () => {
      const table = await tableNamed('from_int');

      expect(printedOf(table, 'from_int_pkey')).toEqual({
        check: null,
        equality: [],
        references: []
      });
    });

    test('reads the check of a partitioned table and of its partitions, and the key of a partition, as of any other table', async () => {
      // The partition holds its parent's check as its own row, and the one of its own
      const printed = await printedInEach([
        ['events', 'events_amount_check'],
        ['events_1', 'events_amount_check'],
        ['events_1', 'events_1_own_check'],
        ['events_2', 'events_2_fk']
      ]);

      expect([
        printed[0]?.check,
        printed[1]?.check,
        printed[2]?.check,
        printed[3]?.equality
      ]).toEqual([
        'amount > 0::numeric',
        'amount > 0::numeric',
        'amount < 1000::numeric',
        [{ referenced: 'bigint', referencing: 'integer', operator: PG_EQUALS }]
      ]);
    });

    test('reads the check of an INHERITS parent and of its child, and the child’s own key, as of any other table', async () => {
      const printed = await printedInEach([
        ['parent_t', 'parent_v_check'],
        ['child_t', 'parent_v_check'],
        ['child_t', 'child_fk']
      ]);

      expect([printed[0]?.check, printed[1]?.check, printed[2]?.equality]).toEqual([
        'v > 0',
        'v > 0',
        [{ referenced: 'bigint', referencing: 'integer', operator: PG_EQUALS }]
      ]);
    });
  },
  { versions: 'every' }
);
