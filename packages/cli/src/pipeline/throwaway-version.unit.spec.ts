// `throwawayVersionProblem`: a throwaway on a PostgreSQL bfloo works with is no problem; on another
// it is a problem that names the major version it runs and the ones bfloo reads (a range as a
// range), the image when bfloo started it or the address when it was given (never its user or
// password), and the way to change that

import { describe, expect, test } from 'bun:test';

import type { ServerFacts } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { plain } from '@bfloo/words';

import { throwawayVersionProblem } from './throwaway-version.ts';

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

// The range of one version, as bfloo works with today
const SIXTEEN = { from: 16, to: 16 };

// A range of several versions, as a later feature widens it
const FIFTEEN_TO_EIGHTEEN = { from: 15, to: 18 };

// The problem's fields as label and plain text pairs
function fieldsOf(problem: ReturnType<typeof throwawayVersionProblem>): string[][] {
  return (problem?.fields ?? []).map(({ label, value }) => [label, plain(value)]);
}

describe('throwawayVersionProblem', () => {
  test('is no problem for a server on a version bfloo works with, whatever its minor', () => {
    expect(throwawayVersionProblem(serverOf('16.11'), GIVEN, { found: 'given' }, SIXTEEN)).toBe(
      undefined
    );
    expect(throwawayVersionProblem(serverOf('16.0'), GIVEN, { found: 'given' }, SIXTEEN)).toBe(
      undefined
    );
  });

  test('says a version above and a version below, each by its major', () => {
    const above = throwawayVersionProblem(serverOf('18.1'), GIVEN, { found: 'given' }, SIXTEEN);
    const below = throwawayVersionProblem(serverOf('15.4'), GIVEN, { found: 'given' }, SIXTEEN);

    expect(plain(above?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 18, and bfloo reads 16'
    );
    expect(plain(below?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 15, and bfloo reads 16'
    );
  });

  test('names the image when bfloo started the throwaway, and says to change the option', () => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      GIVEN,
      { found: 'started', image: 'postgres:18' },
      SIXTEEN
    );

    expect(fieldsOf(problem)).toEqual([['image', 'postgres:18']]);
    expect(plain(problem?.next ?? [])).toBe(
      'use a PostgreSQL 16 image with --postgres-image, or leave the option out.'
    );
    expect(problem?.next).toContainEqual({ text: '--postgres-image', style: 'command' });
  });

  test('names the address when it was given, never its user or password, and says to change the variable', () => {
    const problem = throwawayVersionProblem(serverOf('18.1'), GIVEN, { found: 'given' }, SIXTEEN);

    expect(fieldsOf(problem)).toEqual([['address', '127.0.0.1:55440/replay']]);
    expect(JSON.stringify(problem)).not.toContain('hunter2');
    expect(JSON.stringify(problem)).not.toContain('owner');
    expect(plain(problem?.next ?? [])).toBe(
      'give a PostgreSQL 16 database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
    );
    expect(problem?.next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
  });

  test('says the range’s words when bfloo works with several versions', () => {
    const problem = throwawayVersionProblem(
      serverOf('19.0'),
      GIVEN,
      { found: 'started', image: 'postgres:19' },
      FIFTEEN_TO_EIGHTEEN
    );

    expect(plain(problem?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 19, and bfloo reads 15 to 18'
    );
    expect(plain(problem?.next ?? [])).toContain('a PostgreSQL 15 to 18 image');
  });

  test('is no problem for a version inside the range’s ends, both of them', () => {
    const at = (version: string) =>
      throwawayVersionProblem(serverOf(version), GIVEN, { found: 'given' }, FIFTEEN_TO_EIGHTEEN);

    expect([at('15.0'), at('17.5'), at('18.9')]).toEqual([undefined, undefined, undefined]);
  });

  test('puts an IPv6 address in brackets, as every message does', () => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      { ...GIVEN, host: '::1' },
      { found: 'given' },
      SIXTEEN
    );

    expect(fieldsOf(problem)).toEqual([['address', '[::1]:55440/replay']]);
  });
});
