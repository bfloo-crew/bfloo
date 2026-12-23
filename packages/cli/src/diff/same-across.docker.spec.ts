// A column's default, a check, a foreign key, an index and a partition key compared across two
// fresh PostgreSQL clusters of one major (as of 2026-12-10): the clusters hold no object in
// common, so the first object a person makes has one oid in both. Only `a_seq` on one and only
// `b_seq` on the other have the same oid, and a default that calls each is drift (the spec holds
// the oids equal first), as is a check, a foreign key, an index or a partition key that refers to
// one and to the other; a serial column on both sides, made after objects that give its sequence
// another oid on one, an enum default whose type has another oid on one, and a check, a foreign
// key, an index or a partition key that refers to one object that has another oid on one, are
// none (the spec holds the oids apart first). Each test removes the containers it started.

import { describe, expect, test } from 'bun:test';
import { Client } from 'pg';

import { describePostgres } from '@bfloo/test-harness';

import { type StartedThrowaway, startThrowaway } from '../pipeline/throwaway.ts';
import { readSnapshot } from '../snapshot/read.ts';
import { dockerShell, PINNED_IMAGE } from '../test/docker.fixtures.ts';
import { changesAcross } from './across.fixtures.ts';

// The time a test that starts two containers may take
const START = 180_000;

// What a spec sets on each of two clusters: the SQL that makes its objects, and the query for the
// oid of the object it compares the ids of
interface Cluster {
  /** The SQL that makes the cluster's objects. */
  sql: string;
  /** A query that answers one row with one column, an object's oid. */
  oid: string;
}

// Starts a throwaway cluster that is expected to start
async function started(): Promise<StartedThrowaway> {
  const found = await startThrowaway(dockerShell(), PINNED_IMAGE, START, undefined);
  if ('problem' in found) {
    throw new Error(`The cluster did not start: ${JSON.stringify(found.problem.what)}`);
  }
  return found;
}

