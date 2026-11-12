// `throwawayOf`: the throwaway database's address read from its variable. A variable that is unset
// or empty means bfloo starts a database with Docker, a good address comes back as it was written,
// and a bad one is a problem that never repeats the value

import { describe, expect, test } from 'bun:test';

import { plain } from '../lib/utils/words.ts';
import { throwawayOf } from './repository.ts';

// The text of the problem a read of the variable gave; empty when it gave none
function problemText(made: ReturnType<typeof throwawayOf>): string {
  return 'problem' in made ? plain(made.problem) : '';
}

describe('throwawayOf', () => {
  test('starts a database when the variable is not set', () => {
    expect(throwawayOf({}, '/work')).toEqual({ start: true });
  });

  test('starts a database when the variable is empty', () => {
    expect(throwawayOf({ BFLOO_REPLAY_DATABASE_URL: '' }, '/work')).toEqual({ start: true });
  });

  test('gives the address unchanged, with its settings, when it is usable', () => {
    const url = 'postgresql://postgres:pw@localhost:5432/scratch';

    const made = throwawayOf({ BFLOO_REPLAY_DATABASE_URL: url }, '/work');

    expect(made).toEqual({
      url,
      settings: expect.objectContaining({ host: 'localhost', port: 5432, database: 'scratch' })
    });
  });

  test('gives a problem that does not contain the value when the address is unusable', () => {
    const made = throwawayOf({ BFLOO_REPLAY_DATABASE_URL: 'secret-pw not a url' }, '/work');

    expect(problemText(made)).not.toBe('');
    expect(problemText(made)).not.toContain('secret-pw');
  });
});
