// `bfloo review` on a database given in BFLOO_REPLAY_DATABASE_URL through PgBouncer in transaction
// mode, against the real docker and a real git repository, with the test migrator standing in for
// the team's tool: a review through the pooled address passes and leaves no lock; a second review
// on that address, started while the first replays, is refused as another run using the throwaway
// database, and its lock is free once the first ends; a pool of one server connection, which the
// lock's transaction holds, ends the run in a stated failure within PgBouncer's wait limit, never
// a hang, saying a pooler may have no server connection free (as of 2026-11-28); a pooler's idle
// transaction limit shorter than the migrate command ends the lock, and the run stops with no
// verdict (as of 2026-11-28); and in statement mode, which forbids a transaction of several
// statements, the run stops before any migration, saying the lock could not be taken.
// Each test starts a pooler of its own, which is removed as the test ends
// (test/pooler.fixtures.ts)

import { describe, expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  createRepo,
  describePostgres,
  eventually,
  git,
  gitEnvironment,
  tempFolder
} from '@bfloo/test-harness';

import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { SOUND } from '../../test/config.fixtures.ts';
import { type PooledDatabase, startPooler } from '../../test/pooler.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// The time a test that starts a pooler may take: the pull of an image the first time, two servers
// starting, and the runs
const START = 180_000;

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

