// What `forMajor` picks for each major, and what `testRole` refuses before it touches a server: a
// kind that is not lowercase letters and `_`, as the kind is written into the SQL that creates and
// drops the role

import { describe, expect, test } from 'bun:test';
import { Client } from 'pg';

import type { PostgresMajor } from './harness-env.ts';
import { type DatabaseConnection, forMajor, testRole } from './postgres.ts';

// A connection to nowhere: the refusals come before any query, so none is ever made
const NOWHERE: DatabaseConnection = {
  host: '127.0.0.1',
  port: 1,
  user: 'postgres',
  password: 'unused',
  major: 16,
  database: 'unused'
};

// A value for every major: `satisfies` makes the type-check refuse a major left out, and the call
// of `forMajor` with it is checked by its parameter's type the same way
const complete = { 15: 1, 16: 2, 17: 3, 18: 4 } satisfies Record<PostgresMajor, number>;

describe('forMajor', () => {
  test.each([
    { major: 15, expected: 1 },
    { major: 16, expected: 2 },
    { major: 17, expected: 3 },
    { major: 18, expected: 4 }
  ] as const)(
    'gives the value of PostgreSQL $major to a test on its server',
    ({ major, expected }) => {
      expect(forMajor({ ...NOWHERE, major }, complete)).toBe(expected);
    }
  );
});

describe('testRole', () => {
  test.each([
    { kind: "x'; DROP ROLE postgres; --" },
    { kind: 'App' },
    { kind: 'app2' },
    { kind: 'two words' },
    { kind: 'a"b' },
    { kind: '' }
  ])('refuses the kind $kind, which the SQL would carry', async ({ kind }) => {
    const refused = testRole(NOWHERE, new Client(), kind);

    await expect(refused).rejects.toThrow(
      `testRole's kind must be lowercase letters and _, such as app: it was ${JSON.stringify(kind)}.`
    );
  });
});
