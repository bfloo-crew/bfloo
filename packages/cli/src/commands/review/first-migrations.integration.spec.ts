// `bfloo review` when the team's command fails at a base that has no migrations yet (as of
// 2026-12-04), against the run's PostgreSQL 16 and real git repositories: the sentence about first
// migrations and the link to the manual's section are in the terminal, in `--json` and in the pull
// request comment, for the migrate command and for the install command, and in no other case: not
// when the base already holds a migration, nor when the head holds none, nor at the head. Also
// `bfloo gate`'s sentence for a deployed commit with none, a git-history guard run in the gate's
// small environment, and, with a recording git, that a replay that passes lists no tree

import { describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment,
  tempFolder
} from '@bfloo/test-harness';

import { MANUAL_FOLDER } from '../../manual/constants.ts';
import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { SOUND } from '../../test/config.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// The sentence a command that failed at a base with no migrations is told
const SENTENCE = 'If these are your first migrations, main~1 has none to run yet.';

// The link after it, with the words that lead it
const LINK = `See what to do when the base has no migrations yet: ${MANUAL_FOLDER}migrate-command.md#when-the-base-has-no-migrations-yet`;

// A repository whose `main~1` holds these files and `main` these, with the project's config in the
// first
function repoWith(base: Readonly<Record<string, string>>, head: Readonly<Record<string, string>>) {
  const repo = createRepo();
  const commit = (files: Readonly<Record<string, string>>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'commit');
  };
  commit({ 'bfloo/config.yaml': SOUND, ...base });
  commit(head);
  return repo;
}

// A pull request that brings the project's first migration
const FIRST = () => repoWith({ 'notes.txt': 'one' }, { 'migrations/001.sql': 'SELECT 1;' });

// A pull request that adds to a project's migrations
const LATER = () =>
  repoWith({ 'migrations/001.sql': 'SELECT 1;' }, { 'migrations/002.sql': 'SELECT 1;' });