// The address of a database through the pooler, as a person's CI would set it
function urlOf({ pooled }: PooledDatabase): string {
  const { user, password, host, port, database } = pooled;
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

// `bfloo review` of `main~1` and `main` in a repository with the migrate command given, on the
// database given through its pooled address, as a person reads its outcome
async function review(repo: string, database: PooledDatabase, migrate: string) {
  const outcome = await run(
    ['review', '--base', 'main~1', '--head', 'main', '--migrate', migrate],
    COMMANDS,
    { cwd: repo, shell: { ...gitEnvironment(), BFLOO_REPLAY_DATABASE_URL: urlOf(database) } }
  );
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

// A migrate command that waits for a file before it migrates, and the way to make the file: the
// wait is a minute at most, so it never hangs, and the file is made as the test ends however it
// ends, so a failed test leaves no run waiting. Called inside a test
function waitingForAFile(migrate: string): { command: string; open: () => void } {
  // 1. The file's place, in a folder the test's end removes
  const gate = join(tempFolder(), 'second-run-ended');
  const folder = dirname(gate);

  // 2. Making it, when the folder is still there
  const open = () => {
    if (existsSync(folder)) {
      writeFileSync(gate, '');
    }
  };
  onTestFinished(open);

  // 3. The command: a shell loop of up to 600 tries, a tenth of a second apart
  const waiting = `n=0; while [ ! -e "${gate}" ] && [ $n -lt 600 ]; do sleep 0.1; n=$((n+1)); done`;
  return { command: `${waiting} && ${migrate}`, open };
}

describePostgres('bfloo review through PgBouncer', () => {
  describe('in transaction mode, on a pooled address', () => {
    test(
      'replays the migrations through the pooler, passes, and leaves no lock',
      async () => {
        const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
        const database = await pooler.newDatabase();

        const outcome = await review(addingATable(), database, MIGRATE);
        const tables = await pooler.query(
          "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
          undefined,
          database.direct.database
        );

        expect(outcome.exitCode).toBe(0);
        expect(tables.map((row) => row.table_name)).toEqual([
          'posts',
          'schema_migrations',
          'users'
        ]);
        expect(await pooler.lockHolders(database.direct.database)).toBe(0);
      },
      START
    );

    test(
      'refuses a second run started while the first replays, and runs again once the first ends',
      async () => {
        const pooler = await startPooler({ mode: 'transaction', poolSize: 4 });
        const database = await pooler.newDatabase();
        const repo = addingATable();

        // The first run, whose migrate command waits for a file this test makes (a minute at most,
        // so it never hangs, and made as the test ends however it ends) before it migrates, so the
        // run is under way, holding the lock, for as long as the second takes to start and end
        const gate = waitingForAFile(MIGRATE);
        const first = review(repo, database, gate.command);
        await eventually(
          async () => {
            expect(await pooler.lockHolders(database.direct.database)).toBe(1);
          },
          { timeout: 30_000 }
        );
        const second = await review(repo, database, MIGRATE);
        gate.open();
        const ended = await first;

        // The lock is free: a third run is no longer refused as another run's. It stops at the
        // tables the first left in the database, which the throwaway must not hold
        const lockFree = await pooler.lockHolders(database.direct.database);
        const third = await review(repo, database, MIGRATE);

        expect(second).toEqual({
          exitCode: 4,
          stdout: '',
          stderr: [
            '✗ bfloo review could not be made: another bfloo run is using the throwaway database',
            '',
            `  address   ${database.pooled.host}:${database.pooled.port}/${database.pooled.database}`,
            '',
            '  Next: give each run its own database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.',
            ''
          ].join('\n')
        });
        expect(ended.exitCode).toBe(0);
        expect(lockFree).toBe(0);
        expect(third.stderr).not.toContain('another bfloo run is using the throwaway database');
        expect(third.stderr).toContain('the throwaway database is not empty');
      },
      START
    );
  });

  describe('in statement mode', () => {
    test(
      'stops before any migration runs, as the pooler refuses a transaction of several statements',
      async () => {
        const pooler = await startPooler({ mode: 'statement', poolSize: 4 });
        const database = await pooler.newDatabase();

        const outcome = await review(addingATable(), database, MIGRATE);
        const tables = await pooler.query(
          "SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema = 'public'",
          undefined,
          database.direct.database
        );

        expect({
          exitCode: outcome.exitCode,
          stdout: outcome.stdout,
          stderr: outcome.stderr.replace(String(database.pooled.port), '<port>')
        }).toEqual({
          exitCode: 4,
          stdout: '',
          stderr: [
            '✗ bfloo review could not be made: the throwaway database could not be locked',
            '',
            '  why   127.0.0.1:<port> answered with an error: transaction blocks not allowed in statement pooling mode',
            '',
            '  Next: check the address in BFLOO_REPLAY_DATABASE_URL, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.',
            ''
          ].join('\n')
        });
        expect(tables).toEqual([{ tables: 0 }]);
        expect(await pooler.lockHolders(database.direct.database)).toBe(0);
      },
      START
    );
  });

  describe('in transaction mode, with an idle transaction limit shorter than the migrate command', () => {
    test(
      'loses the lock to the pooler, stops with no verdict, exit 4, though the migrate command finishes',
      async () => {
        // A pooler that ends a transaction left idle for two seconds, as a managed one may; the
        // lock's transaction is idle while the migrate command runs, which waits for a file this
        // test makes once the pooler has ended the lock's transaction, so no clock decides it
        const pooler = await startPooler({
          mode: 'transaction',
          poolSize: 4,
          settings: { IDLE_TRANSACTION_TIMEOUT: '2' }
        });
        const database = await pooler.newDatabase();
        const gate = waitingForAFile(MIGRATE);

        const reviewing = review(addingATable(), database, gate.command);
        await eventually(
          async () => {
            expect(await pooler.lockHolders(database.direct.database)).toBe(1);
          },
          { timeout: 30_000 }
        );
        await eventually(
          async () => {
            expect(await pooler.lockHolders(database.direct.database)).toBe(0);
          },
          { timeout: 30_000 }
        );
        gate.open();
        const outcome = await reviewing;
        const tables = await pooler.query(
          "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
          undefined,
          database.direct.database
        );

        expect({
          exitCode: outcome.exitCode,
          stdout: outcome.stdout,
          stderr: outcome.stderr.replace(String(database.pooled.port), '<port>')
        }).toEqual({
          exitCode: 4,
          stdout: '',
          stderr: [
            "✗ bfloo review could not be made: the throwaway database's lock was lost",
            '',
            `  address   127.0.0.1:<port>/${database.pooled.database}`,
            "  why       the lock's connection ended before the run finished: the server, a pooler's idle limit or the network ended it",
            '',
            "  Next: run it again, and if the lock is lost again, set BFLOO_REPLAY_DATABASE_URL to the database's direct address, or raise the pooler's idle limit for transactions (PgBouncer's idle_transaction_timeout).",
            ''
          ].join('\n')
        });
        // The base's migration ran to its end (the command finished: `users` and the migrator's own
        // table) and the run went no further: the head's `posts` was never made
        expect(tables).toEqual([{ table_name: 'schema_migrations' }, { table_name: 'users' }]);
        expect(await pooler.lockHolders(database.direct.database)).toBe(0);
      },
      START
    );
  });

  describe('in transaction mode, on a pool of one server connection', () => {
    test(
      'ends in a stated failure within PgBouncer’s wait limit, never a hang, and leaves no lock',
      async () => {
        // The lock's transaction takes the one server connection, so the next thing the run asks
        // of the database waits for it until the pooler's limit
        const pooler = await startPooler({
          mode: 'transaction',
          poolSize: 1,
          settings: { QUERY_WAIT_TIMEOUT: '3' }
        });
        const database = await pooler.newDatabase();

        const began = performance.now();
        const outcome = await review(addingATable(), database, MIGRATE);
        const waited = performance.now() - began;

        expect({
          exitCode: outcome.exitCode,
          stdout: outcome.stdout,
          stderr: outcome.stderr.replace(String(database.pooled.port), '<port>')
        }).toEqual({
          exitCode: 4,
          stdout: '',
          stderr: [
            '✗ bfloo review could not be made: the throwaway database could not be read',
            '',
            "  why   127.0.0.1:<port> didn't answer in time, and a pooler may have no server connection free beside the one the run's lock holds",
            '',
            "  Next: give the pooler a pool of two or more server connections for this database (PgBouncer's default_pool_size), or set BFLOO_REPLAY_DATABASE_URL to the database's direct address.",
            ''
          ].join('\n')
        });

        // Ended by the pooler's wait limit (3 s) and not by the run's own, which is minutes
        expect(waited).toBeLessThan(25_000);

        await eventually(async () => {
          expect(await pooler.lockHolders(database.direct.database)).toBe(0);
        });
      },
      START
    );
  });
});
