// `versionProblem`: the PostgreSQL bfloo works with passes, and a server running another, older or
// newer, is refused, named by where it is and the version it runs

import { describe, expect, test } from 'bun:test';

import { type ServerFacts, versionProblem } from './session.ts';
import type { Settings } from './settings.ts';

// A server reached at db.example.com:5432
const SETTINGS: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'app',
  tls: { mode: 'verify-full', chosen: true },
  channelBinding: 'prefer',
  ignored: []
};

// What a server running the version given says of itself
function running(versionNumber: number, version: string): ServerFacts {
  return { versionNumber, version, role: 'app', database: 'app', superuser: false, tls: null };
}

describe('versionProblem', () => {
  test.each([
    { version: '16.0', number: 160_000 },
    { version: '16.10', number: 160_010 }
  ])('passes PostgreSQL $version', ({ version, number }) => {
    expect(versionProblem(running(number, version), SETTINGS)).toBeUndefined();
  });

  test.each([
    { version: '15.8', number: 150_008 },
    { version: '17.2', number: 170_002 }
  ])('refuses PostgreSQL $version, saying where and which', ({ version, number }) => {
    expect(versionProblem(running(number, version), SETTINGS)).toBe(
      `db.example.com:5432 runs PostgreSQL ${version}: Bfloo supports PostgreSQL 16.`
    );
  });
});
