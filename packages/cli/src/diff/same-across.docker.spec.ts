// A column's default compared across two fresh PostgreSQL clusters of one major (as of 2026-12-10):
// the clusters hold no object in common, so the first object a person makes has one oid in both.
// Only `a_seq` on one and only `b_seq` on the other have the same oid, and a default that calls
// each is drift (the spec holds the oids equal first); a serial column on both sides, made after
// objects that give its sequence another oid on one, and an enum default whose type has another
// oid on one, are none (the spec holds the oids apart first). Each test removes the containers it
// started.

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
  const found = await startThrowaway(dockerShell(), PINNED_IMAGE);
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
