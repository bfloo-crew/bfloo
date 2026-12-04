// The scope lists against the real server, on every PostgreSQL major the tests run on: every
// catalog of `pg_catalog` is in the committed table (`CATALOGS`) and placed in items of
// `SNAPSHOT_CHECKED` or `SNAPSHOT_NOT_CHECKED`, no catalog the table says a major has is missing
// from it, every item of the two lists has a catalog, and every letter of `relkind`, `typtype` and
// `prokind` that the server's catalogs or a small database use is in the table of letters. A new
// catalog of a later PostgreSQL fails here, naming it, until it is placed (as of 2026-12-04)

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase, type TestDatabase } from '@bfloo/test-harness';

import {
  type CatalogPlace,
  CATALOGS,
  type LetterPlace,
  LETTERS,
  LETTERS_DATABASE
} from './catalogs.fixtures.ts';
import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from './constants.ts';

// The machine names of every item of the two lists
const ITEM_NAMES: readonly string[] = [...SNAPSHOT_CHECKED, ...SNAPSHOT_NOT_CHECKED].map(
  (item) => item.name
);

// The first value of each row a query returns, as text, in the order the query gives them, or the
// test fails saying the value was not text
async function textsOf(sql: TestDatabase['sql'], query: string): Promise<string[]> {
  const result = await sql.query(query);
  return result.rows.map((row) => {
    const value: unknown = Object.values(row).at(0);
    if (typeof value !== 'string') {
      throw new Error(`a row of '${query}' has no text in its first column`);
    }
    return value;
  });
}

// The names of the tables of `pg_catalog` in the server, sorted
async function serverCatalogs(sql: TestDatabase['sql']): Promise<string[]> {
  return textsOf(
    sql,
    `SELECT c.relname::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'pg_catalog' AND c.relkind = 'r' ORDER BY 1`
  );
}

// The distinct letters of one of the three columns that the server's catalogs use, sorted
async function serverLetters(
  sql: TestDatabase['sql'],
  column: LetterPlace['column']
): Promise<string[]> {
  const table = { relkind: 'pg_class', typtype: 'pg_type', prokind: 'pg_proc' }[column];
  return textsOf(sql, `SELECT DISTINCT ${column}::text FROM ${table} ORDER BY 1`);
}

// The catalogs the table says a major has: those without a `since`, and those with one that is
// not later than the major
function catalogsOf(major: number): string[] {
  return CATALOGS.filter((catalog) => catalog.since === undefined || catalog.since <= major)
    .map((catalog) => catalog.name)
    .toSorted();
}

// The names a table's rows give that are in neither scope list, as `row: name` lines
function unknownItems(rows: readonly { label: string; items: readonly string[] }[]): string[] {
  return rows.flatMap((row) =>
    row.items.filter((item) => !ITEM_NAMES.includes(item)).map((item) => `${row.label}: ${item}`)
  );
}

// The letters of one column the table lists, sorted
function lettersOf(column: LetterPlace['column']): string[] {
  return LETTERS.filter((place) => place.column === column)
    .map((place) => place.letter)
    .toSorted();
}

describePostgres(
  "PostgreSQL's catalogs against the scope lists",
  () => {
    describe('the table of catalogs', () => {
      test("has every catalog of the server's pg_catalog", async () => {
        const { sql, connection } = await freshDatabase();

        const found = await serverCatalogs(sql);

        // A catalog in the server and not in the table is in no group: place it in `CATALOGS`
        const placedHere = new Set(catalogsOf(connection.major));

        expect(found.filter((name) => !placedHere.has(name))).toEqual([]);
      });

      test('names no catalog this major lacks', async () => {
        const { sql, connection } = await freshDatabase();

        const found = new Set(await serverCatalogs(sql));

        // A catalog the table says this major has and the server lacks: fix its `since`
        expect(catalogsOf(connection.major).filter((name) => !found.has(name))).toEqual([]);
      });

      test('names no catalog twice', () => {
        const names = CATALOGS.map((catalog) => catalog.name);

        expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
      });

      test('places every catalog in items of the two lists only', () => {
        const rows = CATALOGS.map((catalog) => ({ label: catalog.name, items: catalog.items }));

        expect(unknownItems(rows)).toEqual([]);
      });

      test('gives a reason for every catalog placed in no item', () => {
        const withoutReason = CATALOGS.filter(
          (catalog: CatalogPlace) => catalog.items.length === 0 && !('reason' in catalog)
        );

        expect(withoutReason.map((catalog) => catalog.name)).toEqual([]);
      });
    });

    describe('the two lists', () => {
      test('give every item at least one catalog', () => {
        const placed = new Set(CATALOGS.flatMap((catalog) => catalog.items));

        // An item no catalog holds is only words, with nothing to hold it to PostgreSQL
        expect(ITEM_NAMES.filter((name) => !placed.has(name))).toEqual([]);
      });
    });

    describe('the table of letters', () => {
      test('places every letter in items of the two lists only', () => {
        const rows = LETTERS.map((place) => ({
          label: `${place.column} ${place.letter}`,
          items: place.items
        }));

        expect(unknownItems(rows)).toEqual([]);
      });

      test('gives a reason for every letter placed in no item', () => {
        const withoutReason = LETTERS.filter(
          (place) => place.items.length === 0 && !('reason' in place)
        );

        expect(withoutReason.map((place) => `${place.column} ${place.letter}`)).toEqual([]);
      });

      test('names no letter twice', () => {
        const names = LETTERS.map((place) => `${place.column} ${place.letter}`);

        expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
      });

      test("has every letter the server's catalogs and a small database use", async () => {
        const { sql } = await freshDatabase();
        await sql.query(LETTERS_DATABASE);

        const found = await Promise.all(
          (['relkind', 'typtype', 'prokind'] as const).map(async (column) => ({
            column,
            letters: await serverLetters(sql, column)
          }))
        );

        // A letter in use that the table lacks is a kind no list item is placed for
        expect(
          found.flatMap(({ column, letters }) =>
            letters
              .filter((letter) => !lettersOf(column).includes(letter))
              .map((letter) => `${column} ${letter}`)
          )
        ).toEqual([]);
      });

      test('names no letter that nothing on the server uses', async () => {
        const { sql } = await freshDatabase();
        await sql.query(LETTERS_DATABASE);

        const found = await Promise.all(
          (['relkind', 'typtype', 'prokind'] as const).map(async (column) => ({
            column,
            letters: await serverLetters(sql, column)
          }))
        );

        // A letter of the documentation that the server never uses: the table or the small
        // database is wrong
        expect(
          found.flatMap(({ column, letters }) =>
            lettersOf(column)
              .filter((letter) => !letters.includes(letter))
              .map((letter) => `${column} ${letter}`)
          )
        ).toEqual([]);
      });
    });
  },
  { versions: 'every' }
);
