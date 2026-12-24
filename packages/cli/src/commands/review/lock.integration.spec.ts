// `bfloo review` on a database given in BFLOO_REPLAY_DATABASE_URL when the throwaway's lock is not
// there for the whole run (as of 2026-11-28), against the run's PostgreSQL 16 and a real git
// repository, with the test migrator standing in for the team's tool: a lock that can't be taken
// (an address that can't be reached, a server that refuses a setting the lock needs) ends the run
// before any command, exit 4, saying so; a lock lost while the migrate command runs (its
// connection cut) stops the run at its next step with no verdict, exit 4, though the command
// finished, as text and as `--json`; and a run whose lock is held to the end gives its verdict

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { closedPort, cuttingRelay } from '@bfloo/database/test/postgres.fixtures';
import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment,
  testRole
} from '@bfloo/test-harness';

import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { SOUND } from '../../test/config.fixtures.ts';
import { duringCommand, gatedCommand, noLockHeld } from '../../test/lock.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// The test migrator, run with the bun that runs the tests, by absolute path
const MIGRATE = `"${process.execPath}" "${join(import.meta.dirname, '../../test/migrator.fixtures.ts')}"`;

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

// Where a database is reached by a test: a host and port (a relay's, a closed port) and a role
type Reached = { host: string; port: number; user: string; password: string; database: string };

// The address of a database as a person's CI would set it
function urlOf({ user, password, host, port, database }: Reached): string {
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

// `bfloo review` of `main~1` and `main` with the migrate command given, on the address given, as a
// person reads its outcome; the port is replaced by `<port>` so an expected text knows none
async function review(repo: string, reached: Reached, migrate: string, ...more: string[]) {
  const outcome = await run(
    ['review', '--base', 'main~1', '--head', 'main', '--migrate', migrate, ...more],
    COMMANDS,
    { cwd: repo, shell: { ...gitEnvironment(), BFLOO_REPLAY_DATABASE_URL: urlOf(reached) } }
  );
  const hide = (text: string) => text.replaceAll(String(reached.port), '<port>');
  return {
    exitCode: outcome.exitCode,
    stdout: hide(render(outcome.stdout, 0)),
    stderr: hide(render(outcome.stderr, 0))
  };
}

// The database as `Reached`, as it is and through another host and port
function reachedOf(connection: DatabaseConnection, at?: { host: string; port: number }): Reached {
  const { user, password, host, port, database } = connection;
  return { user, password, host, port, database, ...at };
}

// A migrate command that waits for the test to let it end, then runs the test migrator: the test
// decides when it ends, so it can break the lock's connection while the command runs
// (`gatedCommand`)
function slowMigrate() {
  return gatedCommand(MIGRATE);
}

// Cuts the lock's connection once the command has started, waits until the server holds no lock
// (`noLockHeld`), then lets the command end (`duringCommand`)
function cutDuring(
  slow: ReturnType<typeof slowMigrate>,
  relay: { cut: () => void },
  sql: Parameters<typeof noLockHeld>[0]
) {
  return duringCommand(slow, async () => {
    relay.cut();
    await noLockHeld(sql);
  });
}

describePostgres("the run's server", () => {
  describe('bfloo review, a lock that can not be taken', () => {
    test('ends before any command, exit 4, when the address can not be reached, saying so', async () => {
      const { connection } = await freshDatabase();
      const port = await closedPort();
      const slow = slowMigrate();

      const outcome = await review(
        addingATable(),
        reachedOf(connection, { host: connection.host, port }),
        slow.command
      );

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: [
          '✗ bfloo review could not be made: the throwaway database could not be locked',
          '',
          `  why   ${connection.host}:<port> refused the connection`,
          '',
          '  Next: start PostgreSQL there, or check the host and port, or leave BFLOO_REPLAY_DATABASE_URL unset for bfloo to start a throwaway PostgreSQL with Docker.',
          ''
        ].join('\n')
      });
      expect(existsSync(slow.started)).toBe(false);
    });

    test('ends before any command, exit 4, when the server refuses a setting the lock needs, with the reason it gave', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(
        'REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text, text, boolean) FROM PUBLIC'
      );
      const role = await testRole(connection, sql, 'app');
      const slow = slowMigrate();

      const outcome = await review(
        addingATable(),
        { ...reachedOf(connection), ...role },
        slow.command
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toContain(
        '✗ bfloo review could not be made: the throwaway database could not be locked\n'
      );
      expect(outcome.stderr).toContain('permission denied for function set_config');
      expect(existsSync(slow.started)).toBe(false);
    });

    test('says it with --json as a problem of the kind no_database', async () => {
      const { connection } = await freshDatabase();
      const port = await closedPort();

      const outcome = await review(
        addingATable(),
        reachedOf(connection, { host: connection.host, port }),
        slowMigrate().command,
        '--json'
      );

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout).problems).toEqual([
        {
          kind: 'no_database',
          message: expect.stringContaining('the throwaway database could not be locked')
        }
      ]);
    });
  });

  describe('bfloo review, a lock lost during the run', () => {
    test('gives no verdict, exit 4, when the lock’s connection is cut while the migrate command runs, though it finishes', async () => {
      const { connection, sql } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);
      const slow = slowMigrate();
      const cutting = cutDuring(slow, relay, sql);

      const outcome = await review(addingATable(), reachedOf(connection, relay), slow.command);

      expect(await cutting).toBeUndefined();
      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: [
          "✗ bfloo review could not be made: the throwaway database's lock was lost",
          '',
          `  address   ${relay.host}:<port>/${connection.database}`,
          "  why       the lock's connection ended before the run finished: the server, a pooler's idle limit or the network ended it",
          '',
          "  Next: run it again, and if the lock is lost again, set BFLOO_REPLAY_DATABASE_URL to the database's direct address, or raise the pooler's idle limit for transactions (PgBouncer's idle_transaction_timeout).",
          ''
        ].join('\n')
      });
    });

    test('says it with --json as a problem of the kind replay_failed, with no record of a verdict', async () => {
      const { connection, sql } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);
      const slow = slowMigrate();
      const cutting = cutDuring(slow, relay, sql);

      const outcome = await review(
        addingATable(),
        reachedOf(connection, relay),
        slow.command,
        '--json'
      );
      const parsed = JSON.parse(outcome.stdout);

      expect(await cutting).toBeUndefined();
      expect(outcome.exitCode).toBe(4);
      expect(parsed.problems).toEqual([
        {
          kind: 'replay_failed',
          message: expect.stringContaining("the throwaway database's lock was lost")
        }
      ]);
      expect(parsed).not.toHaveProperty('outcome');
      expect(outcome.stdout).not.toContain(connection.password);
      expect(outcome.stdout).not.toContain(encodeURIComponent(connection.password));
    });

    test('gives its verdict when the lock is held to the end', async () => {
      const { connection } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);

      const outcome = await review(addingATable(), reachedOf(connection, relay), MIGRATE);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain('bfloo review · passed');
    });
  });
});
