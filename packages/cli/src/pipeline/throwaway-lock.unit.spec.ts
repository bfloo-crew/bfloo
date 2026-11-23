// `lockedProblem`: what a run says when another run holds the lock on the throwaway database it
// was given: that another bfloo run is using it, its address with no user and no password, and the
// two ways out

import { describe, expect, test } from 'bun:test';

import type { Settings } from '@bfloo/database/connection/settings';
import { plain } from '@bfloo/words';

import { lockedProblem } from './throwaway-lock.ts';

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
