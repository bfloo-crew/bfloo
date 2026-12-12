// `startedAddress`, the address a database bfloo started is handed to the team's migrate command
// with: its exact form, which the manual promises, and what a parser reads out of it

import { describe, expect, test } from 'bun:test';

import { STARTED_ADDRESS_QUERY } from './constants.ts';
import { startedAddress } from './throwaway.ts';

// A generated password's shape: 48 hexadecimal digits
const PASSWORD = 'ab12'.repeat(12);

describe('startedAddress', () => {
  test('is the container’s user, password, localhost and port, and ends with exactly ?sslmode=disable', () => {
    expect(startedAddress(PASSWORD, 49_152, 'postgres')).toBe(
      `postgresql://postgres:${PASSWORD}@127.0.0.1:49152/postgres?sslmode=disable`
    );
  });

  test('names the database it is given, the one bfloo made in the target’s encoding', () => {
    expect(startedAddress(PASSWORD, 49_152, 'bfloo_replay')).toBe(
      `postgresql://postgres:${PASSWORD}@127.0.0.1:49152/bfloo_replay?sslmode=disable`
    );
  });

  test('names the query once, as the constant says, and holds no other', () => {
    const address = startedAddress(PASSWORD, 5, 'postgres');

    expect(STARTED_ADDRESS_QUERY).toBe('?sslmode=disable');
    expect(address.endsWith(STARTED_ADDRESS_QUERY)).toBe(true);
    expect(address.split('?')).toHaveLength(2);
    expect(address.split('&')).toHaveLength(1);
  });

  test('reads back as one URL whose only parameter is sslmode=disable', () => {
    const parsed = URL.parse(startedAddress(PASSWORD, 49_152, 'postgres'));

    expect(parsed?.username).toBe('postgres');
    expect(parsed?.password).toBe(PASSWORD);
    expect(parsed?.hostname).toBe('127.0.0.1');
    expect(parsed?.port).toBe('49152');
    expect(parsed?.pathname).toBe('/postgres');
    expect([...(parsed?.searchParams ?? [])]).toEqual([['sslmode', 'disable']]);
  });

  test('has the parameter cut off by the manual’s shell command, which leaves the address a team’s tool would be given without it', () => {
    const address = startedAddress(PASSWORD, 49_152, 'postgres');

    // The manual's `${DATABASE_URL%\?sslmode=disable}`, as a string operation
    const cut = address.slice(0, address.length - STARTED_ADDRESS_QUERY.length);

    expect(cut).toBe(`postgresql://postgres:${PASSWORD}@127.0.0.1:49152/postgres`);
  });
});
