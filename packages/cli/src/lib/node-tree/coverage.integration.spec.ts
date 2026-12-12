// The tables of `fields.ts` against what real servers store, on every PostgreSQL major the tests run
// on: tables whose stored trees hold every node of the major's table are made, every tree is read
// back with SQL, parsed and normalized, and the nodes seen are the nodes the table lists. A node
// the server stores that the table lacks fails here, naming it; so does one the table lists that no
// tree held. Then pairs of checks that differ in one thing (a constant, an operator, a function, a
// column, a collation, a cast's type) normalize to different values, and one check written with
// other spacing and comments normalizes to the same

import { expect, test } from 'bun:test';

import { describePostgres, forMajor, freshDatabase, type TestDatabase } from '@bfloo/test-harness';

import { COVERAGE_SQL, STORED_TREES_SQL } from './coverage.fixtures.ts';
import { nodeFieldsOf } from './fields.ts';
import { normalizeTree, sameNormalized } from './normalize.ts';
import { parseNodeTree } from './parse.ts';
import type { NodeValue, Normalized, NormalizeKeys } from './types.ts';

// Keys that name everything by the raw id or number a server stored, so a tree normalizes whatever
// the database holds
const RAW_KEYS: NormalizeKeys = {
  id: (catalog, oid) => ({ normalized: [catalog, oid] }),
  column: (attnum) => ({ normalized: attnum }),
  datum: (datum) => ({ normalized: [datum.type, datum.isNull, datum.bytes] }),
  fieldNumber: (compositeType, number) => ({ normalized: [compositeType, number] }),
  rowArguments: () => ({ all: true })
};

// Makes the tables of the server's major and reads every stored tree of its database as text
async function storedTexts(sql: TestDatabase['sql'], coverageSql: string): Promise<string[]> {
  await sql.query(coverageSql);
  const result = await sql.query(STORED_TREES_SQL);
  return result.rows.map((row) => {
    const text: unknown = row.tree;
    if (typeof text !== 'string') {
      throw new Error('a row of the stored trees has no text in `tree`');
    }
    return text;
  });
}

// The tag of every node in a tree, each as often as it is held
function tagsOf(value: NodeValue): string[] {
  if (value.kind === 'node') {
    return [value.tag, ...[...value.fields.values()].flatMap(tagsOf)];
  }
  return value.kind === 'list' ? value.items.flatMap(tagsOf) : [];
}

// The trees of the texts, each read, with a line for each text that is not one
function readAll(texts: readonly string[]): { trees: NodeValue[]; problems: string[] } {
  const trees: NodeValue[] = [];
  const problems: string[] = [];
  for (const text of texts) {
    const read = parseNodeTree(text);
    if ('problem' in read) {
      problems.push(`${read.problem}: ${text}`);
    } else {
      trees.push(read.tree);
    }
  }
  return { trees, problems };
}

// What walking every tree with the table of a major finds wrong, a sentence each
function walkProblems(trees: readonly NodeValue[], major: number): string[] {
  const fields = nodeFieldsOf(major);
  if (fields === undefined) {
    return [`no table for PostgreSQL ${major}`];
  }
  return trees.flatMap((tree) => {
    const walk = normalizeTree(tree, fields, RAW_KEYS);
    return 'problem' in walk ? [walk.problem] : [];
  });
}

// The tags of the table of a major, sorted
function listedTags(major: number): string[] {
  return [...(nodeFieldsOf(major)?.keys() ?? [])].toSorted();
}

// The table every pair of checks below is made in: three columns, whose numbers (1, 2 and 3) the
// raw column key keeps, so a check of one column differs from the same check of another
const PAIR_COLUMNS = 'a int, b int, c text';

