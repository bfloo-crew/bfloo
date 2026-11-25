// `throwawayVersionProblem`: a throwaway on the major the replay is expected to run on is no
// problem; on another it is a problem that names the major it runs and the one expected with its
// cause (the database a gate checks, or the default), the image when bfloo started it or the
// address when it was given (never its user or password), and the way to change that

import { describe, expect, test } from 'bun:test';

import type { ServerFacts } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { plain } from '@bfloo/words';

import { throwawayVersionProblem } from './throwaway-version.ts';
import type { ExpectedMajor } from './types.ts';

// What a server of the given version says of itself: only the version matters to the check
function serverOf(version: string): ServerFacts {
  const [major = '0', minor = '0'] = version.split('.');
  return {
    versionNumber: Number(major) * 10_000 + Number(minor),
    version,
    role: 'postgres',
    database: 'replay',
    superuser: true,
    tls: null
  };
}

// The settings of a throwaway somebody gave by address: the host, port and database the message
// shows, and a password it must never show
const GIVEN: Settings = {
  host: '127.0.0.1',
  port: 55_440,
  database: 'replay',
  user: 'owner',
  password: 'hunter2',
  tls: { mode: 'disable', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 1, query: 1 }
};

// A review's expectation: the default major, 16, nothing said otherwise
const BY_DEFAULT: ExpectedMajor = { major: 16, because: { found: 'default' } };

// A gate's expectation: the database of `production` runs 17
const BY_DATABASE: ExpectedMajor = {
  major: 17,
  because: { found: 'database', environment: 'production' }
};

// The problem's fields as label and plain text pairs
function fieldsOf(problem: ReturnType<typeof throwawayVersionProblem>): string[][] {
  return (problem?.fields ?? []).map(({ label, value }) => [label, plain(value)]);
}

describe('throwawayVersionProblem', () => {
  test('is no problem for a server of the expected major, whatever its minor, from either cause', () => {
    expect(throwawayVersionProblem(serverOf('16.11'), GIVEN, { found: 'given' }, BY_DEFAULT)).toBe(
      undefined
    );
    expect(throwawayVersionProblem(serverOf('16.0'), GIVEN, { found: 'given' }, BY_DEFAULT)).toBe(
      undefined
    );
    expect(throwawayVersionProblem(serverOf('17.4'), GIVEN, { found: 'given' }, BY_DATABASE)).toBe(
      undefined
    );
  });

  test('is a problem for any other major, one that is inside the supported versions too', () => {
    const says = (version: string, expected: ExpectedMajor) =>
      plain(
        throwawayVersionProblem(serverOf(version), GIVEN, { found: 'given' }, expected)?.what ?? []
      );

    expect([
      says('17.4', BY_DEFAULT),
      says('16.2', BY_DATABASE),
      says('14.9', BY_DATABASE)
    ]).toEqual([
      'the throwaway database is PostgreSQL 17, and bfloo replays on PostgreSQL 16 unless told otherwise',
      'the throwaway database is PostgreSQL 16, and production runs PostgreSQL 17',
      'the throwaway database is PostgreSQL 14, and production runs PostgreSQL 17'
    ]);
  });

  test('says the default as the cause for a review: where bfloo replays unless told otherwise', () => {
    const above = throwawayVersionProblem(serverOf('18.1'), GIVEN, { found: 'given' }, BY_DEFAULT);
    const below = throwawayVersionProblem(serverOf('15.4'), GIVEN, { found: 'given' }, BY_DEFAULT);

    expect(plain(above?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 18, and bfloo replays on PostgreSQL 16 unless told otherwise'
    );
    expect(plain(below?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 15, and bfloo replays on PostgreSQL 16 unless told otherwise'
    );
  });

  test('says the environment as the cause for a gate, its name marked as a name', () => {
    const problem = throwawayVersionProblem(
      serverOf('16.2'),
      GIVEN,
      { found: 'given' },
      BY_DATABASE
    );

    expect(plain(problem?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 16, and production runs PostgreSQL 17'
    );
    expect(problem?.what).toContainEqual({ text: 'production', style: 'name' });
  });

  test('names the image when bfloo started the throwaway, and says to change the option or leave it out', () => {
    const problem = throwawayVersionProblem(
      serverOf('16.2'),
      GIVEN,
      { found: 'started', image: 'postgres:16-alpine' },
      BY_DATABASE
    );

    expect(fieldsOf(problem)).toEqual([['image', 'postgres:16-alpine']]);
    expect(plain(problem?.next ?? [])).toBe(
      'use a PostgreSQL 17 image with --postgres-image, or leave the option out and bfloo starts one.'
    );
    expect(problem?.next).toContainEqual({ text: '--postgres-image', style: 'command' });
  });

  test('names the address when it was given, never its user or password, and says to change the variable', () => {
    const problem = throwawayVersionProblem(
      serverOf('16.2'),
      GIVEN,
      { found: 'given' },
      BY_DATABASE
    );

    expect(fieldsOf(problem)).toEqual([['address', '127.0.0.1:55440/replay']]);
    expect(JSON.stringify(problem)).not.toContain('hunter2');
    expect(JSON.stringify(problem)).not.toContain('owner');
    expect(plain(problem?.next ?? [])).toBe(
      'give a PostgreSQL 17 database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
    );
    expect(problem?.next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
  });

  test('asks for the expected major in the next step, for a review’s default too', () => {
    const started = throwawayVersionProblem(
      serverOf('18.1'),
      GIVEN,
      { found: 'started', image: 'postgres:18' },
      BY_DEFAULT
    );
    const given = throwawayVersionProblem(serverOf('18.1'), GIVEN, { found: 'given' }, BY_DEFAULT);

    expect(plain(started?.next ?? [])).toContain('a PostgreSQL 16 image');
    expect(plain(given?.next ?? [])).toContain('a PostgreSQL 16 database');
  });

  test('puts an IPv6 address in brackets, as every message does', () => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      { ...GIVEN, host: '::1' },
      { found: 'given' },
      BY_DEFAULT
    );

    expect(fieldsOf(problem)).toEqual([['address', '[::1]:55440/replay']]);
  });
});
