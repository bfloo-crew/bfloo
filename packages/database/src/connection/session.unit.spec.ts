// `majorOf` and `majorOfVersionNumber`: the major read from `server_version_num`, a two-digit
// minor included; and `versionProblem`: the PostgreSQL bfloo works with passes, and a server
// running another, older or newer, is refused, named by where it is and the version it runs; and
// `readOnly`'s refusal of a time limit that isn't a whole number of milliseconds PostgreSQL takes

import { describe, expect, spyOn, test } from 'bun:test';
import { Client } from 'pg';

import {
  majorOf,
  majorOfVersionNumber,
  readOnly,
  type ServerFacts,
  versionProblem
} from './session.ts';
import type { Settings } from './settings.ts';

// A server reached at db.example.com:5432
const SETTINGS: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'app',
  tls: { mode: 'verify-full', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 10_000, query: 10_000 }
};

// The versions a program works with when it works with 16 alone
const SIXTEEN = { from: 16, to: 16 };

// The versions a program works with when it works with 15 to 18
const FIFTEEN_TO_EIGHTEEN = { from: 15, to: 18 };

// What a server running the version given says of itself
function running(versionNumber: number, version: string): ServerFacts {
  return {
    versionNumber,
    version,
    role: 'app',
    database: 'app',
    superuser: false,
    tls: null,
    encoding: 'UTF8'
  };
}

describe('majorOf', () => {
  test.each([
    { version: '15.0', number: 150_000, major: 15 },
    { version: '16.4', number: 160_004, major: 16 },
    { version: '16.12', number: 160_012, major: 16 },
    { version: '17.4', number: 170_004, major: 17 },
    { version: '18.1', number: 180_001, major: 18 },
    { version: '18.99', number: 180_099, major: 18 }
  ])('reads the major of PostgreSQL $version as $major', ({ version, number, major }) => {
    expect(majorOf(running(number, version))).toBe(major);
  });
});

describe('majorOfVersionNumber', () => {
  test.each([
    { number: 150_000, major: 15 },
    { number: 160_012, major: 16 },
    { number: 170_004, major: 17 },
    { number: 180_099, major: 18 }
  ])('reads the major of the number $number as $major, with no server facts', (row) => {
    expect(majorOfVersionNumber(row.number)).toBe(row.major);
  });
});

describe('versionProblem', () => {
  test.each([
    { version: '16.0', number: 160_000 },
    { version: '16.10', number: 160_010 }
  ])('passes PostgreSQL $version', ({ version, number }) => {
    expect(versionProblem(running(number, version), SETTINGS, SIXTEEN)).toBeUndefined();
  });

  test.each([
    { version: '15.8', number: 150_008 },
    { version: '17.2', number: 170_002 }
  ])('refuses PostgreSQL $version, saying where and which', ({ version, number }) => {
    expect(versionProblem(running(number, version), SETTINGS, SIXTEEN)).toBe(
      `db.example.com:5432 runs PostgreSQL ${version}: Bfloo supports PostgreSQL 16.`
    );
  });

  test.each([
    { version: '15.8', number: 150_008 },
    { version: '18.1', number: 180_001 }
  ])(
    'passes PostgreSQL $version in the range 15 to 18, the ends included',
    ({ version, number }) => {
      expect(
        versionProblem(running(number, version), SETTINGS, FIFTEEN_TO_EIGHTEEN)
      ).toBeUndefined();
    }
  );

  test.each([
    { version: '14.9', number: 140_009 },
    { version: '19.0', number: 190_000 }
  ])('refuses PostgreSQL $version outside the range, naming it', ({ version, number }) => {
    expect(versionProblem(running(number, version), SETTINGS, FIFTEEN_TO_EIGHTEEN)).toBe(
      `db.example.com:5432 runs PostgreSQL ${version}: Bfloo supports PostgreSQL 15 to 18.`
    );
  });
});

describe('readOnly', () => {
  // A limit that isn't a whole number from 0 to 2147483647 is the caller's bug: it throws, and the
  // connection, never opened here, is sent nothing, not even the BEGIN
  test.each([
    { limit: 1.5, shown: '1.5' },
    { limit: -1, shown: '-1' },
    { limit: Number.NaN, shown: 'NaN' },
    { limit: Number.POSITIVE_INFINITY, shown: 'Infinity' },
    { limit: Number.NEGATIVE_INFINITY, shown: '-Infinity' },
    { limit: 2_147_483_648, shown: '2147483648' }
  ])('throws on the limit $shown and sends nothing', async ({ limit, shown }) => {
    const client = new Client();
    const sent = spyOn(client, 'query');
    let work = false;

    const thrown = await readOnly(
      client,
      async () => {
        work = true;
      },
      limit
    ).then(
      () => undefined,
      (error: unknown) => error
    );

    expect({ thrown, sent: sent.mock.calls.length, work }).toEqual({
      thrown: new Error(
        `A statement's time limit is a whole number of milliseconds from 0 to 2147483647, not ${shown}.`
      ),
      sent: 0,
      work: false
    });
  });
});