// Runs SQL on a cluster, which may hold several statements
async function runOn(cluster: StartedThrowaway, sql: string): Promise<void> {
  const client = new Client({ connectionString: cluster.url });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

// The oid a query of one row and one column answers on a cluster, or the spec fails
async function oidOn(cluster: StartedThrowaway, query: string): Promise<number> {
  const client = new Client({ connectionString: cluster.url });
  await client.connect();
  try {
    const answered = await client.query<unknown[]>({ text: query, rowMode: 'array' });
    const [row] = answered.rows;
    if (row === undefined) throw new Error(`The query answered no row: ${query}`);
    return Number(row[0]);
  } finally {
    await client.end();
  }
}

// The changes between the replay's cluster and the target's, each made with its own SQL, with the
// oid each holds for the object it names, then both clusters removed
async function between(replay: Cluster, target: Cluster) {
  const first = await started();
  const second = await started();
  try {
    await runOn(first, replay.sql);
    await runOn(second, target.sql);
    const oids = [await oidOn(first, replay.oid), await oidOn(second, target.oid)];
    const before = await readSnapshot(first.settings, ['public']);
    const after = await readSnapshot(second.settings, ['public']);
    if ('problem' in before || 'problem' in after) {
      throw new Error('A snapshot could not be read.');
    }
    return { oids, changes: changesAcross(before.snapshot, after.snapshot) };
  } finally {
    await first.remove();
    await second.remove();
  }
}

describePostgres('a default across two fresh clusters', () => {
  describe('a sequence', () => {
    test(
      'of another name is drift though both have the oid of the other',
      async () => {
        const one = {
          sql: "CREATE SEQUENCE a_seq; CREATE TABLE t (id bigint DEFAULT nextval('a_seq'))",
          oid: "SELECT 'a_seq'::regclass::oid::int"
        };
        const other = {
          sql: "CREATE SEQUENCE b_seq; CREATE TABLE t (id bigint DEFAULT nextval('b_seq'))",
          oid: "SELECT 'b_seq'::regclass::oid::int"
        };

        const { oids, changes } = await between(one, other);

        expect(oids[0]).toBe(oids[1]);
        expect(changes).toMatchObject([
          {
            type: 'column-changed',
            column: { name: 'id' },
            fields: {
              default: {
                before: "nextval('public.a_seq'::regclass)",
                after: "nextval('public.b_seq'::regclass)"
              }
            }
          }
        ]);
      },
      START
    );

    test(
      'of a serial column on both sides is none, though the sequences have other oids',
      async () => {
        const one = {
          sql: 'CREATE TABLE t (id serial)',
          oid: "SELECT 't_id_seq'::regclass::oid::int"
        };
        const other = {
          sql: 'CREATE SEQUENCE shift_a; CREATE SEQUENCE shift_b; CREATE TABLE t (id serial)',
          oid: "SELECT 't_id_seq'::regclass::oid::int"
        };

        const { oids, changes } = await between(one, other);

        expect(oids[0]).not.toBe(oids[1]);
        expect(changes).toEqual([]);
      },
      START
    );
  });

  // The constraints and indexes below are compared by what they refer to, never by an oid: the
  // first object a person makes has one oid in both clusters, so a check that calls `a_fn` on one
  // and `b_fn` on the other holds the same function id twice, and a table another objects were made
  // before has another oid in each
  describe('a constraint and an index', () => {
    // A function that stands for the first object of a cluster, in the name given
    const fn = (name: string) =>
      `CREATE FUNCTION ${name}(int) RETURNS bool LANGUAGE sql IMMUTABLE AS 'SELECT true'`;
    const fnOid = (name: string) => `SELECT '${name}(int)'::regprocedure::oid::int`;
    // Two sequences that give everything made after them another oid
    const SHIFT = 'CREATE SEQUENCE shift_a; CREATE SEQUENCE shift_b;';

    test(
      'a check that calls a function of another name is drift though both have the oid of the other',
      async () => {
        const on = (name: string) => ({
          sql: `${fn(name)}; CREATE TABLE t (x int, CONSTRAINT ck CHECK (${name}(x)))`,
          oid: fnOid(name)
        });

        const { oids, changes } = await between(on('a_fn'), on('b_fn'));

        expect(oids[0]).toBe(oids[1]);
        expect(changes).toMatchObject([{ type: 'constraint-changed', fields: ['definition'] }]);
      },
      START
    );

    test(
      'a check that calls one function, which has another oid in each, is none',
      async () => {
        const made = `${fn('a_fn')}; CREATE TABLE t (x int, CONSTRAINT ck CHECK (a_fn(x)))`;

        const { oids, changes } = await between(
          { sql: made, oid: fnOid('a_fn') },
          { sql: `${SHIFT} ${made}`, oid: fnOid('a_fn') }
        );

        expect(oids[0]).not.toBe(oids[1]);
        expect(changes).toEqual([]);
      },
      START
    );

    test(
      'a foreign key to a table of another name is drift though both have the oid of the other',
      async () => {
        const on = (owners: string) => ({
          sql: `CREATE TABLE ${owners} (id int PRIMARY KEY);
            CREATE TABLE t (o int, CONSTRAINT fk FOREIGN KEY (o) REFERENCES ${owners} (id))`,
          oid: `SELECT '${owners}'::regclass::oid::int`
        });

        const { oids, changes } = await between(on('a_owners'), on('b_owners'));

        // The two tables of another name are a removal and an addition of their own
        expect(oids[0]).toBe(oids[1]);
        expect(changes.map((change) => change.type)).toEqual([
          'table-removed',
          'table-added',
          'constraint-changed'
        ]);
        expect(changes.at(-1)).toMatchObject({ fields: ['definition'] });
      },
      START
    );

    test(
      'a foreign key to one table, which has another oid in each, is none',
      async () => {
        const made = `CREATE TABLE owners (id int PRIMARY KEY);
          CREATE TABLE t (o int, CONSTRAINT fk FOREIGN KEY (o) REFERENCES owners (id))`;
        const oid = "SELECT 'owners'::regclass::oid::int";

        const { oids, changes } = await between(
          { sql: made, oid },
          { sql: `${SHIFT} ${made}`, oid }
        );

        expect(oids[0]).not.toBe(oids[1]);
        expect(changes).toEqual([]);
      },
      START
    );

    test(
      'an index on a function of another name is drift though both have the oid of the other',
      async () => {
        const on = (name: string) => ({
          sql: `CREATE FUNCTION ${name}(int) RETURNS int LANGUAGE sql IMMUTABLE AS 'SELECT 1';
            CREATE TABLE t (x int); CREATE INDEX i ON t (${name}(x))`,
          oid: fnOid(name)
        });

        const { oids, changes } = await between(on('a_fn'), on('b_fn'));

        expect(oids[0]).toBe(oids[1]);
        expect(changes).toMatchObject([{ type: 'index-changed', fields: ['definition'] }]);
      },
      START
    );

    test(
      'an expression index and a partial index on one function, which has another oid in each, is none',
      async () => {
        const made = `CREATE FUNCTION a_fn(int) RETURNS int LANGUAGE sql IMMUTABLE AS 'SELECT 1';
          CREATE TABLE t (x int); CREATE INDEX i ON t (a_fn(x)); CREATE INDEX j ON t (x) WHERE a_fn(x) > 0`;

        const { oids, changes } = await between(
          { sql: made, oid: fnOid('a_fn') },
          { sql: `${SHIFT} ${made}`, oid: fnOid('a_fn') }
        );

        expect(oids[0]).not.toBe(oids[1]);
        expect(changes).toEqual([]);
      },
      START
    );

    test(
      'an index whose operator class option differs is drift though both print it the same way',
      async () => {
        const on = (siglen: number) => ({
          sql: `CREATE EXTENSION pg_trgm; CREATE TABLE t (n text);
            CREATE INDEX i ON t USING gist (n gist_trgm_ops (siglen = ${siglen}))`,
          oid: 'SELECT 1'
        });

        const { changes } = await between(on(64), on(32));

        expect(changes).toMatchObject([{ type: 'index-changed', fields: ['definition'] }]);
      },
      START
    );
  });

  // The key of a partitioned table is compared by what its operator classes, its collations and its
  // expressions refer to, never by an oid: the first object a person makes has one oid in both
  // clusters, so a key over `a_ops` on one and `b_ops` on the other holds the same class id twice
  describe('a partition key', () => {
    test(
      'over an operator class of another name is drift though both have the oid of the other',
      async () => {
        const on = (name: string) => ({
          sql: `CREATE OPERATOR CLASS ${name} FOR TYPE int4 USING btree AS
              OPERATOR 1 <, OPERATOR 2 <=, OPERATOR 3 =, OPERATOR 4 >=, OPERATOR 5 >,
              FUNCTION 1 btint4cmp(int4, int4);
            CREATE TABLE t (x int) PARTITION BY RANGE (x ${name})`,
          oid: `SELECT oid::int FROM pg_opclass WHERE opcname = '${name}'`
        });

        const { oids, changes } = await between(on('a_ops'), on('b_ops'));

        expect(oids[0]).toBe(oids[1]);
        expect(changes).toMatchObject([
          {
            type: 'partition-key-changed',
            partitionKey: { before: 'RANGE (x public.a_ops)', after: 'RANGE (x public.b_ops)' }
          }
        ]);
      },
      START
    );

    test(
      'over a collation of another name is drift though both have the oid of the other',
      async () => {
        const on = (name: string) => ({
          sql: `CREATE COLLATION ${name} FROM "C";
            CREATE TABLE t (n text) PARTITION BY RANGE (n COLLATE ${name})`,
          oid: `SELECT oid::int FROM pg_collation WHERE collname = '${name}'`
        });

        const { oids, changes } = await between(on('a_coll'), on('b_coll'));

        expect(oids[0]).toBe(oids[1]);
        expect(changes).toMatchObject([
          {
            type: 'partition-key-changed',
            partitionKey: {
              before: 'RANGE (n COLLATE public.a_coll)',
              after: 'RANGE (n COLLATE public.b_coll)'
            }
          }
        ]);
      },
      START
    );

    test(
      'over one collation, which has another oid in each, is none',
      async () => {
        const made = `CREATE COLLATION a_coll FROM "C";
          CREATE TABLE t (n text) PARTITION BY RANGE (n COLLATE a_coll)`;
        const oid = "SELECT oid::int FROM pg_collation WHERE collname = 'a_coll'";

        const { oids, changes } = await between(
          { sql: made, oid },
          { sql: `CREATE SEQUENCE shift_a; CREATE SEQUENCE shift_b; ${made}`, oid }
        );

        expect(oids[0]).not.toBe(oids[1]);
        expect(changes).toEqual([]);
      },
      START
    );

    test(
      'over a function of another name is drift though both have the oid of the other',
      async () => {
        const on = (name: string) => ({
          sql: `CREATE FUNCTION ${name}(int) RETURNS int LANGUAGE sql IMMUTABLE AS 'SELECT $1 + 1';
            CREATE TABLE t (x int) PARTITION BY RANGE (${name}(x))`,
          oid: `SELECT '${name}(int)'::regprocedure::oid::int`
        });

        const { oids, changes } = await between(on('a_fn'), on('b_fn'));

        expect(oids[0]).toBe(oids[1]);
        expect(changes).toMatchObject([
          {
            type: 'partition-key-changed',
            partitionKey: { before: 'RANGE (public.a_fn(x))', after: 'RANGE (public.b_fn(x))' }
          }
        ]);
      },
      START
    );

    test(
      'over one function, which has another oid in each, is none',
      async () => {
        const made = `CREATE FUNCTION a_fn(int) RETURNS int LANGUAGE sql IMMUTABLE AS 'SELECT $1 + 1';
          CREATE TABLE t (x int) PARTITION BY RANGE (a_fn(x))`;
        const oid = "SELECT 'a_fn(int)'::regprocedure::oid::int";

        const { oids, changes } = await between(
          { sql: made, oid },
          { sql: `CREATE SEQUENCE shift_a; CREATE SEQUENCE shift_b; ${made}`, oid }
        );

        expect(oids[0]).not.toBe(oids[1]);
        expect(changes).toEqual([]);
      },
      START
    );
  });

  test(
    'a typed row of a type that one cluster dropped an attribute of is none',
    async () => {
      // The first cluster made `pair` whole, as a replay does; the second made it with a third
      // attribute and dropped it, as production may have, so its row holds a place for it
      const made = (type: string) => ({
        sql: `${type} CREATE TABLE t (id int, p pair DEFAULT ROW(1, 'x')::pair)`,
        oid: "SELECT 'pair'::regtype::oid::int"
      });

      const { changes } = await between(
        made('CREATE TYPE pair AS (a int, b text);'),
        made('CREATE TYPE pair AS (zz int, a int, b text); ALTER TYPE pair DROP ATTRIBUTE zz;')
      );

      expect(changes).toEqual([]);
    },
    START
  );

  test(
    'an enum default whose type has another oid in each is none',
    async () => {
      const made = "CREATE TYPE mood AS ENUM ('ok', 'sad'); CREATE TABLE t (m mood DEFAULT 'ok')";
      const one = { sql: made, oid: "SELECT 'mood'::regtype::oid::int" };
      const other = {
        sql: `CREATE SEQUENCE shift_a; CREATE SEQUENCE shift_b; ${made}`,
        oid: "SELECT 'mood'::regtype::oid::int"
      };

      const { oids, changes } = await between(one, other);

      expect(oids[0]).not.toBe(oids[1]);
      expect(changes).toEqual([]);
    },
    START
  );
});
