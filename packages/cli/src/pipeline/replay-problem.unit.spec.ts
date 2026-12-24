// `replayProblemOf`: every way a replay can stop, said as a problem of the run: which command
// failed and how it ended, at which commit and by which name, the end of its output or that it
// printed nothing, what a gate's command had (`environment`, after however it ended, and none for a
// review), and what to do; a database that isn't empty or can't be read; a commit git can't check
// out; `noTablesProblem`: a migrate command that made no tables, with the commits, the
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
  test('says what the designed layout holds: the command, the commit as hash and name, how it ended', () => {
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

  test('keeps the commit the command failed at, as the full hash, for the pull request comment', () => {
    expect(replayProblemOf(failed(), NAMES).commit).toBe(
      'ea37cc3aabbccddeeff00112233445566778899a'
    );
    expect(replayProblemOf(failed({ at: 'head', ref: 'b'.repeat(40) }), NAMES).commit).toBe(
      'b'.repeat(40)
    );
  });

  test('keeps no commit for a problem that is about none', () => {
    expect(replayProblemOf({ found: 'no_git' }, NAMES).commit).toBeUndefined();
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
      {
        found: 'not_empty',
        database: 'scratch',
        place: 'localhost:5432',
        tables: [
          { namespace: 'public', name: 'profiles' },
          { namespace: 'public', name: 'orders' }
        ]
      },
      NAMES
    );

    expect(plain(problem.what)).toBe('the throwaway database is not empty');
    expect(fieldsOf(problem)).toEqual([
      ['database', 'scratch'],
      ['address', 'localhost:5432'],
      ['holds', '2 tables in the schemas compared: public.profiles, public.orders']
    ]);
    expect(plain(problem.next)).toBe(
      'set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database: the replay runs your migrations on it.'
    );
  });

  test('says one table in the singular, with its name', () => {
    const problem = replayProblemOf(
      {
        found: 'not_empty',
        database: 'd',
        place: 'h:1',
        tables: [{ namespace: 'public', name: 'profiles' }]
      },
      NAMES
    );

    expect(fieldsOf(problem)[2]).toEqual([
      'holds',
      'a table in the schemas compared: public.profiles'
    ]);
  });

  test('names every table whole, however many, each marked as a name', () => {
    const tables = Array.from({ length: 30 }, (_, index) => ({
      namespace: 'app',
      name: `table_${index}`
    }));

    const problem = replayProblemOf(
      { found: 'not_empty', database: 'd', place: 'h:1', tables },
      NAMES
    );
    const holds = problem.fields?.find(({ label }) => label === 'holds')?.value ?? [];

    expect(plain(holds)).toContain('30 tables in the schemas compared: app.table_0, app.table_1,');
    expect(plain(holds)).toEndWith('app.table_29');
    expect(holds).toContainEqual({ text: 'app.table_29', style: 'name' });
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
    expect(plain(problem.next)).toBe(
      'check the address in BFLOO_REPLAY_DATABASE_URL, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.'
    );
  });

  test('says the connection’s own next step first when it gave one, and keeps the choice of leaving the variable unset (as of 2026-12-23)', () => {
    const problem = replayProblemOf(
      {
        found: 'unreadable',
        why: say`localhost:1 answered with an error: database "app" does not exist`,
        next: say`create it, or check the database's name`
      },
      NAMES
    );

    expect(fieldsOf(problem)).toEqual([
      ['why', 'localhost:1 answered with an error: database "app" does not exist']
    ]);
    expect(plain(problem.next)).toBe(
      "create it, or check the database's name, or leave BFLOO_REPLAY_DATABASE_URL unset for bfloo to start a throwaway PostgreSQL with Docker."
    );
    expect(problem.next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
  });

  test('keeps the pooler’s advice, not the connection’s, for a read that got no answer after the lock', () => {
    const problem = replayProblemOf(
      {
        found: 'unreadable',
        why: say`localhost:6432 didn't answer in time`,
        next: say`try again`,
        poolMayBeFull: true
      },
      NAMES
    );

    expect(plain(problem.next)).toStartWith('give the pooler a pool of two or more');
  });

  test('says a pooler may have no server connection free, and the two ways out, for a read that got no answer after the lock', () => {
    const problem = replayProblemOf(
      {
        found: 'unreadable',
        why: say`localhost:6432 didn't answer in time`,
        poolMayBeFull: true
      },
      NAMES
    );

    expect(plain(problem.what)).toBe('the throwaway database could not be read');
    expect(fieldsOf(problem)).toEqual([
      [
        'why',
        "localhost:6432 didn't answer in time, and a pooler may have no server connection free beside the one the run's lock holds"
      ]
    ]);
    expect(plain(problem.next)).toBe(
      "give the pooler a pool of two or more server connections for this database (PgBouncer's default_pool_size), or set BFLOO_REPLAY_DATABASE_URL to the database's direct address."
    );
    expect(problem.next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
    expect(problem.next).toContainEqual({ text: 'default_pool_size', style: 'key' });
  });

  test('says there is no git, and to install it', () => {
    const problem = replayProblemOf({ found: 'no_git' }, NAMES);

    expect(plain(problem.what)).toBe('git could not be run');
    expect(plain(problem.next)).toBe('install git.');
  });

  test('says a ref that names no commit, with where to look for the right name', () => {
    const problem = replayProblemOf({ found: 'missing', ref: 'gone' }, NAMES);

    expect(plain(problem.what)).toBe("'gone' names no commit here");
    expect(plain(problem.next)).toBe('git branch -a lists the branches, git log the commits.');
  });

  test('says a checkout git could not make, with git’s words, and to check the repository', () => {
    const problem = replayProblemOf({ found: 'checkout_failed', message: 'disk full' }, NAMES);

    expect(plain(problem.what)).toBe('git could not check out the commits');
    expect(fieldsOf(problem)).toEqual([['why', 'disk full']]);
    expect(plain(problem.next)).toBe('check the repository with git fsck, then run it again.');
  });
});

// What a gate's commands were given, as the gate tells the shared step
const GIVEN = { names: ['PATH', 'HOME', 'LANG', 'CI', 'DATABASE_URL'], notSet: [] };

// The words the gate's `environment` field says for the names above
const GIVEN_WORDS = 'PATH, HOME, LANG, CI and DATABASE_URL; pass more with --pass-env';

describe('replayProblemOf, what a gate’s command had', () => {
  test.each([
    { ended: { found: 'exit', code: 1 } as const, name: 'an exit code' },
    { ended: { found: 'timed_out', limit: 600_000 } as const, name: 'the time limit' },
    { ended: { found: 'signal', signal: 'SIGKILL' } as const, name: 'a signal' },
    { ended: { found: 'interrupted' } as const, name: 'an interrupt' }
  ])('says it after how the command ended, whatever the end: $name', ({ ended }) => {
    const problem = replayProblemOf(failed({ ended }), NAMES, GIVEN);

    expect(fieldsOf(problem).map(([label]) => label)).toEqual([
      'command',
      'commit',
      'ended',
      'environment'
    ]);
    expect(fieldsOf(problem).at(-1)).toEqual(['environment', GIVEN_WORDS]);
  });

  test('says it after `printed` when the command printed nothing', () => {
    const problem = replayProblemOf(failed({ output: '' }), NAMES, GIVEN);

    expect(fieldsOf(problem).map(([label]) => label)).toEqual([
      'command',
      'commit',
      'ended',
      'printed',
      'environment'
    ]);
  });

  test('marks each name as a variable and --pass-env as a command, and holds no value', () => {
    const field = replayProblemOf(failed(), NAMES, GIVEN).fields?.at(-1)?.value;

    expect(field).toContainEqual({ text: 'PATH', style: 'variable' });
    expect(field).toContainEqual({ text: 'DATABASE_URL', style: 'variable' });
    expect(field).toContainEqual({ text: '--pass-env', style: 'command' });
  });

  test('says the name of a variable asked for with --pass-env and not set', () => {
    const problem = replayProblemOf(failed(), NAMES, {
      names: ['PATH', 'DATABASE_URL'],
      notSet: ['NPM_TOKEN']
    });

    expect(fieldsOf(problem).at(-1)).toEqual([
      'environment',
      'PATH and DATABASE_URL; NPM_TOKEN is not set; pass more with --pass-env'
    ]);
  });

  test('says two or more as not set, in the order given', () => {
    const problem = replayProblemOf(failed(), NAMES, {
      names: ['PATH', 'DATABASE_URL'],
      notSet: ['NPM_TOKEN', 'HTTPS_PROXY']
    });

    expect(fieldsOf(problem).at(-1)).toEqual([
      'environment',
      'PATH and DATABASE_URL; NPM_TOKEN and HTTPS_PROXY are not set; pass more with --pass-env'
    ]);
  });

  test('says nothing of it when the caller tells nothing, as a review does', () => {
    const problem = replayProblemOf(failed(), NAMES);

    expect(fieldsOf(problem).map(([label]) => label)).not.toContain('environment');
  });

  test('says nothing of it for a problem that names no command', () => {
    const labels = (problem: ReplayProblem) =>
      replayProblemOf(problem, NAMES, GIVEN).fields?.map(({ label }) => label);

    expect(labels({ found: 'no_git' })).toEqual(['why']);
    expect(labels({ found: 'checkout_failed', message: 'disk full' })).toEqual(['why']);
    expect(labels({ found: 'missing', ref: 'gone' })).not.toContain('environment');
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

  test('blanks the password of an address in the command line, as the output of a command is', () => {
    const problem = noTablesProblem({
      ...NO_TABLES,
      command: 'migrate --to postgres://app:s3cret-pw@db.example.com/app'
    });

    expect(fieldsOf(problem)[0]).toEqual([
      'command',
      'migrate --to postgres://app:***@db.example.com/app'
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
      url: 'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/migrate-command.md'
    });
  });

  test('shows a commit by its hash alone when that is the name it was given', () => {
    const problem = noTablesProblem({
      ...NO_TABLES,
      base: { name: '8db28d1', commit: '8db28d1aabbccddeeff00112233445566778899a' }
    });

    expect(fieldsOf(problem)[1]).toEqual(['commits', '8db28d1 and change 8d71a90']);
  });

  test('says what the command made that the config does not list, between how it ended and the environment', () => {
    const gate = noTablesProblem({
      ...NO_TABLES,
      given: GIVEN,
      made: { unlisted: ['drizzle'], listed: ['public'] }
    });

    expect(fieldsOf(gate).map(([label]) => label)).toEqual([
      'command',
      'commits',
      'ended',
      'made',
      'environment'
    ]);
    expect(fieldsOf(gate)[3]).toEqual(['made', 'schema drizzle, which the config does not list']);
  });

  test('marks each schema made as a name, and reads several as a list ending in or in the next step', () => {
    const problem = noTablesProblem({
      ...NO_TABLES,
      made: { unlisted: ['audit', 'drizzle'], listed: ['app', 'public'] }
    });

    expect(problem.fields?.[3]?.value).toContainEqual({ text: 'audit', style: 'name' });
    expect(plain(problem.next)).toBe(
      'the command ran, but made nothing in the schemas the config lists (app and public). Check that it found your migrations. If they make things in audit or drizzle, list them under schemas in bfloo/config.yaml.'
    );
    expect(problem.next).toContainEqual({ text: 'bfloo/config.yaml', style: 'path' });
    expect(problem.next).toContainEqual({ text: 'schemas', style: 'key' });
  });

  test('does not claim the migrations ran, only the command', () => {
    const problem = noTablesProblem({
      ...NO_TABLES,
      made: { unlisted: ['drizzle'], listed: ['public'] }
    });

    expect(plain(problem.next)).not.toMatch(/migrations ran|ran your migrations/);
    expect(plain(problem.next)).toMatch(/^the command ran, but made nothing/);
  });

  test('says what a gate’s command had after how it ended, and nothing of it for a review', () => {
    const gate = noTablesProblem({ ...NO_TABLES, given: GIVEN });

    expect(fieldsOf(gate).at(-1)).toEqual(['environment', GIVEN_WORDS]);
    expect(fieldsOf(gate).map(([label]) => label)).toEqual([
      'command',
      'commits',
      'ended',
      'environment'
    ]);
    expect(fieldsOf(noTablesProblem(NO_TABLES)).map(([label]) => label)).toEqual([
      'command',
      'commits',
      'ended'
    ]);
  });
});

// What a failed migrate command is told on a recognised pooler, besides its own next step
// (as of 2026-11-28)
const HINT = (pooler: string, give = "Give the database's direct address there.") =>
  ` The address in BFLOO_REPLAY_DATABASE_URL is ${pooler}, a transaction pooler, which keeps no session, and many migrate tools take session-level advisory locks, which need one. ${give}`;

// What Supabase's hint asks for: its direct address is IPv6 only, so its session pooler too
const SUPABASE_GIVE =
  "Give the database's direct address there, or its session pooler (the same host on port 5432).";

describe('replayProblemOf: the hint of a direct address, on a transaction pooler', () => {
  test("adds it to a failed migrate command's next step on Neon's pooled host", () => {
    const problem = replayProblemOf(failed(), NAMES, undefined, { pooler: 'neon' });

    expect(plain(problem.next)).toBe(
      `run the command in a clean checkout of main to see why.${HINT("Neon's pooled host")}`
    );
    expect(problem.next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
  });

  test("adds it on Supabase's pooler on port 6543, naming it", () => {
    const problem = replayProblemOf(failed(), NAMES, undefined, { pooler: 'supabase' });

    expect(plain(problem.next)).toBe(
      `run the command in a clean checkout of main to see why.${HINT("Supabase's pooler on port 6543", SUPABASE_GIVE)}`
    );
  });

  test('adds it after the time limit’s next step for a command that ran past it, and after a signal', () => {
    const slow = replayProblemOf(
      failed({ ended: { found: 'timed_out', limit: 600_000 } }),
      NAMES,
      undefined,
      { pooler: 'neon' }
    );
    const killed = replayProblemOf(
      failed({ ended: { found: 'signal', signal: 'SIGKILL' } }),
      NAMES,
      undefined,
      { pooler: 'neon' }
    );

    expect(plain(slow.next)).toBe(
      `make it finish sooner, or raise --time-limit.${HINT("Neon's pooled host")}`
    );
    expect(plain(killed.next)).toStartWith('run the command in a clean checkout of main');
    expect(plain(killed.next)).toEndWith(HINT("Neon's pooled host"));
  });

  test('adds nothing for the install command, even on a pooler', () => {
    const problem = replayProblemOf(failed({ step: 'install' }), NAMES, undefined, {
      pooler: 'neon'
    });

    expect(plain(problem.next)).toBe('run the command in a clean checkout of main to see why.');
  });

  test('adds nothing for a command that was only interrupted', () => {
    const problem = replayProblemOf(failed({ ended: { found: 'interrupted' } }), NAMES, undefined, {
      pooler: 'neon'
    });

    expect(plain(problem.next)).toBe('run it again.');
  });

  test('adds nothing when the address is no pooler bfloo recognises, and changes no field', () => {
    const plainProblem = replayProblemOf(failed(), NAMES);
    const pooled = replayProblemOf(failed(), NAMES, undefined, { pooler: 'neon' });

    expect(plain(plainProblem.next)).toBe(
      'run the command in a clean checkout of main to see why.'
    );
    expect(pooled.fields).toEqual(plainProblem.fields);
    expect(pooled.what).toEqual(plainProblem.what);
  });
});

// The sentence a command that failed at a base with no migrations yet is told, after the usual
// next step (as of 2026-12-04)
const FIRST = ' If these are your first migrations, main has none to run yet.';

// What a failed command's link is, when the migrations are first ones
const FIRST_SEE = {
  see: 'See what to do when the base has no migrations yet:',
  url: 'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/migrate-command.md#when-the-base-has-no-migrations-yet'
};

describe('replayProblemOf: the base has no migrations yet', () => {
  test.each(['install', 'migrate'] as const)(
    'says the %s command may have none to run, and links the manual, when it failed at the base with an exit code',
    (step) => {
      const problem = replayProblemOf(failed({ step }), NAMES, undefined, {
        firstMigrations: true
      });

      expect(plain(problem.next)).toBe(
        `run the command in a clean checkout of main to see why.${FIRST}`
      );
      expect(problem.see).toEqual(FIRST_SEE);
    }
  );

  test('marks the start commit as a name in both places', () => {
    const problem = replayProblemOf(failed(), NAMES, undefined, { firstMigrations: true });

    expect(problem.next.filter((word) => typeof word !== 'string' && word.text === 'main')).toEqual(
      [
        { text: 'main', style: 'name' },
        { text: 'main', style: 'name' }
      ]
    );
  });

  test('puts the pooler’s hint after it, for the migrate command only', () => {
    const migrate = replayProblemOf(failed(), NAMES, undefined, {
      firstMigrations: true,
      pooler: 'neon'
    });
    const install = replayProblemOf(failed({ step: 'install' }), NAMES, undefined, {
      firstMigrations: true,
      pooler: 'neon'
    });

    expect(plain(migrate.next)).toBe(
      `run the command in a clean checkout of main to see why.${FIRST}${HINT("Neon's pooled host")}`
    );
    expect(plain(install.next)).toBe(
      `run the command in a clean checkout of main to see why.${FIRST}`
    );
  });

  test.each([
    ['a time limit', { found: 'timed_out', limit: 600_000 }],
    ['a signal', { found: 'signal', signal: 'SIGKILL' }],
    ['an interrupt', { found: 'interrupted' }]
  ] as const)('says nothing of it after %s, and has no link', (_, ended) => {
    const problem = replayProblemOf(failed({ ended }), NAMES, undefined, {
      firstMigrations: true
    });

    expect(plain(problem.next)).not.toContain('first migrations');
    expect(problem.see).toBeUndefined();
  });

  test.each(['install', 'migrate'] as const)(
    'says nothing of it at the head, when the %s command failed',
    (step) => {
      const problem = replayProblemOf(failed({ step, at: 'head' }), NAMES, undefined, {
        firstMigrations: true
      });

      expect(plain(problem.next)).toBe(
        'run the command in a clean checkout of drop-nickname to see why.'
      );
      expect(problem.see).toBeUndefined();
    }
  );

  test('says nothing of it when the migrations are not first ones, or the fact is not given', () => {
    const no = replayProblemOf(failed(), NAMES, undefined, { firstMigrations: false });
    const left = replayProblemOf(failed(), NAMES);

    expect(plain(no.next)).toBe('run the command in a clean checkout of main to see why.');
    expect(no.see).toBeUndefined();
    expect(left.see).toBeUndefined();
  });

  test('names the deployed commit for a gate, as the rest of the problem does', () => {
    const problem = replayProblemOf(
      failed(),
      { base: 'v1.2', startWord: 'deployed', head: 'drop-nickname' },
      undefined,
      { firstMigrations: true }
    );

    expect(plain(problem.what)).toBe('the migrate command failed at the deployed commit');
    expect(plain(problem.next)).toBe(
      'run the command in a clean checkout of v1.2 to see why. If these are your first migrations, v1.2 has none to run yet.'
    );
  });
});

describe('replayProblemOf: the head failed after the base was taken as empty', () => {
  // The sentence for a base whose `step` command failed with exit code 3
  const TOO = (step: string) =>
    ` The ${step} command failed at main too (exit code 3), which has no migrations yet: anything it made there is still in the throwaway database.`;

  test.each(['install', 'migrate'] as const)(
    'says the base’s %s command failed too, after the usual next step',
    (step) => {
      const problem = replayProblemOf(
        failed({ at: 'head', baseTakenAsEmpty: { step, code: 3 } }),
        NAMES
      );

      expect(plain(problem.next)).toBe(
        `run the command in a clean checkout of drop-nickname to see why.${TOO(step)}`
      );
    }
  );

  test('names the start commit as a name, and the deployed commit for a gate', () => {
    const problem = replayProblemOf(
      failed({ at: 'head', baseTakenAsEmpty: { step: 'migrate', code: 3 } }),
      { base: 'v1.2', startWord: 'deployed', head: 'drop-nickname' }
    );

    expect(plain(problem.next)).toContain('The migrate command failed at v1.2 too (exit code 3)');
    expect(problem.next).toContainEqual({ text: 'v1.2', style: 'name' });
  });

  test('comes after the usual sentence for a head that ran past its time limit', () => {
    const problem = replayProblemOf(
      failed({
        at: 'head',
        ended: { found: 'timed_out', limit: 600_000 },
        baseTakenAsEmpty: { step: 'migrate', code: 3 }
      }),
      NAMES
    );

    expect(plain(problem.next)).toBe(
      `make it finish sooner, or raise --time-limit.${TOO('migrate')}`
    );
  });

  test('says nothing of it when the base ran well', () => {
    const problem = replayProblemOf(failed({ at: 'head' }), NAMES);

    expect(plain(problem.next)).toBe(
      'run the command in a clean checkout of drop-nickname to see why.'
    );
  });
});

describe('replayProblemOf: a replay the caller stopped', () => {
  test('says it was stopped and to run it again, for a caller that has no better words', () => {
    const problem = replayProblemOf({ found: 'stopped' }, NAMES);

    expect(plain(problem.what)).toBe('the replay was stopped before it finished');
    expect(plain(problem.next)).toBe('run it again.');
  });
});
