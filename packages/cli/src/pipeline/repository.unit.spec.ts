// `throwawayOf`: the throwaway database's address read from its variable. A variable that is unset
// or empty means bfloo starts a database with Docker, a good address comes back as it was written,
// and a bad one is a problem that never repeats the value; `noGitProblem` and `unknownRefProblem`:
// the problems of a missing git and of a ref that names no commit, and what each says to do

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { noGitProblem, throwawayOf, unknownRefProblem } from './repository.ts';
import type { RunProblem } from './types.ts';

// The whole text of a problem, its parts one after the other, as a spec reads it
function textOf(problem: RunProblem): string {
  return [
    plain(problem.what),
    ...(problem.fields ?? []).map(({ label, value }) => `${label}: ${plain(value)}`),
    plain(problem.next)
  ].join(' | ');
}

// The problem a read of the variable gave; fails when it gave none
function problemOf(made: ReturnType<typeof throwawayOf>): RunProblem {
  if (!('problem' in made)) throw new Error('Expected a problem.');
  return made.problem;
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

    expect(textOf(problemOf(made))).not.toBe('');
    expect(textOf(problemOf(made))).not.toContain('secret-pw');
  });

  test('names the variable and why, and says to fix the address or leave it unset', () => {
    const made = throwawayOf({ BFLOO_REPLAY_DATABASE_URL: 'secret-pw not a url' }, '/work');
    const problem = problemOf(made);

    expect(plain(problem.what)).toBe('the address of the throwaway database is not usable');
    expect(problem.fields?.map(({ label }) => label)).toEqual(['variable', 'why']);
    expect(plain(problem.next)).toBe(
      'fix the address in BFLOO_REPLAY_DATABASE_URL, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.'
    );
  });

  test('says an address that asks for TLS checking nothing on another machine in its own words', () => {
    const made = throwawayOf(
      { BFLOO_REPLAY_DATABASE_URL: 'postgresql://u:secret-pw@db.example.com/x?sslmode=require' },
      '/work'
    );

    expect(textOf(problemOf(made))).toContain(
      "why: it asks for TLS that checks nothing on another machine's server"
    );
    expect(textOf(problemOf(made))).toContain(
      'use sslmode=verify-full, or a database on localhost.'
    );
    expect(textOf(problemOf(made))).not.toContain('secret-pw');
  });
});

describe('noGitProblem', () => {
  test('says there is no git on the PATH and to install it', () => {
    expect(textOf(noGitProblem())).toBe(
      'git could not be run | why: there is no git on the PATH | install git.'
    );
  });
});

describe('unknownRefProblem', () => {
  test('names the ref and the option it was given in', () => {
    const problem = unknownRefProblem('nope', '--base', false);

    expect(plain(problem.what)).toBe('nope names no commit here');
    expect(problem.what).toContainEqual({ text: 'nope', style: 'name' });
    expect(problem.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['ref', 'nope'],
      ['option', '--base']
    ]);
  });

  test('leaves out the option when it is not known', () => {
    expect(unknownRefProblem('nope', undefined, false).fields).toEqual([
      { label: 'ref', value: ['nope'] }
    ]);
  });

  test('says to fetch the full history only for a shallow clone', () => {
    expect(plain(unknownRefProblem('nope', '--base', true).next)).toBe(
      'in CI, fetch the full history (actions/checkout with fetch-depth: 0).'
    );
    expect(plain(unknownRefProblem('nope', '--base', false).next)).not.toContain('fetch-depth');
  });

  test('says where to look for the right name in a repository that has its whole history', () => {
    expect(plain(unknownRefProblem('nope', '--base', false).next)).toBe(
      'git branch -a lists the branches, git log the commits.'
    );
  });
});
