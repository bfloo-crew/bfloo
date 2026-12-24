// `mayBeSent` over the prints a server makes, on every PostgreSQL major (as of 2026-12-24): checks
// and keys of the kinds projects write, made in a database, read as the replay's snapshot reads
// them, each print given with what its own stored tree refers to. Every one is let through, so no
// count is lost to a print the reader does not know

import { expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import type { PrintedReference } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { mayBeSent } from './printed-text.ts';

// What the checks below refer to outside `pg_catalog`, and the table they are written over
const SETUP = `CREATE SCHEMA app;
  CREATE TYPE app.mood AS ENUM ('a', 'b');
  CREATE DOMAIN app."Dom T" AS text;
  CREATE COLLATION app.c FROM "C";
  CREATE TYPE app.pair AS (x int, y app.mood);
  CREATE FUNCTION app.f(app.mood) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT true';
  CREATE FUNCTION app."Mixed Name"(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT $1';
  CREATE FUNCTION app.plus(int, int) RETURNS int LANGUAGE sql IMMUTABLE AS 'SELECT 1';
  CREATE OPERATOR app.### (LEFTARG = int, RIGHTARG = int, FUNCTION = app.plus);
  CREATE EXTENSION citext SCHEMA app;
  CREATE TABLE app.t (
    m app.mood, ms app.mood[], d app."Dom T", p app.pair, n int, num numeric, s text, ci app.citext,
    c char(3), b bit(3), vb varbit(4), j jsonb, x xml, ts timestamptz, iv interval, "odd (n;" int,
    operator text
  );`;

// Checks of the kinds projects write, on every major the CLI knows
const CHECKS = [
  "m = 'a'",
  "m IN ('a', 'b')",
  "ms <> '{a}'",
  "ARRAY[m]::app.mood[] <> '{}'",
  's::app.mood[] IS NOT NULL',
  's::app."Dom T"[] IS NOT NULL',
  "operator IN ('=', '<') AND operator::text <> '' AND n OPERATOR(app.###) 1 > 0",
  "d <> 'x'",
  's::app."Dom T" <> \'x\'',
  "(p).y = 'a' AND (p).x > 0",
  "p = ROW(1, 'a')::app.pair",
  'app.f(m)',
  `app."Mixed Name"(s) <> ''`,
  'n OPERATOR(app.###) 1 > 0',
  "s COLLATE app.c > 'a'",
  `s COLLATE "C" > 'a'`,
  "s::app.mood = 'a'",
  "ci = 'x' AND ci::text <> 'y'",
  's::numeric(10,2) > 0',
  'num::numeric(5,-2) > 0',
  "c = 'abc'",
  "b = B'101' AND vb::varbit(2) = B'10'",
  "n::text || E'a\\\\b' <> ''",
  "coalesce(m, 'a') = 'a'",
  "CASE m WHEN 'a' THEN 1 ELSE 0 END = 1",
  'CASE WHEN n > 0 THEN s IS NOT NULL ELSE true END',
  "s SIMILAR TO 'a%' OR s LIKE 'a%' ESCAPE '!' OR s ILIKE 'b%' OR s ~* '^[a-z]+$'",
  'n BETWEEN SYMMETRIC 1 AND 2',
  "ts + interval '1 day' > ts AND date '2020-01-01' < ts",
  "ts AT TIME ZONE 'UTC' > '2020-01-01'",
  "iv::interval day to second(3) > '1 day'",
  "ts::timestamptz(3) = ts AND extract(epoch FROM ts) > 0 AND date_trunc('day', ts) < ts",
  "n = ANY ('{1,2}'::int[]) AND n <> ALL (ARRAY[3, 4])",
  "s IS DISTINCT FROM 'a' AND nullif(s, '') IS NOT NULL",
  "trim(both 'x' from s) <> '' AND position('a' in s) > 0",
  "trim(both (s || 'x') from s) <> '' AND num_nonnulls(VARIADIC s::text[]) = 1",
  "xmlserialize(content s::xml AS text) <> '' AND xmlparse(document (s || 'x')) IS NOT NULL",
  "overlay(s placing 'x' from 1 for 2) <> '' AND substring(s from 1 for 2) <> ''",
  's IS NORMALIZED AND normalize(s, NFC) = s',
  '(ts, ts) OVERLAPS (ts, ts)',
  'greatest(n, 1) > 0 AND least(n, 1) < 2',
  "upper(s) = s AND s ^@ 'a' AND \"left\"(s, 2) <> 'ab' AND char_length(s) <= 20",
  "s <> 'é ; -- /*' AND s <> U&'\\00e9'",
  'int4range(1, n) @> 5',
  "j ? 'k' AND j ->> 'k' <> '' AND j @> '{\"a\": 1}' AND jsonb_typeof(j) = 'object'",
  '"odd (n;" > 0',
  'num_nonnulls(n, s) = 1',
  "x IS DOCUMENT AND xmlexists('//a' PASSING x)",
  'xmlelement(name foo, xmlattributes(s AS "href"), s) IS NOT NULL',
  'xmlforest(s AS a, n AS "B c") IS NOT NULL AND xmlconcat(x, x) IS NOT NULL',
  "xmlpi(name php, s) IS NOT NULL AND xmlroot(x, version '1.0', standalone yes) IS NOT NULL",
  "xmlserialize(content x AS text) <> '' AND xmlparse(document s) IS NOT NULL"
];

// Checks in syntax a major brought: from PostgreSQL 16 the predicate and two constructors of JSON,
// from 17 its functions
const NEWER_CHECKS: readonly (readonly [major: number, check: string])[] = [
  [16, 's IS JSON OBJECT WITH UNIQUE KEYS'],
  [16, "json_object('k': n RETURNING json) IS NOT NULL"],
  [16, 'json_array(n, s RETURNING json) IS NOT NULL'],
  [17, "json_exists(j, '$.k')"],
  [17, "json_value(j, '$.k' RETURNING numeric(10,2)) > 1"],
  [17, "json_value(j, '$.k' RETURNING app.\"Dom T\" DEFAULT 'x' ON EMPTY) <> 'y'"],
  [17, "json_value(j, '$.k' RETURNING int DEFAULT (1 + 2) ON EMPTY) > 0"],
  [17, "json_query(j, '$.k' RETURNING jsonb) IS NOT NULL"],
  [17, 'json_scalar(n) IS NOT NULL AND json(s) IS NOT NULL'],
  [17, "json_serialize(j RETURNING varchar(20)) <> ''"]
];

// Unique keys with an expression, each with its condition or none
const KEYS = [
  'CREATE UNIQUE INDEX k1 ON app.t (lower(s), (n + 1))',
  "CREATE UNIQUE INDEX k2 ON app.t (n) WHERE m = 'a' AND s IS NOT NULL",
  'CREATE UNIQUE INDEX k3 ON app.t ((j ->> \'k\'), (s::app."Dom T")) WHERE (n OPERATOR(app.###) 1) > 0',
  'CREATE UNIQUE INDEX k4 ON app.t (coalesce(s, \'\'), (app."Mixed Name"(s)) COLLATE app.c)'
];

// One print of the table, with what its stored tree refers to
interface Print {
  text: string;
  references: readonly PrintedReference[];
}

// Makes the table with every check the server's major knows and every key, and gives each print
// the snapshot read of them, or fails the test with why it could not
async function printsOfEvery(): Promise<{ made: number; prints: Print[] }> {
  // 1. The table, a check for each expression the major takes, and the keys
  const { connection, sql } = await freshDatabase();
  await sql.query(SETUP);
  const { rows } = await sql.query<{ major: number }>(
    "SELECT current_setting('server_version_num')::int / 10000 AS major"
  );
  const major = rows[0]?.major ?? 0;
  const checks = [
    ...CHECKS,
    ...NEWER_CHECKS.filter(([from]) => major >= from).map(([, check]) => check)
  ];
  for (const check of checks) {
    await sql.query(`ALTER TABLE app.t ADD CHECK (${check})`);
  }
  for (const key of KEYS) {
    await sql.query(key);
  }

  // 2. What the snapshot reads of them, as a replay's does
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  const trees = read.snapshot.tables.find((table) => table.name === 't')?.trees;
  const ofChecks = (trees?.constraints ?? []).flatMap(({ printed: { check, references } }) =>
    check === null ? [] : [{ text: check, references }]
  );
  const ofKeys = (trees?.indexes ?? []).flatMap(({ printed: { keys, predicate, references } }) =>
    [...keys, predicate].flatMap((text) => (text === null ? [] : [{ text, references }]))
  );

  // 3. Beside how many there should be: one for each check, and the eight expressions and
  // conditions of the keys
  return { made: checks.length + 8, prints: [...ofChecks, ...ofKeys] };
}

describePostgres(
  'mayBeSent over the prints of a server',
  () => {
    test('lets every print of a check and a key through, with what its own tree refers to', async () => {
      const { made, prints } = await printsOfEvery();

      const refused = prints.filter(({ text, references }) => !mayBeSent(text, references));

      expect({ read: prints.length, refused: refused.map(({ text }) => text) }).toEqual({
        read: made,
        refused: []
      });
    });
  },
  { versions: 'every' }
);
