// What a run says about the lock on the throwaway database it was given. `lockedProblem`: another
// run holds it: that another bfloo run is using the database, its address with no user and no
// password, and the two ways out. `lockFailedProblem` (as of 2026-11-28): it could not be taken,
// with the failure's own words and the address to check. `lockLostProblem`: it was lost during the
// run, how that was found out, the address with no user and no password, and to run it again and,
// if the lock is lost again, to give the direct address or raise the pooler's idle limit

import { describe, expect, test } from 'bun:test';

import type { Settings } from '@bfloo/database/connection/settings';
import { asKey, plain, say } from '@bfloo/words';

import { lockedProblem, lockFailedProblem, lockLostProblem } from './throwaway-lock.ts';

// The settings of a throwaway somebody gave by address, with a user and a password that must never
// be shown
const GIVEN: Settings = {
  host: 'db.example.test',
  port: 5433,
  database: 'replay',
  user: 'owner',
  password: 'hunter2',
  tls: { mode: 'disable', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 1, query: 1 }
};

describe('lockedProblem', () => {
  test('says another bfloo run is using the throwaway database, with the address as a field', () => {
    const problem = lockedProblem(GIVEN);

    expect(plain(problem.what)).toBe('another bfloo run is using the throwaway database');
    expect(problem.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['address', 'db.example.test:5433/replay']
    ]);
  });

  test('says to give each run its own database, or leave the variable unset', () => {
    expect(plain(lockedProblem(GIVEN).next)).toBe(
      'give each run its own database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
    );
  });

  test('shows neither the user nor the password anywhere', () => {
    const text = JSON.stringify(lockedProblem(GIVEN));

    expect(text).not.toContain('owner');
    expect(text).not.toContain('hunter2');
  });
});

describe('lockFailedProblem', () => {
  const FAILURE = {
    what: say`db.example.test:5433 answered with an error: transaction blocks not allowed in statement pooling mode`
  };

  test('says the database could not be locked, with the failure’s own words as the reason', () => {
    const problem = lockFailedProblem(FAILURE);

    expect(plain(problem.what)).toBe('the throwaway database could not be locked');
    expect(problem.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      [
        'why',
        'db.example.test:5433 answered with an error: transaction blocks not allowed in statement pooling mode'
      ]
    ]);
  });

  test('says to check the address, or leave it unset for bfloo to start a database', () => {
    expect(plain(lockFailedProblem(FAILURE).next)).toBe(
      'check the address in BFLOO_REPLAY_DATABASE_URL, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.'
    );
  });

  test('says the failure’s own next step first when it has one, and keeps the choice of leaving the variable unset (as of 2026-12-23)', () => {
    const problem = lockFailedProblem({
      ...FAILURE,
      next: say`create it, or check the database's name`
    });

    expect(plain(problem.next)).toBe(
      "create it, or check the database's name, or leave BFLOO_REPLAY_DATABASE_URL unset for bfloo to start a throwaway PostgreSQL with Docker."
    );
    expect(problem.next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
  });

  test('keeps the failure’s marked words in its next step', () => {
    const problem = lockFailedProblem({
      ...FAILURE,
      next: say`add ${asKey('sslrootcert')}`
    });

    expect(problem.next).toContainEqual({ text: 'sslrootcert', style: 'key' });
  });
});

describe('lockLostProblem', () => {
  test('says the lock was lost, the address with no user and no password, and the connection’s end as the reason', () => {
    const problem = lockLostProblem(GIVEN, 'connection');

    expect(plain(problem.what)).toBe("the throwaway database's lock was lost");
    expect(problem.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['address', 'db.example.test:5433/replay'],
      [
        'why',
        "the lock's connection ended before the run finished: the server, a pooler's idle limit or the network ended it"
      ]
    ]);
    expect(JSON.stringify(problem)).not.toContain('hunter2');
    expect(JSON.stringify(problem)).not.toContain('owner');
  });

  test('says the check could not confirm the lock, when no connection had said so', () => {
    const problem = lockLostProblem(GIVEN, 'check');

    expect(problem.fields?.map(({ label, value }) => [label, plain(value)])[1]).toEqual([
      'why',
      "the check before the outcome could not confirm that the lock is still held (not held, or no answer in time), though its connection had not said it ended: a pooler's idle limit or the network may have dropped it"
    ]);
  });

  test.each([{ how: 'connection' as const }, { how: 'check' as const }])(
    'says to run it again, then to give the direct address or raise the idle limit, when found out by $how',
    ({ how }) => {
      expect(plain(lockLostProblem(GIVEN, how).next)).toBe(
        "run it again, and if the lock is lost again, set BFLOO_REPLAY_DATABASE_URL to the database's direct address, or raise the pooler's idle limit for transactions (PgBouncer's idle_transaction_timeout)."
      );
    }
  );

  test('marks the variable as a variable and the setting as a key', () => {
    const { next } = lockLostProblem(GIVEN, 'connection');

    expect(next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
    expect(next).toContainEqual({ text: 'idle_transaction_timeout', style: 'key' });
  });
});