// The address of a test's database, as a person's CI would set it
function urlOf({ user, password, host, port, database }: DatabaseConnection): string {
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

// `bfloo review` of `main~1` and `main` in a repository, with a migrate command and more
// arguments, as a person reads its outcome
async function reviewing(
  repo: string,
  connection: DatabaseConnection,
  migrate: string,
  ...more: string[]
) {
  const outcome = await run(
    ['review', '--base', 'main~1', '--head', 'main', '--migrate', migrate, ...more],
    COMMANDS,
    { cwd: repo, shell: { ...gitEnvironment(), BFLOO_REPLAY_DATABASE_URL: urlOf(connection) } }
  );
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

// The test migrator's file, by its absolute path
const MIGRATOR = join(import.meta.dirname, '../../test/migrator.fixtures.ts');

// The command that runs the test migrator, with the bun that runs the tests
const MIGRATE = `"${process.execPath}" "${MIGRATOR}"`;

// `bfloo gate` of `main~1` and `main` in a repository, against an empty target, with a migrate
// command, as a person reads its outcome. The gate gives its commands a small environment alone,
// so a command that runs here runs as a gate runs it
async function gating(repo: string, connection: DatabaseConnection, migrate: string) {
  const target = await freshDatabase();
  const outcome = await run(
    ['gate', '--env', 'local', '--deployed', 'main~1', '--head', 'main', '--migrate', migrate],
    COMMANDS,
    {
      cwd: repo,
      shell: {
        ...gitEnvironment(),
        BFLOO_REPLAY_DATABASE_URL: urlOf(connection),
        DATABASE_URL: urlOf(target.connection)
      }
    }
  );
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

// A git that writes each call's arguments, one line a call, to a log and runs the real one: the
// folder to put first on a `PATH`, and the calls so far
function recordingGit() {
  const folder = tempFolder();
  const log = join(folder, 'calls.log');
  const real = Bun.which('git', { PATH: gitEnvironment().PATH });
  if (real === null) throw new Error('The test could not find git.');
  writeFileSync(join(folder, 'git'), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${real}" "$@"\n`);
  chmodSync(join(folder, 'git'), 0o755);
  return {
    folder,
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [])
  };
}

// `bfloo review` of `main~1` and `main` in a repository with the recording git first on the
// `PATH`: the outcome's exit code, and the calls git got
async function reviewedWithRecordingGit(
  repo: string,
  connection: DatabaseConnection,
  migrate: string
) {
  const recorded = recordingGit();
  const outcome = await run(
    ['review', '--base', 'main~1', '--head', 'main', '--migrate', migrate],
    COMMANDS,
    {
      cwd: repo,
      shell: {
        ...gitEnvironment(),
        PATH: `${recorded.folder}:${gitEnvironment().PATH}`,
        BFLOO_REPLAY_DATABASE_URL: urlOf(connection)
      }
    }
  );
  return { exitCode: outcome.exitCode, calls: recorded.calls().join('\n') };
}

describePostgres("the run's server", () => {
  describe('bfloo gate, a command that fails at a deployed commit with no migrations', () => {
    test('names the deployed commit in the sentence, and links the manual', async () => {
      const { connection } = await freshDatabase();

      const outcome = await gating(FIRST(), connection, 'exit 3');

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('the migrate command failed at the deployed commit');
      expect(outcome.stderr).toContain(SENTENCE);
      expect(outcome.stderr).toEndWith(`${LINK}\n`);
    });
  });

  describe('bfloo gate, a git-history guard in the migrate command', () => {
    test('skips the tool at the deployed commit and runs it at the head, with the small environment', async () => {
      const { connection } = await freshDatabase();
      const guarded = `if [ -n "$(git log -1 --format=%h -- "migrations/*.sql")" ]; then ${MIGRATE}; fi`;
      const repo = repoWith(
        { 'notes.txt': 'one' },
        { 'migrations/001.sql': 'CREATE TABLE users (id integer PRIMARY KEY);' }
      );

      const outcome = await gating(repo, connection, guarded);

      expect(outcome.stderr).not.toContain('could not be made');
      expect(outcome.stderr).not.toContain('made no tables');
      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain('  + users   table added\n');
    });
  });

  describe('bfloo review, what a replay lists of the trees', () => {
    test('lists no tree for a replay that passes', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewedWithRecordingGit(LATER(), connection, MIGRATE);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.calls).not.toBe('');
      expect(outcome.calls).not.toContain('--full-tree');
    });

    test('lists them for a command that fails at the base, which the recording sees', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewedWithRecordingGit(FIRST(), connection, 'exit 3');

      expect(outcome.exitCode).toBe(4);
      expect(outcome.calls).toContain('--full-tree');
    });
  });

  describe('bfloo review, a command that fails at a base with no migrations', () => {
    test('says it in the terminal for the migrate command, and links the manual', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(FIRST(), connection, 'exit 3');

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toEndWith(
        `  Next: run the command in a clean checkout of main~1 to see why. ${SENTENCE}\n  ${LINK}\n`
      );
    });

    test('says it for the install command too', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(FIRST(), connection, 'true', '--install', 'exit 5');

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('the install command failed at the base commit');
      expect(outcome.stderr).toContain(SENTENCE);
      expect(outcome.stderr).toEndWith(`${LINK}\n`);
    });

    test('says it in --json, in the problem’s message', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(FIRST(), connection, 'exit 3', '--json');
      const [problem] = JSON.parse(outcome.stdout).problems;

      expect(outcome.exitCode).toBe(4);
      expect(problem.kind).toBe('replay_failed');
      expect(problem.message).toContain(
        `Run the command in a clean checkout of main~1 to see why. ${SENTENCE} ${LINK}`
      );
    });

    test('says it in the pull request comment', async () => {
      const { connection } = await freshDatabase();
      const comment = join(tempFolder(), 'comment.md');

      const outcome = await reviewing(FIRST(), connection, 'exit 3', '--comment', comment);
      const text = readFileSync(comment, 'utf8');

      expect(outcome.exitCode).toBe(4);
      expect(text).toContain(
        '**Next:** run the command in a clean checkout of `main~1` to see why. If these are your first migrations, `main~1` has none to run yet.\n'
      );
      expect(text).toContain(`${LINK}\n`);
    });

    test('says nothing of it when the base already holds a migration', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(LATER(), connection, 'exit 3');

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toEndWith(
        '  Next: run the command in a clean checkout of main~1 to see why.\n'
      );
      expect(outcome.stderr).not.toContain('first migrations');
    });

    test('says nothing of it when the head holds no migration either', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'notes.txt': 'one' }, { 'notes.txt': 'two' });

      const outcome = await reviewing(repo, connection, 'exit 3');

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).not.toContain('first migrations');
      expect(outcome.stderr).not.toContain('when-the-base-has-no-migrations-yet');
    });

    test('says nothing of it for a command that fails at the head', async () => {
      const { connection } = await freshDatabase();
      const failsAtHead = 'if [ -f migrations/001.sql ]; then exit 3; fi';

      const outcome = await reviewing(FIRST(), connection, failsAtHead);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('the migrate command failed at the head commit');
      expect(outcome.stderr).not.toContain('first migrations');
    });
  });
});
