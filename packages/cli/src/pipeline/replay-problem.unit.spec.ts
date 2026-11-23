// `replayProblemOf`: every way a replay can stop, said as a problem of the run: which command
// failed and how it ended, at which commit and by which name, the end of its output or that it
// printed nothing, and what to do; a database that isn't empty or can't be read; a commit git can't
// check out; `noTablesProblem`: a migrate command that made no tables, with the commits, the
// variable and the page; `limitWords`: a time limit said in the unit `--time-limit` takes, minutes,
// and in seconds when it is not a whole number of minutes

import { describe, expect, test } from 'bun:test';

import { plain, say } from '@bfloo/words';

import type { ReplayProblem } from '../replay/types.ts';
import { limitWords, noTablesProblem, replayProblemOf } from './replay-problem.ts';
import type { ReplayNames } from './types.ts';

// What the base and the head are called in these specs
const NAMES: ReplayNames = { base: 'main', startWord: 'base', head: 'drop-nickname' };

// A failed migrate command at the base, which a spec changes a part of
function failed(rest: Partial<Extract<ReplayProblem, { found: 'command' }>> = {}): ReplayProblem {
  return {
    found: 'command',
    step: 'migrate',
    at: 'base',
    ref: 'ea37cc3aabbccddeeff00112233445566778899a',
    command: 'bun run scripts/nope.ts',
    ended: { found: 'exit', code: 1 },
    output: 'error: Module not found "scripts/nope.ts"',
    ...rest
  };
}

// The fields of a problem as label and plain text pairs
function fieldsOf(problem: ReturnType<typeof replayProblemOf>): string[][] {
  return (problem.fields ?? []).map(({ label, value }) => [label, plain(value)]);
}

describe('replayProblemOf: a command that failed', () => {
  test('says the owner’s mockup: the command, the commit as hash and name, how it ended', () => {
    const problem = replayProblemOf(failed(), NAMES);

    expect(plain(problem.what)).toBe('the migrate command failed at the base commit');
    expect(fieldsOf(problem)).toEqual([
      ['command', 'bun run scripts/nope.ts'],
      ['commit', 'ea37cc3 (main)'],
      ['ended', 'exit code 1']
    ]);
    expect(problem.output).toEqual({
      heading: 'The end of its output',
      lines: ['error: Module not found "scripts/nope.ts"'],
      keep: 20
    });
    expect(plain(problem.next)).toBe('run the command in a clean checkout of main to see why.');
  });

  test('marks the command as a command, and the commit’s name for the next step as a name', () => {
    const problem = replayProblemOf(failed(), NAMES);

    expect(problem.fields?.[0]?.value).toEqual([
      { text: 'bun run scripts/nope.ts', style: 'command' }
    ]);
    expect(problem.next).toContainEqual({ text: 'main', style: 'name' });
  });

  test('says the install command, and the head by the name it is shown by', () => {
    const problem = replayProblemOf(failed({ step: 'install', at: 'head' }), NAMES);

    expect(plain(problem.what)).toBe('the install command failed at the head commit');
    expect(fieldsOf(problem)[1]).toEqual(['commit', 'ea37cc3 (drop-nickname)']);
    expect(plain(problem.next)).toBe(
      'run the command in a clean checkout of drop-nickname to see why.'
    );
  });

  test('calls the start commit by the word of the option that gave it', () => {
    const problem = replayProblemOf(failed({ step: 'install' }), {
      ...NAMES,
      startWord: 'deployed'
    });

    expect(plain(problem.what)).toBe('the install command failed at the deployed commit');
  });

  test('says a command that ran past its limit did, and says how to raise it', () => {
    const problem = replayProblemOf(
      failed({ ended: { found: 'timed_out', limit: 60_000 } }),
      NAMES
    );

    expect(fieldsOf(problem)[2]).toEqual(['ended', 'past its time limit of 1 minute']);
    expect(plain(problem.next)).toBe('make it finish sooner, or raise --time-limit.');
  });

  test('says the signal that ended a command, or a signal when none is named', () => {
    const named = replayProblemOf(failed({ ended: { found: 'signal', signal: 'SIGKILL' } }), NAMES);
    const unnamed = replayProblemOf(failed({ ended: { found: 'signal', signal: null } }), NAMES);

    expect(fieldsOf(named)[2]).toEqual(['ended', 'a signal (SIGKILL)']);
    expect(fieldsOf(unnamed)[2]).toEqual(['ended', 'a signal']);
  });

  test('says a command stopped because the run was interrupted, and to run it again', () => {
    const problem = replayProblemOf(failed({ ended: { found: 'interrupted' } }), NAMES);

    expect(fieldsOf(problem)[2]).toEqual(['ended', 'stopped, as the run was interrupted']);
    expect(plain(problem.next)).toBe('run it again.');
  });

  test('says a command that printed nothing did, in a field, with no output block', () => {
    const problem = replayProblemOf(failed({ output: '' }), NAMES);

    expect(fieldsOf(problem).at(-1)).toEqual(['printed', 'nothing']);
    expect(problem.output?.lines).toEqual([]);
  });

  test('says a command whose output is only escape codes printed nothing too', () => {
    const problem = replayProblemOf(failed({ output: '\x1b[0m' }), NAMES);

    expect(fieldsOf(problem).at(-1)).toEqual(['printed', 'nothing']);
    expect(problem.output?.lines).toEqual([]);
  });

  test('gives every line of the output, which the error cuts to the last 20', () => {
    const output = Array.from({ length: 25 }, (_, index) => `${index + 1}`).join('\n');

    const problem = replayProblemOf(failed({ output }), NAMES);

    expect(problem.output?.lines).toHaveLength(25);
    expect(problem.output?.keep).toBe(20);
  });

  test('shows a commit given by its name alone as it is, with no repeated name', () => {
    const problem = replayProblemOf(failed({ ref: 'main' }), NAMES);

    expect(fieldsOf(problem)[1]).toEqual(['commit', 'main']);
  });
});