// The checks that differ in one thing only, each pair named for the thing: what a database stores
// of one must not equal what it stores of the other
const DIFFERING_CHECKS = [
  { differs: 'a constant', first: 'a > 1', second: 'a > 2' },
  { differs: 'an operator', first: 'a > 1', second: 'a < 1' },
  { differs: 'a function', first: "lower(c) = 'x'", second: "upper(c) = 'x'" },
  { differs: 'a column', first: 'a > 1', second: 'b > 1' },
  { differs: 'a collation', first: 'c COLLATE "C" = \'x\'', second: 'c COLLATE "default" = \'x\'' },
  { differs: 'the type of a cast', first: 'a::bigint > 1', second: 'a::numeric > 1' }
];

// Makes a table with one check and gives what its stored tree normalizes to, by the raw keys and the
// table of the server's major
async function normalizedCheck(
  sql: TestDatabase['sql'],
  major: number,
  table: string,
  check: string
): Promise<Normalized> {
  // 1. The table, and the text its check is stored as
  await sql.query(`CREATE TABLE ${table} (${PAIR_COLUMNS}, CHECK (${check}))`);
  const stored = await sql.query(
    `SELECT conbin::text AS tree FROM pg_constraint WHERE conrelid = '${table}'::regclass`
  );
  const text: unknown = stored.rows[0]?.tree;
  const fields = nodeFieldsOf(major);

  // 2. The text read and walked; a spec that cannot is a bug in the spec, so it throws
  if (typeof text !== 'string' || fields === undefined) {
    throw new Error(`no stored check or no table of nodes for PostgreSQL ${major}`);
  }
  const read = parseNodeTree(text);
  if ('problem' in read) {
    throw new Error(`the check '${check}' is stored as no tree: ${read.problem}`);
  }
  const walked = normalizeTree(read.tree, fields, RAW_KEYS);
  if ('problem' in walked) {
    throw new Error(`the check '${check}' does not normalize: ${walked.problem}`);
  }
  return walked.normalized;
}

describePostgres(
  'the tables of nodes read the trees a server stores',
  () => {
    test.each(DIFFERING_CHECKS)(
      'normalize two checks that differ in $differs to different values',
      async ({ first, second }) => {
        const { sql, connection } = await freshDatabase();

        const one = await normalizedCheck(sql, connection.major, 'pair_one', first);
        const other = await normalizedCheck(sql, connection.major, 'pair_other', second);

        expect(sameNormalized(one, other)).toBe(false);
      }
    );

    // Real locations are stored only by PostgreSQL 15 and 16, so only there does this show that
    // the same definition written with other spacing and comments normalizes to one value; from 17
    // a stored location is -1 and the two texts are equal already
    test('normalize one check written with other spacing and comments to the same value', async () => {
      const { sql, connection } = await freshDatabase();

      const plain = await normalizedCheck(sql, connection.major, 'spaced_one', 'a > 1 AND b < 2');
      const spaced = await normalizedCheck(
        sql,
        connection.major,
        'spaced_other',
        'a   >1 /* a comment */ AND\n   b<2'
      );

      expect(sameNormalized(plain, spaced)).toBe(true);
    });

    test('reads every tree the server stores', async () => {
      const { sql, connection } = await freshDatabase();

      const texts = await storedTexts(sql, forMajor(connection, COVERAGE_SQL));

      expect(readAll(texts).problems).toEqual([]);
    });

    test("normalizes every tree the server stores with its major's table", async () => {
      const { sql, connection } = await freshDatabase();
      const texts = await storedTexts(sql, forMajor(connection, COVERAGE_SQL));

      const problems = walkProblems(readAll(texts).trees, connection.major);

      expect(problems).toEqual([]);
    });

    test("stores every node of the major's table, and no other", async () => {
      const { sql, connection } = await freshDatabase();
      const texts = await storedTexts(sql, forMajor(connection, COVERAGE_SQL));

      const seen = new Set(readAll(texts).trees.flatMap(tagsOf));

      // A tag in the table that no tree held is one the SQL does not make, or a node that cannot
      // be stored: the first is added to the SQL, the second leaves the table
      expect([...seen].toSorted()).toEqual(listedTags(connection.major));
    });
  },
  { versions: 'every' }
);
