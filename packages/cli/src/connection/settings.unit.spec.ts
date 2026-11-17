// `sameDatabase`: whether two settings name one database; and `placeOf`, where a server is in a
// message

import { describe, expect, test } from 'bun:test';

import { placeOf, sameDatabase } from './settings.ts';

describe('sameDatabase', () => {
  // A database on a host
  const here = { host: 'db.example.com', port: 5432, database: 'app' };

  test('is true for the same host, port and database, the host in any case', () => {
    expect(sameDatabase(here, { ...here, host: 'DB.example.com' })).toBe(true);
  });

  test.each([
    { name: 'host', other: { ...here, host: 'other.example.com' } },
    { name: 'port', other: { ...here, port: 5433 } },
    { name: 'database', other: { ...here, database: 'App' } }
  ])('is false when the $name differs', ({ other }) => {
    expect(sameDatabase(here, other)).toBe(false);
  });
});

describe('placeOf', () => {
  test.each([
    { host: 'db.example.com', place: 'db.example.com:5432' },
    { host: '127.0.0.1', place: '127.0.0.1:5432' },
    { host: '::1', place: '[::1]:5432' }
  ])('writes $host as $place', ({ host, place }) => {
    expect(placeOf({ host, port: 5432 })).toBe(place);
  });
});
