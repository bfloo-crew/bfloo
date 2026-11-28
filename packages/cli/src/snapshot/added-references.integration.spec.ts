// `addedReferences` on snapshots of a real database read before and after a change, on PostgreSQL
// 15 to 18: what a review calls added is what the change names anew, never what PostgreSQL rebuilt
// under the same names (as of 2026-11-28)

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import { addedReferences } from './added-references.ts';
import { FOREIGN, referencesIn, say } from './references.fixtures.ts';

// The table the changes act on: a foreign key, a column of an extension's type and a default that
// calls a function of `auth`, so each kind of change has a reference to move or keep
const PROFILES = `
  CREATE TABLE public.profiles (
    id int PRIMARY KEY, user_id int, handle extensions.citext, tag int DEFAULT auth.uid(),
    CONSTRAINT profiles_user_fkey FOREIGN KEY (user_id) REFERENCES auth.users (id)
  );
`;

// The references the change adds, said as lines, on a fresh database made with `setup` and
// `FOREIGN`: read before the change, which runs on the same database, then read after it
async function addedBy(change: string, setup: string = PROFILES): Promise<string[]> {
  const { connection, sql } = await freshDatabase();
  await sql.query(FOREIGN + setup);
  const base = await referencesIn(connection);

  await sql.query(change);
  const head = await referencesIn(connection);

  return addedReferences(base, head).map(say);
}

describePostgres(
  'the references a change adds',
  () => {
    describe('what is added', () => {
      test('a renamed table: every reference of it, as the referrer is a new name', async () => {
        const added = await addedBy('ALTER TABLE public.profiles RENAME TO people');

        expect(added).toEqual([
          'default public.people (tag) -> auth: uid()',
          'foreign_key public.people (user_id) profiles_user_fkey -> auth: users / id',
          'column_type public.people (handle) -> extensions: citext'
        ]);
      });

      test('a renamed column: the references of that column', async () => {
        const added = await addedBy(
          'ALTER TABLE public.profiles RENAME COLUMN user_id TO author_id'
        );

        expect(added).toEqual([
          'foreign_key public.profiles (author_id) profiles_user_fkey -> auth: users / id'
        ]);
      });

      test('a renamed constraint: its reference', async () => {
        const added = await addedBy(
          'ALTER TABLE public.profiles RENAME CONSTRAINT profiles_user_fkey TO profiles_author_fkey'
        );

        expect(added).toEqual([
          'foreign_key public.profiles (user_id) profiles_author_fkey -> auth: users / id'
        ]);
      });

      test('a new column of an extension’s type: only that column’s reference', async () => {
        const added = await addedBy(
          'ALTER TABLE public.profiles ADD COLUMN email extensions.citext'
        );

        expect(added).toEqual(['column_type public.profiles (email) -> extensions: citext']);
      });

      test('a partition attached to a parent of another schema', async () => {
        const added = await addedBy(
          'ALTER TABLE auth.events ATTACH PARTITION public.events_1 FOR VALUES FROM (0) TO (10)',
          'CREATE TABLE public.events_1 (id int CHECK (id >= 0 AND id < 10))'
        );

        expect(added).toEqual(['partition public.events_1 -> auth: events']);
      });
    });

    describe('what is not added, as the names are the same', () => {
      test('a foreign key PostgreSQL rebuilds as a column type changes', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(FOREIGN + PROFILES);
        const oidOf = async () =>
          (
            await sql.query<{ oid: string }>(
              "SELECT oid::text FROM pg_constraint WHERE conname = 'profiles_user_fkey'"
            )
          ).rows[0]?.oid;
        const base = await referencesIn(connection);
        const before = await oidOf();

        await sql.query('ALTER TABLE public.profiles ALTER COLUMN user_id TYPE bigint');
        const head = await referencesIn(connection);

        expect({ rebuilt: before !== (await oidOf()), added: addedReferences(base, head) }).toEqual(
          {
            rebuilt: true,
            added: []
          }
        );
      });

      test('a key dropped and added again under its name', async () => {
        const added = await addedBy(`ALTER TABLE public.profiles DROP CONSTRAINT profiles_user_fkey;
          ALTER TABLE public.profiles ADD CONSTRAINT profiles_user_fkey
            FOREIGN KEY (user_id) REFERENCES auth.users (id)`);

        expect(added).toEqual([]);
      });

      test('a target function dropped and made again', async () => {
        const added = await addedBy(`ALTER TABLE public.profiles ALTER COLUMN tag DROP DEFAULT;
          DROP FUNCTION auth.uid();
          CREATE FUNCTION auth.uid() RETURNS int LANGUAGE sql AS 'SELECT 2';
          ALTER TABLE public.profiles ALTER COLUMN tag SET DEFAULT auth.uid()`);

        expect(added).toEqual([]);
      });

      test('a key made again over other columns of its target: a new reference', async () => {
        const added = await addedBy(`ALTER TABLE public.profiles ADD COLUMN tenant int;
          ALTER TABLE public.profiles DROP CONSTRAINT profiles_user_fkey;
          ALTER TABLE public.profiles ADD CONSTRAINT profiles_user_fkey
            FOREIGN KEY (user_id, tenant) REFERENCES auth.users (id, tenant_id)`);

        expect(added).toEqual([
          'foreign_key public.profiles (user_id, tenant) profiles_user_fkey -> auth: users / (id, tenant_id)'
        ]);
      });

      test('a partition detached and attached again', async () => {
        const added = await addedBy(
          `ALTER TABLE auth.events DETACH PARTITION public.events_1;
          ALTER TABLE auth.events ATTACH PARTITION public.events_1 FOR VALUES FROM (0) TO (10)`,
          'CREATE TABLE public.events_1 PARTITION OF auth.events FOR VALUES FROM (0) TO (10)'
        );

        expect(added).toEqual([]);
      });

      test('a change that touches no reference', async () => {
        const added = await addedBy('ALTER TABLE public.profiles ADD COLUMN note text');

        expect(added).toEqual([]);
      });
    });
  },
  { versions: 'every' }
);