describe('replayProblemOf: the other ways a replay stops', () => {
  test('says a database that isn’t empty, naming it and its place, never an address with a user', () => {
    const problem = replayProblemOf(
      { found: 'not_empty', database: 'scratch', place: 'localhost:5432', tables: 2 },
      NAMES
    );

    expect(plain(problem.what)).toBe('the throwaway database is not empty');
    expect(fieldsOf(problem)).toEqual([
      ['database', 'scratch'],
      ['address', 'localhost:5432'],
      ['holds', '2 tables']
    ]);
    expect(plain(problem.next)).toBe(
      'set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database: the replay runs your migrations on it.'
    );
  });

  test('says one table in the singular', () => {
    const problem = replayProblemOf(
      { found: 'not_empty', database: 'd', place: 'h:1', tables: 1 },
      NAMES
    );

    expect(fieldsOf(problem)[2]).toEqual(['holds', 'a table']);
  });

  test('says a database that could not be read, with the reason as it was given', () => {
    const problem = replayProblemOf(
      {
        found: 'unreadable',
        why: say`localhost:1 refused the connection`
      },
      NAMES
    );

    expect(plain(problem.what)).toBe('the throwaway database could not be read');
    expect(fieldsOf(problem)).toEqual([['why', 'localhost:1 refused the connection']]);
  });

  test('says there is no git, and to install it', () => {
    const problem = replayProblemOf({ found: 'no_git' }, NAMES);

    expect(plain(problem.what)).toBe('git could not be run');
    expect(plain(problem.next)).toBe('install git.');
  });

  test('says a ref that names no commit, with where to look for the right name', () => {
    const problem = replayProblemOf({ found: 'missing', ref: 'gone' }, NAMES);

    expect(plain(problem.what)).toBe('gone names no commit here');
    expect(plain(problem.next)).toBe('git branch -a lists the branches, git log the commits.');
  });

  test('says a checkout git could not make, with git’s words, and to check the repository', () => {
    const problem = replayProblemOf({ found: 'checkout_failed', message: 'disk full' }, NAMES);

    expect(plain(problem.what)).toBe('git could not check out the commits');
    expect(fieldsOf(problem)).toEqual([['why', 'disk full']]);
    expect(plain(problem.next)).toBe('check the repository with git fsck, then run it again.');
  });
});

describe('limitWords', () => {
  test.each([
    [600_000, '10 minutes'],
    [120_000, '2 minutes'],
    [2_147_460_000, '35791 minutes']
  ])('says %p milliseconds in minutes', (limit, words) => {
    expect(limitWords(limit)).toBe(words);
  });

  test('says one minute in the singular', () => {
    expect(limitWords(60_000)).toBe('1 minute');
  });

  test.each([
    [1000, '1 s'],
    [90_000, '90 s'],
    [61_000, '61 s'],
    [1500, '1.5 s']
  ])('falls back to seconds, never a fraction of a minute, for %p milliseconds', (limit, words) => {
    expect(limitWords(limit)).toBe(words);
  });
});

// The input of a run whose migrate command made no tables, as the shared step has it
const NO_TABLES = {
  command: 'true',
  base: { name: 'main', commit: '8db28d1aabbccddeeff00112233445566778899a' },
  head: { name: 'change', commit: '8d71a90aabbccddeeff00112233445566778899a' }
};

describe('noTablesProblem', () => {
  test('says the approved words: the command, both commits as the report names them, how it ended', () => {
    const problem = noTablesProblem(NO_TABLES);

    expect(plain(problem.what)).toBe('the migrate command made no tables');
    expect(fieldsOf(problem)).toEqual([
      ['command', 'true'],
      ['commits', 'main 8db28d1 and change 8d71a90'],
      ['ended', 'exit code 0 at both']
    ]);
  });

  test('marks the command as a command', () => {
    expect(noTablesProblem(NO_TABLES).fields?.[0]?.value).toEqual([
      { text: 'true', style: 'command' }
    ]);
  });

  test('names DATABASE_URL in the next step when no variable was given, marked as a variable', () => {
    const problem = noTablesProblem(NO_TABLES);

    expect(plain(problem.next)).toBe(
      'check that the command runs your migrations on the database in DATABASE_URL.'
    );
    expect(problem.next).toContainEqual({ text: 'DATABASE_URL', style: 'variable' });
  });

  test('names the variable the run used, as --url-variable gave it', () => {
    const problem = noTablesProblem({ ...NO_TABLES, urlVariable: 'MIGRATIONS_URL' });

    expect(plain(problem.next)).toContain('the database in MIGRATIONS_URL.');
  });

  test('links the page that tells what a migrate command must do', () => {
    expect(noTablesProblem(NO_TABLES).see).toEqual({
      see: 'See what a migrate command must do:',
      url: 'https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/migrate-command.md'
    });
  });

  test('shows a commit by its hash alone when that is the name it was given', () => {
    const problem = noTablesProblem({
      ...NO_TABLES,
      base: { name: '8db28d1', commit: '8db28d1aabbccddeeff00112233445566778899a' }
    });

    expect(fieldsOf(problem)[1]).toEqual(['commits', '8db28d1 and change 8d71a90']);
  });
});
