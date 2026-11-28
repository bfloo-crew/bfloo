// Test only: what the references' specs (`references.integration.spec.ts`,
// `added-references.integration.spec.ts`) share: the objects of the schemas they do not compare,
// and a reference said as one line

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import type { DatabaseConnection } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { readSnapshot } from './read.ts';
import type { SnapshotReference } from './types.ts';

/**
 * The objects of the schemas a test does not compare, which the tests' tables refer to: `auth`,
 * made by hand, with a table, a type of each kind, a domain, a domain over an array, five
 * functions (`double` twice, for two argument types, and `pick`, which takes a type of `auth`), a
 * sequence, a collation, a text search configuration, a partitioned table and a plain table; and
 * `extensions`, which citext and pg_trgm are installed into, as Supabase puts its extensions
 * there. The image's contrib extensions are there on 15 to 18, so no case is skipped (a missing
 * one fails the `CREATE EXTENSION` here, saying which).
 */
export const FOREIGN = `
  CREATE SCHEMA auth;
  CREATE SCHEMA extensions;
  CREATE EXTENSION citext SCHEMA extensions;
  CREATE EXTENSION pg_trgm SCHEMA extensions;
  CREATE TABLE auth.users (id int PRIMARY KEY, tenant_id int, UNIQUE (id, tenant_id));
  CREATE TYPE auth.role AS ENUM ('member', 'admin');
  CREATE TYPE auth.pair AS (x int, y int);
  CREATE TYPE auth.span AS RANGE (subtype = int);
  CREATE DOMAIN auth.slug AS text;
  CREATE DOMAIN auth.ints AS int[];
  CREATE FUNCTION auth.uid() RETURNS int LANGUAGE sql AS 'SELECT 1';
  CREATE FUNCTION auth.double(int) RETURNS int LANGUAGE sql IMMUTABLE AS 'SELECT $1 * 2';
  CREATE FUNCTION auth.double(bigint) RETURNS bigint LANGUAGE sql IMMUTABLE AS 'SELECT $1 * 2';
  CREATE FUNCTION auth.pick(auth.slug, int) RETURNS int LANGUAGE sql IMMUTABLE AS 'SELECT $2';
  CREATE TEXT SEARCH CONFIGURATION auth.words (COPY = pg_catalog.simple);
  CREATE FUNCTION auth.is_slug(text) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT true';
  CREATE SEQUENCE auth.counter;
  CREATE COLLATION auth.fold (provider = libc, locale = 'C');
  CREATE TABLE auth.events (id int) PARTITION BY RANGE (id);
  CREATE TABLE auth.base (id int);
`;

/**
 * A reference as one line a test compares: the kind, the referrer (its table, its columns in
 * brackets, its constraint or index name), an arrow and the target (its schema, then its parts).
 *
 * @param reference - The reference.
 * @returns The line.
 */
export function say({ kind, referrer, target }: SnapshotReference): string {
  const columns = referrer.columns.length === 0 ? '' : ` (${referrer.columns.join(', ')})`;
  const name = referrer.name === null ? '' : ` ${referrer.name}`;
  return `${kind} ${referrer.schema}.${referrer.table}${columns}${name} -> ${target.schema}: ${target.name.join(' / ')}`;
}

/**
 * The names the references cover, as the identity PostgreSQL gives an object with its schema
 * (`schema.name`, `schema.table.column`): each target as its schema and parts joined by dots, and,
 * for a foreign key's target of several columns (`(id, tenant_id)`), the table and each column too.
 * Each is also there with a comma not followed by a space, as PostgreSQL writes the argument
 * types of a function and of an operator, which a reference writes with one. The specs hold every
 * dependency record into a schema not compared to this set.
 *
 * @param references - The references of a snapshot.
 * @returns The names covered.
 */
export function coveredBy(references: readonly SnapshotReference[]): Set<string> {
  const covered = new Set<string>();
  for (const { target } of references) {
    const name = `${target.schema}.${target.name.join('.')}`;
    covered.add(name);
    covered.add(name.replaceAll(', ', ','));
    const table = target.name[0];
    const last = target.name[target.name.length - 1];
    if (table !== undefined && last !== undefined && last.startsWith('(')) {
      covered.add(`${target.schema}.${table}`);
      for (const column of last.slice(1, -1).split(', ')) {
        covered.add(`${target.schema}.${table}.${column}`);
      }
    }
  }
  return covered;
}

/**
 * The references of a test's database in the schemas given, or the test fails with why not.
 *
 * @param connection - The test's database.
 * @param compared - The schemas to read; `public` alone when left out.
 * @returns The references.
 */
export async function referencesIn(
  connection: DatabaseConnection,
  compared: string[] = ['public']
): Promise<SnapshotReference[]> {
  const read = await readSnapshot(settingsOf(connection), compared);
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot.references;
}
