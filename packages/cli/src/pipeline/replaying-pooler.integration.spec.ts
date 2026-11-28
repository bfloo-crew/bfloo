// `replayShown` on a database given by address, when the team's command fails and the address is a
// transaction pooler bfloo recognises (as of 2026-11-28): the failure's next step says that many
// migrate commands need a direct address, for a migrate command and not an install command, for
// Neon's pooled host and Supabase's pooler, and for no other address. No Neon or Supabase pooler is
// reachable from a spec, and a host that is not the machine's own can't be connected to: the replay
// runs on the run's PostgreSQL 16 at its own address, and the recogniser it asks (`poolerOf`, whose
// own cases are in `pooler-address.unit.spec.ts`) is a fake that names the pooler the test gives,
// so what is held here is the wiring with the real replay, real commands and a real database

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment,
  tempFolder
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import type { PoolerName } from './pooler-address.ts';
import { type PoolerRecogniser, replayShown } from './replaying.ts';
import type { RunProblem } from './types.ts';

// A repository with two commits on `main`
function twoCommits(): string {
  const repo = createRepo();
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'two');
  return repo;
}

// A recogniser that says the pooler given, whatever the address; `undefined` for none
function recognising(pooler: PoolerName | undefined): PoolerRecogniser {
  return () => pooler;
}

// A replay on a given database by the commands given, the pooler recognised being the one given;
// gives the problem it stopped with, and the test fails when it gave a verdict
async function failingOn(
  connection: DatabaseConnection,
  commands: { migrate: string; install?: string },
  pooler: PoolerName | undefined
): Promise<{ kind: string; problem: RunProblem }> {
  const settings = settingsOf(connection);
  const url = `postgresql://${settings.user}:${encodeURIComponent(settings.password ?? '')}@${settings.host}:${settings.port}/${settings.database}`;
  const replayed = await replayShown(
    {
      repo: twoCommits(),
      base: 'main~1',
      head: 'main',
      schemas: ['public'],
      command: commands.migrate,
      ...(commands.install === undefined ? {} : { install: commands.install }),
      shell: gitEnvironment(),
      environment: gitEnvironment(),
      timeLimit: 30_000
    },
    { url, settings },
    { image: 'postgres:16', expected: { major: 16, because: { found: 'default' } } },
    undefined,
    { base: 'main', startWord: 'base', head: 'feat/x' },
    undefined,
    undefined,
    recognising(pooler)
  );
  if (!('problem' in replayed)) {
    throw new Error('The replay gave a verdict.');
  }
  return replayed;
}

// The sentence of the hint, for a pooler as it is named
function hintFor(pooler: string, give = "Give the database's direct address there."): string {
  return ` The address in BFLOO_REPLAY_DATABASE_URL is ${pooler}, a transaction pooler, which keeps no session, and many migrate tools take session-level advisory locks, which need one. ${give}`;
}

describePostgres("the run's server", () => {
  describe('replayShown, a failed command on a recognised pooler', () => {
    test("says in the next step of a failed migrate command that the tool may need a direct address, on Neon's pooled host", async () => {
      const { connection } = await freshDatabase();

      const { kind, problem } = await failingOn(connection, { migrate: 'exit 3' }, 'neon');

      expect(kind).toBe('replay_failed');
      expect(plain(problem.what)).toBe('the migrate command failed at the base commit');
      expect(plain(problem.next)).toBe(
        `run the command in a clean checkout of main to see why.${hintFor("Neon's pooled host")}`
      );
    });

    test("says it on Supabase's pooler on port 6543, naming it", async () => {
      const { connection } = await freshDatabase();

      const { problem } = await failingOn(connection, { migrate: 'exit 3' }, 'supabase');

      expect(plain(problem.next)).toEndWith(
        hintFor(
          "Supabase's pooler on port 6543",
          "Give the database's direct address there, or its session pooler (the same host on port 5432)."
        )
      );
    });

    test('says it for a migrate command that runs at the head and fails there', async () => {
      const { connection } = await freshDatabase();

      // The first run makes a file, the second finds it and fails
      const seen = join(tempFolder(), 'seen');
      const { problem } = await failingOn(
        connection,
        { migrate: `if [ -e "${seen}" ]; then exit 3; fi; touch "${seen}"` },
        'neon'
      );

      expect(plain(problem.what)).toBe('the migrate command failed at the head commit');
      expect(plain(problem.next)).toEndWith(hintFor("Neon's pooled host"));
    });

    test('says nothing of it for the install command, even on a pooler', async () => {
      const { connection } = await freshDatabase();

      const { problem } = await failingOn(
        connection,
        { install: 'exit 5', migrate: 'true' },
        'neon'
      );

      expect(plain(problem.what)).toBe('the install command failed at the base commit');
      expect(plain(problem.next)).toBe('run the command in a clean checkout of main to see why.');
    });

    test('says nothing of it when the address is no pooler bfloo recognises', async () => {
      const { connection } = await freshDatabase();

      const { problem } = await failingOn(connection, { migrate: 'exit 3' }, undefined);

      expect(plain(problem.next)).toBe('run the command in a clean checkout of main to see why.');
    });
  });
});
