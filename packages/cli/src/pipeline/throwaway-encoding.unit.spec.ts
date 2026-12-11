// `targetEncodingOf` and `throwawayEncodingProblem`: the encoding a replay's expectation carries,
// only for the database a gate checks; and, for a throwaway in another encoding than the target,
// a problem that names both encodings and the target by its environment's name, the address (never
// its user or password) and the way to change it, or none for the same encoding, or for a run
// that expects no encoding (`bfloo review`)

import { describe, expect, test } from 'bun:test';

import type { ServerFacts } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { plain } from '@bfloo/words';

import { targetEncodingOf, throwawayEncodingProblem } from './throwaway-encoding.ts';
import type { ReplayExpectation } from './types.ts';

// What a server whose database is in the encoding given says of itself: only the encoding matters
// to the check
function serverIn(encoding: string): ServerFacts {
  return {
    versionNumber: 160_004,
    version: '16.4',
    role: 'postgres',
    database: 'replay',
    superuser: true,
    tls: null,
    encoding
  };
}

// The settings of a throwaway somebody gave by address: the host, port and database the message
// shows, and a password it must never show
const GIVEN: Settings = {
  host: '127.0.0.1',
  port: 5544,
  database: 'replay',
  user: 'owner',
  password: 'hunter2',
  tls: { mode: 'disable', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 1, query: 1 }
};

// A gate's expectation: the database of `production` is in the encoding given
function gateOn(encoding: string): ReplayExpectation {
  return { major: 16, because: { found: 'database', environment: 'production', encoding } };
}

describe('targetEncodingOf', () => {
  test('is the encoding and the environment of the database a gate checks', () => {
    expect(targetEncodingOf(gateOn('LATIN1'))).toEqual({
      encoding: 'LATIN1',
      environment: 'production'
    });
  });

  test('is none for every other cause of a major, which carries no encoding', () => {
    expect([
      targetEncodingOf({ major: 16, because: { found: 'default' } }),
      targetEncodingOf({ major: 16, because: { found: 'option' } }),
      targetEncodingOf({ major: 16, because: { found: 'config', databases: ['main'] } }),
      targetEncodingOf({ major: 16, because: { found: 'given' } }),
      targetEncodingOf({ follows: 'given' })
    ]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('throwawayEncodingProblem', () => {
  test('is no problem for a throwaway in the encoding the target is in', () => {
    expect([
      throwawayEncodingProblem(serverIn('LATIN1'), GIVEN, targetEncodingOf(gateOn('LATIN1'))),
      throwawayEncodingProblem(serverIn('UTF8'), GIVEN, targetEncodingOf(gateOn('UTF8')))
    ]).toEqual([undefined, undefined]);
  });

  test('is no problem for a run that expects no encoding, whatever the throwaway is in', () => {
    expect(throwawayEncodingProblem(serverIn('LATIN1'), GIVEN, undefined)).toBe(undefined);
  });

  test('says the two encodings and the target by its name, a throwaway in UTF8 against a LATIN1 target', () => {
    const problem = throwawayEncodingProblem(
      serverIn('UTF8'),
      GIVEN,
      targetEncodingOf(gateOn('LATIN1'))
    );

    expect(plain(problem?.what ?? [])).toBe(
      'the throwaway database is in the encoding UTF8, and production is in LATIN1'
    );
    expect(problem?.what).toContainEqual({ text: 'production', style: 'name' });
  });

  test('says the two encodings the other way round, a LATIN1 throwaway against a UTF8 target', () => {
    const problem = throwawayEncodingProblem(
      serverIn('LATIN1'),
      GIVEN,
      targetEncodingOf(gateOn('UTF8'))
    );

    expect(plain(problem?.what ?? [])).toBe(
      'the throwaway database is in the encoding LATIN1, and production is in UTF8'
    );
  });

  test('names the address, never its user or password', () => {
    const problem = throwawayEncodingProblem(
      serverIn('UTF8'),
      GIVEN,
      targetEncodingOf(gateOn('LATIN1'))
    );

    expect((problem?.fields ?? []).map(({ label, value }) => [label, plain(value)])).toEqual([
      ['address', '127.0.0.1:5544/replay']
    ]);
    expect(JSON.stringify(problem)).not.toContain('hunter2');
    expect(JSON.stringify(problem)).not.toContain('owner');
  });

  test('says to give a database in the target’s encoding, or leave the variable unset', () => {
    const problem = throwawayEncodingProblem(
      serverIn('UTF8'),
      GIVEN,
      targetEncodingOf(gateOn('LATIN1'))
    );

    expect(plain(problem?.next ?? [])).toBe(
      'give a database in the encoding LATIN1 in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
    );
    expect(problem?.next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
  });

  test('puts an IPv6 address in brackets, as every message does', () => {
    const problem = throwawayEncodingProblem(
      serverIn('UTF8'),
      { ...GIVEN, host: '::1' },
      targetEncodingOf(gateOn('LATIN1'))
    );

    expect((problem?.fields ?? []).map(({ value }) => plain(value))).toEqual(['[::1]:5544/replay']);
  });
});
