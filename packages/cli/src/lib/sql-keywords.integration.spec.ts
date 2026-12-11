// `quoteIdent` against PostgreSQL's own `quote_ident` on every supported major: the keywords the
// server says it quotes are all in the list, and a few names are written as the server writes them

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import { QUOTED_KEYWORDS } from './sql-keywords.ts';
import { quoteIdent } from './sql-names.ts';

// Names of every sort that need quotes, or do not
const NAMES = [
  'orders',
  'Orders',
  'line items',
  '2fa',
  'user',
  'name',
  'café',
  'say "hi"',
  "o'k",
  'a$b'
];

describePostgres(
  'the keywords and names `quote_ident` quotes',
  () => {
    test('are quoted by quoteIdent as they are by the server', async () => {
      const { sql } = await freshDatabase();

      const answers = await sql.query<{ name: string; quoted: string }>(
        'SELECT n AS name, quote_ident(n) AS quoted FROM unnest($1::text[]) AS n',
        [NAMES]
      );

      expect(answers.rows.map((row) => quoteIdent(row.name))).toEqual(
        answers.rows.map((row) => row.quoted)
      );
    });

    test('hold every keyword the server does not leave unreserved', async () => {
      const { sql } = await freshDatabase();

      const words = await sql.query<{ word: string }>(
        `SELECT word FROM pg_get_keywords() WHERE catcode <> 'U' ORDER BY word`
      );

      const missing = words.rows
        .map((row) => row.word)
        .filter((word) => !QUOTED_KEYWORDS.has(word));

      expect(missing).toEqual([]);
    });
  },
  { versions: 'every' }
);

// Lint knows a suite by `describe` alone: one that needs no server would stay in a plain one
describe('the list of keywords', () => {
  test('holds lower-case words only', () => {
    expect([...QUOTED_KEYWORDS].filter((word) => word !== word.toLowerCase())).toEqual([]);
  });
});
