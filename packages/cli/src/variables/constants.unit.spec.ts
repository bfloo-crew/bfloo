// What the CLI hands `@bfloo/database`: the PostgreSQL versions it works with and its time
// limits, held so that its behaviour and the words of its messages can't change unseen

import { describe, expect, test } from 'bun:test';

import { type ServerFacts, versionProblem } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';

import { CONNECTION_LIMITS, SUPPORTED_VERSIONS } from './constants.ts';

// A server reached at db.example.com:5432
const SETTINGS: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'app',
  tls: { mode: 'verify-full', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: CONNECTION_LIMITS
};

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

describe('SUPPORTED_VERSIONS', () => {
  test('is PostgreSQL 15 to 18', () => {
    expect(SUPPORTED_VERSIONS).toEqual({ from: 15, to: 18 });
  });

  test.each([
    { version: '15.0', number: 150_000 },
    { version: '16.0', number: 160_000 },
    { version: '17.0', number: 170_000 },
    { version: '18.0', number: 180_000 }
  ])('passes PostgreSQL $version through versionProblem', ({ version, number }) => {
    expect(versionProblem(running(number, version), SETTINGS, SUPPORTED_VERSIONS)).toBeUndefined();
  });

  test.each([
    { version: '14.12', number: 140_012 },
    { version: '19.0', number: 190_000 }
  ])(
    'makes versionProblem refuse PostgreSQL $version as the CLI says it',
    ({ version, number }) => {
      expect(versionProblem(running(number, version), SETTINGS, SUPPORTED_VERSIONS)).toBe(
        `db.example.com:5432 runs PostgreSQL ${version}: Bfloo supports PostgreSQL 15 to 18.`
      );
    }
  );
});

describe('CONNECTION_LIMITS', () => {
  test('is ten seconds for connecting and for each query', () => {
    expect(CONNECTION_LIMITS).toEqual({ connect: 10_000, query: 10_000 });
  });
});
