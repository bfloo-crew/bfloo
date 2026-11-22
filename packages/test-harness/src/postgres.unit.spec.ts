// What `testRole` refuses before it touches a server: a kind that is not lowercase letters and `_`,
// as the kind is written into the SQL that creates and drops the role

import { describe, expect, test } from 'bun:test';
import { Client } from 'pg';

import { type DatabaseConnection, testRole } from './postgres.ts';

// A connection to nowhere: the refusals come before any query, so none is ever made
const NOWHERE: DatabaseConnection = {
  host: '127.0.0.1',
  port: 1,
  user: 'postgres',
  password: 'unused',
  database: 'unused'
};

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
