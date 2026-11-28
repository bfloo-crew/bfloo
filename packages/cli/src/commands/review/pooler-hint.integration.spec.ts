// `bfloo review` when the team's command fails on an address that is no transaction pooler bfloo
// recognises (as of 2026-11-28), against the run's PostgreSQL 16 at its own address: the failure's
// next step is what it always was, with no word of a direct address, as text and as `--json`,
// whose problem has no field beyond `kind` and `message`. The same failure on a recognised pooler
// is in `pipeline/replaying-pooler.integration.spec.ts`: no Neon or Supabase pooler is reachable
// from a spec, and a host name that is not the machine's own can't be connected to, so the
// recogniser is a fake there, which the commands can't be given

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment
} from '@bfloo/test-harness';

import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { SOUND } from '../../test/config.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// A repository of a pull request that adds a table: the project's config, a base migration and a
// head one
function addingATable(): string {
  const repo = createRepo();
  const commit = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'commit');
  };
  commit('bfloo/config.yaml', SOUND);
  commit('migrations/001.sql', 'CREATE TABLE users (id integer PRIMARY KEY);');
  commit('migrations/002.sql', 'CREATE TABLE posts (id integer PRIMARY KEY);');
  return repo;
}

// The address of a test's database, as a person's CI would set it
function urlOf({ user, password, host, port, database }: DatabaseConnection): string {
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

// `bfloo review` of `main~1` and `main` with a migrate command that fails with exit code 3, and
// more arguments, as a person reads its outcome
async function failing(connection: DatabaseConnection, ...more: string[]) {
  const outcome = await run(
    ['review', '--base', 'main~1', '--head', 'main', '--migrate', 'exit 3', ...more],
    COMMANDS,
    {
      cwd: addingATable(),
      shell: { ...gitEnvironment(), BFLOO_REPLAY_DATABASE_URL: urlOf(connection) }
    }
  );
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

describePostgres("the run's server", () => {
  describe('bfloo review, a failed command on an address that is no recognised pooler', () => {
    test('says what to do about the migrate command and nothing of a direct address', async () => {
      const { connection } = await freshDatabase();

      const outcome = await failing(connection);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toContain(
        '✗ bfloo review could not be made: the migrate command failed at the base commit\n'
      );
      expect(outcome.stderr).toEndWith(
        'Next: run the command in a clean checkout of main~1 to see why.\n'
      );
      expect(outcome.stderr).not.toContain('direct address');
    });

    test('says nothing of a direct address for the install command either', async () => {
      const { connection } = await freshDatabase();

      const outcome = await failing(connection, '--install', 'exit 5');

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('the install command failed at the base commit');
      expect(outcome.stderr).not.toContain('direct address');
    });

    test('carries it in no field of the --json problem: a kind and a message, as before', async () => {
      const { connection } = await freshDatabase();

      const outcome = await failing(connection, '--json');
      const [problem] = JSON.parse(outcome.stdout).problems;

      expect(outcome.exitCode).toBe(4);
      expect(Object.keys(problem).sort()).toEqual(['kind', 'message']);
      expect(problem.kind).toBe('replay_failed');
      expect(problem.message).not.toContain('direct address');
    });
  });
});
