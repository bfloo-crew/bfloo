// `replayMigrations` against the run's PostgreSQL and real git repositories, with a small
// migrator standing in for the team's tool: the snapshots at the base and the head and what
// `diffSnapshots` tells of them, a command failing at either commit, the install command, the time
// limit, an interrupt, a database that holds a table or can't be read, a ref or a repository git
// can't use, the clean-up in every case, the variables the commands get, and the address kept out
// of every problem. Every problem is compared whole

import { describe, expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { placeOf } from '@bfloo/database/connection/settings';
import { closedPort, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  eventually,
  freshDatabase,
  git,
  gitEnvironment,
  tempFolder
} from '@bfloo/test-harness';

import { diffSnapshots } from '../diff/compare.ts';
import { processPlace } from '../lib/process.ts';
import { latestEndOf } from './latest-end.ts';
import { replayMigrations } from './replay.ts';
import type { ReplayInput, ReplayProblem } from './types.ts';

// The test migrator, run with the bun that runs the tests, by absolute paths
const MIGRATE = `"${process.execPath}" "${join(import.meta.dirname, '../test/migrator.fixtures.ts')}"`;

// The command that makes the database refuse connections, by absolute paths
const LOCK_OUT = `"${process.execPath}" "${join(import.meta.dirname, '../test/lock-out.fixtures.ts')}"`;

// What a command of a test starts with, to record the folder it runs in where $WHERE says
const RECORD = 'pwd >> "$WHERE"';

// A project's files by path: migrations and the like
type Files = Readonly<Record<string, string>>;

// A repository whose `main~1` holds the base files and `main` the head files laid over them
function repoWith(base: Files, head: Files): string {
  // The base files, committed
  const repo = createRepo();
  const write = (files: Files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'commit');
  };
  write(base);

  // The head files over them, committed
  write(head);
  return repo;
}

// The address of a test's database, as a person's tool is given it
function urlOf(connection: DatabaseConnection): string {
  const { user, password, host, port, database } = connection;
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

// A replay of `main~1` and `main`: every command records the folder it runs in in `where` (the
// migrator does, and a command a test writes starts with `RECORD`), so a test can look for what is
// left behind; `rest` changes anything
function inputFor(
  connection: DatabaseConnection,
  repo: string,
  where: string,
  rest: Partial<ReplayInput> = {}
): ReplayInput {
  return {
    repo,
    base: 'main~1',
    head: 'main',
    schemas: ['public'],
    command: MIGRATE,
    settings: settingsOf(connection),
    url: urlOf(connection),
    shell: gitEnvironment(),
    environment: gitEnvironment(),
    timeLimit: 30_000,
    ...rest,
    extraEnvironment: { WHERE: where, ...rest.extraEnvironment }
  };
}

// The folders the commands ran in, in the order they ran; none when none ran
function ranIn(where: string): string[] {
  return existsSync(where) ? readFileSync(where, 'utf8').split('\n').filter(Boolean) : [];
}

// The checkouts and temporary folders a replay left: the folders its commands ran in that still
// exist, their temporary folder, and the worktrees git still lists besides the repository's own
function leftBehind(repo: string, where: string): string[] {
  const folders = ranIn(where).flatMap((folder) => [folder, dirname(folder)]);
  const listed = git(repo, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree ') && line !== `worktree ${repo}`);
  return [...folders.filter((folder) => existsSync(folder)), ...listed];
}

// A replay's problem, as data; the test fails when the replay gave runs
function dataOf(replayed: Awaited<ReturnType<typeof replayMigrations>>): ReplayProblem {
  if (!('problem' in replayed)) {
    throw new Error('The replay gave runs, not a problem.');
  }
  return replayed.problem;
}

// A replay's problem as one text, every part of it, so a test can check what it holds and what it
// does not (an address, a password)
function problemOf(replayed: Awaited<ReturnType<typeof replayMigrations>>): string {
  return JSON.stringify(dataOf(replayed));
}

// The runs of a replay; the test fails with the problem when it gave one
function runsOf(replayed: Awaited<ReturnType<typeof replayMigrations>>) {
  if ('problem' in replayed) {
    throw new Error(JSON.stringify(replayed.problem));
  }
  return replayed;
}

// How many tables the public schema holds, read through the test's own connection
async function publicTables(sql: Awaited<ReturnType<typeof freshDatabase>>['sql']) {
  const read = await sql.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'"
  );
  return read.rows[0]?.n;
}

// A replay whose command, `command`, ends by making the database refuse connections; the database
// allows them again when the replay is over, so the harness can drop it
async function replayLockingOut(
  connection: DatabaseConnection,
  sql: Awaited<ReturnType<typeof freshDatabase>>['sql'],
  repo: string,
  where: string,
  command: string
) {
  try {
    return await replayMigrations(
      inputFor(connection, repo, where, {
        command,
        extraEnvironment: {
          ADMIN_URL: urlOf({ ...connection, database: 'postgres' }),
          LOCKED_DATABASE: connection.database
        }
      })
    );
  } finally {
    await sql.query(`ALTER DATABASE "${connection.database}" ALLOW_CONNECTIONS true`);
  }
}

// The first migration of the projects below: users with an id and an email
const USERS = 'CREATE TABLE users (id integer PRIMARY KEY, email text NOT NULL);';

describePostgres("the run's server", () => {
  describe('replayMigrations', () => {
    test('removes the checkouts a killed run left, and keeps the repository’s other worktrees', async () => {
      // 1. A checkout as a run whose process is gone leaves it, in the system's temporary folder,
      // registered with the repository; and an ordinary worktree of the repository's own
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
      );
      const dead = Bun.spawnSync([process.execPath, '-e', '']).pid;
      const place = processPlace() ?? 'no-place';
      const end = Math.ceil(latestEndOf(1000) / 1000);
      const temporary = mkdtempSync(join(tmpdir(), `worktrees-of-${place}-${dead}-${end}-`));
      onTestFinished(() => rmSync(temporary, { recursive: true, force: true }));
      const leftover = join(temporary, 'checkout-0');
      git(repo, 'worktree', 'add', '--detach', '--quiet', leftover, 'main');
      const own = join(tempFolder(), 'own');
      git(repo, 'worktree', 'add', '--detach', '--quiet', own, 'main');

      // 2. A replay sweeps the first and leaves the second
      const where = join(tempFolder(), 'where');
      runsOf(await replayMigrations(inputFor(connection, repo, where)));

      expect(existsSync(leftover)).toBe(false);
      expect(existsSync(temporary)).toBe(false);
      expect(existsSync(own)).toBe(true);
      expect(leftBehind(repo, where)).toEqual([`worktree ${own}`]);
    });

    test('runs the same commit twice without applying anything the second time', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const { before, after } = runsOf(
        await replayMigrations(inputFor(connection, repo, where, { base: 'main', head: 'main' }))
      );

      expect(before.output).toBe('applied 001.sql\n');
      expect(after.output).toBe('');
      expect(diffSnapshots(before.snapshot, after.snapshot, { sameDatabase: true })).toEqual([]);
      expect(ranIn(where)).toHaveLength(2);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('tells the caller as the run at each commit begins, the base first', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const started: string[] = [];

      await replayMigrations(
        inputFor(connection, repo, where, { onStart: (at) => started.push(at) })
      );

      expect(started).toEqual(['base', 'head']);
    });

    test('tells the caller of the base alone when the base fails, and of none when the database is not empty', async () => {
      const failing = await freshDatabase();
      const occupied = await freshDatabase();
      await occupied.sql.query('CREATE TABLE precious (id integer)');
      const repo = repoWith({ 'migrations/001.sql': 'CREATE TABLE oops (' }, {});
      const started: string[] = [];
      const note = (at: string) => started.push(at);

      await replayMigrations(
        inputFor(failing.connection, repo, join(tempFolder(), 'where'), { onStart: note })
      );
      const afterFailing = [...started];
      await replayMigrations(
        inputFor(occupied.connection, repo, join(tempFolder(), 'where'), { onStart: note })
      );

      expect(afterFailing).toEqual(['base']);
      expect(started).toEqual(['base']);
    });

    test('ends with `stopped`, before it reads or runs anything, when the caller has stopped it already', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const started: string[] = [];

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { stop: () => true, onStart: (at) => started.push(at) })
      );

      expect(dataOf(replayed)).toEqual({ found: 'stopped' });
      expect(started).toEqual([]);
      expect(ranIn(where)).toEqual([]);
    });

    test('ends with `stopped` before the install command when the caller stops it as the run begins', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const started: string[] = [];

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, {
          install: RECORD,
          stop: () => started.length > 0,
          onStart: (at) => started.push(at)
        })
      );

      expect(dataOf(replayed)).toEqual({ found: 'stopped' });
      expect(started).toEqual(['base']);
      expect(ranIn(where)).toEqual([]);
    });

    test('ends with `stopped` before the migrate command when the caller stops it while the install command runs', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const flag = join(tempFolder(), 'flag');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, {
          install: `${RECORD}; touch "${flag}"`,
          command: RECORD,
          stop: () => existsSync(flag)
        })
      );

      // Only the install command ran, at the base
      expect(dataOf(replayed)).toEqual({ found: 'stopped' });
      expect(ranIn(where)).toHaveLength(1);
    });

    test('ends with `stopped`, reading no snapshot and starting no head, when the caller stops it while the migrate command runs, though that command succeeds', async () => {
      const { connection, sql } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const flag = join(tempFolder(), 'flag');
      const started: string[] = [];

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, {
          command: `touch "${flag}"; ${MIGRATE}`,
          stop: () => existsSync(flag),
          onStart: (at) => started.push(at)
        })
      );
      const { rows } = await sql.query("SELECT to_regclass('public.users') AS users");

      // The base's command ran to its end and made its table, and the run went no further
      expect(dataOf(replayed)).toEqual({ found: 'stopped' });
      expect(started).toEqual(['base']);
      expect(rows).toEqual([{ users: 'users' }]);
    });

    test('says a command that fails at the base failed there, with its exit code and output', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': 'CREATE TABLE oops (' }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(connection, repo, where));

      expect(dataOf(replayed)).toMatchObject({
        found: 'command',
        step: 'migrate',
        at: 'base',
        ref: 'main~1',
        command: MIGRATE,
        ended: { found: 'exit', code: 1 }
      });
      expect(problemOf(replayed)).toContain('failed 001.sql: 42601');
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('says a command that fails at the head failed there, the base having run', async () => {
      const { connection, sql } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'ALTER TABLE nowhere ADD COLUMN x integer;' }
      );
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(connection, repo, where));

      expect(dataOf(replayed)).toMatchObject({
        found: 'command',
        step: 'migrate',
        at: 'head',
        ref: 'main',
        command: MIGRATE,
        ended: { found: 'exit', code: 1 }
      });
      expect(problemOf(replayed)).toContain('failed 002.sql: 42P01');
      expect((await sql.query('SELECT count(*)::int AS n FROM users')).rows[0]?.n).toBe(0);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('runs the install command before the migrate command in each checkout', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, { 'migrations/002.sql': 'SELECT 1;' });
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, {
          install: 'touch installed',
          command: `test -f installed && ${MIGRATE}`
        })
      );

      expect(runsOf(replayed).after.output).toBe('applied 002.sql\n');
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('says an install command that fails is the install that failed, and runs nothing after', async () => {
      const { connection, sql } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const install = `${RECORD}; echo no registry >&2; exit 7`;

      const replayed = await replayMigrations(inputFor(connection, repo, where, { install }));

      expect(dataOf(replayed)).toEqual({
        found: 'command',
        step: 'install',
        at: 'base',
        ref: 'main~1',
        command: install,
        ended: { found: 'exit', code: 7 },
        output: 'no registry'
      });
      expect(ranIn(where)).toHaveLength(1);
      expect(await publicTables(sql)).toBe(0);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('says an install command that fails at the head is that, the base having run', async () => {
      const { connection, sql } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, { 'migrations/002.sql': 'SELECT 1;' });
      const where = join(tempFolder(), 'where');
      const marker = join(tempFolder(), 'marker');
      const install = `${RECORD}; test -f "$MARKER" && exit 7; touch "$MARKER"`;

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { install, extraEnvironment: { MARKER: marker } })
      );

      expect(dataOf(replayed)).toEqual({
        found: 'command',
        step: 'install',
        at: 'head',
        ref: 'main',
        command: install,
        ended: { found: 'exit', code: 7 },
        output: ''
      });
      expect('before' in replayed).toBe(false);
      expect(await publicTables(sql)).toBe(2);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    describe('a base the caller says has no migrations yet', () => {
      // A repository whose base holds no migration folder, which the test migrator can't find, and
      // whose head holds a first migration
      const firstMigration = () =>
        repoWith({ 'README.md': 'a new project' }, { 'migrations/001.sql': USERS });

      test('takes the base as an empty database when its migrate command fails with an exit code, and replays the head on it', async () => {
        const { connection } = await freshDatabase();
        const repo = firstMigration();
        const where = join(tempFolder(), 'where');
        const told: string[] = [];
        let asked = 0;

        const replayed = runsOf(
          await replayMigrations(
            inputFor(connection, repo, where, {
              firstMigrations: () => {
                asked += 1;
                return true;
              },
              onStart: (at) => told.push(at),
              onBaseEmpty: () => told.push('empty')
            })
          )
        );

        // The base's snapshot is the empty database's, as the failed command left it, and the head
        // made its table on the same database
        expect(replayed.baseTakenAsEmpty).toBe(true);
        expect(replayed.before.snapshot.tables).toEqual([]);
        expect(replayed.after.snapshot.tables.map((table) => table.name)).toEqual(['users']);
        expect(
          diffSnapshots(replayed.before.snapshot, replayed.after.snapshot, { sameDatabase: true })
        ).toEqual([
          {
            type: 'table-added',
            table: { namespace: 'public', name: 'users' },
            tableKind: 'table'
          }
        ]);

        // The failed command's own end is kept, and the caller was told before the head began
        expect(replayed.before.exit).toBe(1);
        expect(replayed.before.output).toContain('migrations');
        expect(replayed.after.output).toBe('applied 001.sql\n');
        expect(told).toEqual(['base', 'empty', 'head']);
        expect(asked).toBe(1);
        expect(leftBehind(repo, where)).toEqual([]);
      });

      test('takes the base as an empty database when its install command fails with an exit code', async () => {
        const { connection } = await freshDatabase();
        const repo = firstMigration();
        const where = join(tempFolder(), 'where');
        // Fails where there is no migration file yet, as `npm ci` fails with no lock file
        const install = `${RECORD}; echo no lock file >&2; test -d migrations || exit 3`;

        const replayed = runsOf(
          await replayMigrations(
            inputFor(connection, repo, where, { install, firstMigrations: () => true })
          )
        );

        // The base ran its install command alone, and the head ran both
        expect(replayed.baseTakenAsEmpty).toBe(true);
        expect(replayed.before).toMatchObject({ exit: 3, output: 'no lock file' });
        expect(replayed.before.snapshot.tables).toEqual([]);
        expect(replayed.after.snapshot.tables.map((table) => table.name)).toEqual(['users']);
        expect(ranIn(where)).toHaveLength(3);
      });

      test('takes the base as empty when the database held an enum type before and the command made none', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('a')");
        const repo = firstMigration();
        const where = join(tempFolder(), 'where');

        const replayed = runsOf(
          await replayMigrations(inputFor(connection, repo, where, { firstMigrations: () => true }))
        );

        expect(replayed.baseTakenAsEmpty).toBe(true);
        expect(replayed.before.snapshot.enums.map(({ name }) => name)).toEqual(['mood']);
      });

      test('does not take it as empty when the failed command made a table, and says the failure', async () => {
        const { connection } = await freshDatabase();
        // The first migration is applied and the second fails, so a table stays behind
        const repo = repoWith(
          { 'migrations/001.sql': USERS, 'migrations/002.sql': 'CREATE TABLE oops (' },
          { 'migrations/003.sql': 'SELECT 1;' }
        );
        const where = join(tempFolder(), 'where');
        const told: string[] = [];

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, {
            firstMigrations: () => true,
            onStart: (at) => told.push(at),
            onBaseEmpty: () => told.push('empty')
          })
        );

        expect(dataOf(replayed)).toMatchObject({
          found: 'command',
          step: 'migrate',
          at: 'base',
          ended: { found: 'exit', code: 1 }
        });
        expect(told).toEqual(['base']);
        expect(ranIn(where)).toHaveLength(1);
        expect(leftBehind(repo, where)).toEqual([]);
      });

      test('does not take it as empty when the failed command made an enum type the database did not hold', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          {
            'migrations/001.sql': "CREATE TYPE mood AS ENUM ('a');",
            'migrations/002.sql': 'CREATE TABLE oops ('
          },
          {}
        );
        const where = join(tempFolder(), 'where');

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, { firstMigrations: () => true })
        );

        expect(dataOf(replayed)).toMatchObject({ found: 'command', at: 'base' });
      });

      test('does not take it as empty when the failed command made a schema the config lists, though no table', async () => {
        const { connection } = await freshDatabase();
        // The base's command makes the listed schema and then fails; the head makes a table in
        // `public`, which is not listed, so a run that took the base as empty would pass
        const repo = repoWith(
          { 'migrations/001.sql': 'CREATE SCHEMA app;' },
          { 'migrations/002.sql': USERS }
        );
        const where = join(tempFolder(), 'where');
        const command = `${MIGRATE}; test -f migrations/002.sql || exit 3`;
        const told: string[] = [];

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, {
            command,
            schemas: ['app'],
            firstMigrations: () => true,
            onStart: (at) => told.push(at),
            onBaseEmpty: () => told.push('empty')
          })
        );

        expect(dataOf(replayed)).toMatchObject({
          found: 'command',
          at: 'base',
          ended: { found: 'exit', code: 3 }
        });
        expect(told).toEqual(['base']);
        expect(leftBehind(repo, where)).toEqual([]);
      });

      test('takes it as empty when the failed command made a schema the config does not list', async () => {
        const { connection } = await freshDatabase();
        // A tool's own schema (as drizzle makes one) is not one the comparison would see
        const repo = repoWith(
          { 'migrations/001.sql': 'CREATE SCHEMA tool;' },
          { 'migrations/002.sql': USERS }
        );
        const where = join(tempFolder(), 'where');
        const command = `${MIGRATE}; test -f migrations/002.sql || exit 3`;

        const replayed = runsOf(
          await replayMigrations(
            inputFor(connection, repo, where, { command, firstMigrations: () => true })
          )
        );

        expect(replayed.baseTakenAsEmpty).toBe(true);
        expect(replayed.before.exit).toBe(3);
      });

      test('does not take it as empty when the caller says the base holds a migration file', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith({ 'migrations/001.sql': 'CREATE TABLE oops (' }, {});
        const where = join(tempFolder(), 'where');
        const told: string[] = [];

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, {
            firstMigrations: () => false,
            onBaseEmpty: () => told.push('empty')
          })
        );

        expect(dataOf(replayed)).toMatchObject({ found: 'command', at: 'base' });
        expect(told).toEqual([]);
      });

      test('does not take it as empty when no caller asked for it', async () => {
        const { connection } = await freshDatabase();
        const repo = firstMigration();
        const where = join(tempFolder(), 'where');

        const replayed = await replayMigrations(inputFor(connection, repo, where));

        expect(dataOf(replayed)).toMatchObject({ found: 'command', at: 'base' });
      });

      test('never asks the caller when the base passes, nor when the head fails', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'migrations/001.sql': USERS },
          { 'migrations/002.sql': 'ALTER TABLE nowhere ADD COLUMN x integer;' }
        );
        const where = join(tempFolder(), 'where');
        let asked = 0;

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, {
            firstMigrations: () => {
              asked += 1;
              return true;
            }
          })
        );

        expect(dataOf(replayed)).toMatchObject({ found: 'command', at: 'head' });
        expect(asked).toBe(0);
      });

      test('never asks the caller when the command ran past its time limit', async () => {
        const { connection } = await freshDatabase();
        const repo = firstMigration();
        const where = join(tempFolder(), 'where');
        let asked = 0;

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, {
            command: 'sleep 60',
            timeLimit: 1000,
            firstMigrations: () => {
              asked += 1;
              return true;
            }
          })
        );

        expect(dataOf(replayed)).toMatchObject({ ended: { found: 'timed_out' } });
        expect(asked).toBe(0);
      });

      test('never asks the caller when a signal ended the command', async () => {
        const { connection } = await freshDatabase();
        const repo = firstMigration();
        const where = join(tempFolder(), 'where');
        let asked = 0;

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, {
            command: 'kill -9 $$',
            firstMigrations: () => {
              asked += 1;
              return true;
            }
          })
        );

        expect(dataOf(replayed)).toMatchObject({ ended: { found: 'signal', signal: 'SIGKILL' } });
        expect(asked).toBe(0);
      });

      test('stops, asking nothing and reading nothing, when the caller stopped the run while the base’s command failed', async () => {
        const { connection } = await freshDatabase();
        const repo = firstMigration();
        const where = join(tempFolder(), 'where');
        const flag = join(tempFolder(), 'flag');
        const told: string[] = [];
        let asked = 0;

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, {
            command: `touch "${flag}"; ${MIGRATE}`,
            stop: () => existsSync(flag),
            firstMigrations: () => {
              asked += 1;
              return true;
            },
            onStart: (at) => told.push(at)
          })
        );

        // The run ended as stopped, as at any other step's edge, and went no further
        expect(dataOf(replayed)).toEqual({ found: 'stopped' });
        expect(told).toEqual(['base']);
        expect(asked).toBe(0);
      });

      test('says the head’s own failure when the head fails too, the base having been taken as empty', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'README.md': 'a new project' },
          { 'migrations/001.sql': 'CREATE TABLE oops (' }
        );
        const where = join(tempFolder(), 'where');

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, { firstMigrations: () => true })
        );

        // It carries the base's failed step and exit code (the migrator found no folder: exit 1)
        expect(dataOf(replayed)).toMatchObject({
          found: 'command',
          step: 'migrate',
          at: 'head',
          ref: 'main',
          ended: { found: 'exit', code: 1 },
          baseTakenAsEmpty: { step: 'migrate', code: 1 }
        });
        expect(problemOf(replayed)).toContain('failed 001.sql: 42601');
        expect(leftBehind(repo, where)).toEqual([]);
      });

      test('says the base’s install command failed, when it was the install that failed and the head’s migrate command fails', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'README.md': 'a new project' },
          { 'migrations/001.sql': 'CREATE TABLE oops (' }
        );
        const where = join(tempFolder(), 'where');
        const install = `${RECORD}; test -d migrations || exit 3`;

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, { install, firstMigrations: () => true })
        );

        expect(dataOf(replayed)).toMatchObject({
          found: 'command',
          step: 'migrate',
          at: 'head',
          baseTakenAsEmpty: { step: 'install', code: 3 }
        });
      });

      test('leaves the base out of a head problem when the base ran well', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'migrations/001.sql': USERS },
          { 'migrations/002.sql': 'CREATE TABLE oops (' }
        );
        const where = join(tempFolder(), 'where');

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, { firstMigrations: () => true })
        );

        expect(dataOf(replayed)).toMatchObject({ found: 'command', at: 'head' });
        expect('baseTakenAsEmpty' in dataOf(replayed)).toBe(false);
      });
    });

    test('stops a command past its time limit and says so', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const command = `${RECORD}; sleep 60`;

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { command, timeLimit: 1000 })
      );

      expect(dataOf(replayed)).toMatchObject({
        found: 'command',
        command,
        ended: { found: 'timed_out', limit: 1000 },
        output: ''
      });
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('stops a command, and removes its checkouts, when the run is interrupted', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const started = join(tempFolder(), 'started');
      const command = `${RECORD}; touch "$STARTED"; sleep 60`;
      const interrupt = new AbortController();

      const replaying = replayMigrations(
        inputFor(connection, repo, where, {
          command,
          extraEnvironment: { STARTED: started },
          signal: interrupt.signal
        })
      );
      await eventually(() => {
        expect(existsSync(started)).toBe(true);
      });
      interrupt.abort();
      const replayed = await replaying;

      expect(dataOf(replayed)).toMatchObject({
        found: 'command',
        command,
        ended: { found: 'interrupted' },
        output: ''
      });
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('says a database it can not reach, runs nothing, and shows neither address nor password', async () => {
      const { connection } = await freshDatabase();
      const unreachable = { ...connection, port: await closedPort() };
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(unreachable, repo, where));

      expect(dataOf(replayed)).toMatchObject({ found: 'unreadable' });
      expect(problemOf(replayed)).toContain(`${placeOf(unreachable)} refused the connection`);
      expect(problemOf(replayed)).not.toContain(urlOf(unreachable));
      expect(problemOf(replayed)).not.toContain(connection.password);
      expect(problemOf(replayed)).not.toContain(encodeURIComponent(connection.password));
      expect(existsSync(where)).toBe(false);
    });

    test('says a database it can no longer read after the base’s migrations, and removes its checkouts', async () => {
      const { connection, sql } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayLockingOut(
        connection,
        sql,
        repo,
        where,
        `${MIGRATE} && ${LOCK_OUT}`
      );

      expect(dataOf(replayed)).toMatchObject({ found: 'unreadable' });
      expect(problemOf(replayed)).toContain(
        `${placeOf(connection)} answered with an error: database \\"${connection.database}\\" is not currently accepting connections`
      );
      expect(problemOf(replayed)).not.toContain(urlOf(connection));
      expect(problemOf(replayed)).not.toContain(connection.password);
      expect(problemOf(replayed)).not.toContain(encodeURIComponent(connection.password));
      expect('before' in replayed).toBe(false);
      expect(ranIn(where)).toHaveLength(1);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('says a database it can no longer read after the head’s migrations, and removes its checkouts', async () => {
      const { connection, sql } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'SELECT 1;', 'lock-here': '' }
      );
      const where = join(tempFolder(), 'where');

      const replayed = await replayLockingOut(
        connection,
        sql,
        repo,
        where,
        `${MIGRATE} && { test ! -f lock-here || ${LOCK_OUT}; }`
      );

      expect(dataOf(replayed)).toMatchObject({ found: 'unreadable' });
      expect(problemOf(replayed)).toContain(
        `${placeOf(connection)} answered with an error: database \\"${connection.database}\\" is not currently accepting connections`
      );
      expect(problemOf(replayed)).not.toContain(urlOf(connection));
      expect(problemOf(replayed)).not.toContain(connection.password);
      expect(problemOf(replayed)).not.toContain(encodeURIComponent(connection.password));
      expect('before' in replayed).toBe(false);
      expect(ranIn(where)).toHaveLength(2);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('refuses a ref that does not exist, and names it', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { base: 'origin/gone' })
      );

      expect(dataOf(replayed)).toEqual({ found: 'missing', ref: 'origin/gone' });
      expect(existsSync(where)).toBe(false);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('refuses a head that does not exist before running the base', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(connection, repo, where, { head: 'nope' }));

      expect(dataOf(replayed)).toEqual({ found: 'missing', ref: 'nope' });
      expect(existsSync(where)).toBe(false);
    });

    test('refuses the commit before the newest one of a shallow clone', async () => {
      const { connection } = await freshDatabase();
      const origin = repoWith(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'SELECT 1;' }
      );
      const clone = tempFolder();
      git(origin, 'clone', '--quiet', '--depth', '1', `file://${origin}`, clone);
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, clone, where, { base: 'HEAD~1', head: 'HEAD' })
      );

      expect(dataOf(replayed)).toEqual({ found: 'missing', ref: 'HEAD~1' });
      expect(existsSync(where)).toBe(false);
    });

    test('says there is no git when the shell’s PATH holds none', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { shell: { PATH: tempFolder() } })
      );

      expect(dataOf(replayed)).toEqual({ found: 'no_git' });
      expect(existsSync(where)).toBe(false);
    });

    test('says a folder that is no repository failed, in git’s words', async () => {
      const { connection } = await freshDatabase();
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, tempFolder(), where, { base: 'main', head: 'main' })
      );

      expect(dataOf(replayed)).toMatchObject({
        found: 'checkout_failed',
        message: expect.stringMatching(/^not a git repository/)
      });
      expect(existsSync(where)).toBe(false);
    });

    test('gives the commands the extra variables and the address in the variable named', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, { 'migrations/002.sql': 'SELECT 1;' });
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, {
          urlVariable: 'APP_DB_URL',
          extraEnvironment: { SECRET_KEY_BASE: 'placeholder' },
          command: `test "$SECRET_KEY_BASE" = placeholder && test -z "$DATABASE_URL" && ${MIGRATE} APP_DB_URL`
        })
      );

      expect(runsOf(replayed).before.output).toBe('applied 001.sql\n');
    });

    test('gives the commands the environment they start from but not its libpq variables', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, {
          environment: { ...gitEnvironment(), KEPT: 'yes', PGHOST: 'prod.example.com' },
          command: `test "$KEPT" = yes && test -z "$PGHOST" && ${MIGRATE}`
        })
      );

      expect(runsOf(replayed).before.exit).toBe(0);
    });

    test('gives the commands none of the shell’s variables that bfloo’s own programs run with', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, {
          shell: { ...gitEnvironment(), SHELL_ONLY: 'secret' },
          command: `test -z "$SHELL_ONLY" && ${MIGRATE}`
        })
      );

      expect(runsOf(replayed).before.exit).toBe(0);
    });

    test('runs git with the shell and not with the environment the commands start from', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { environment: {}, command: RECORD })
      );

      expect(runsOf(replayed).after.exit).toBe(0);
      expect(ranIn(where)).toHaveLength(2);
    });

    test('keeps the address and the password out of a problem, whatever the command prints', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const input = inputFor(connection, repo, where, {
        command: 'echo "url $DATABASE_URL"; echo "password ${DATABASE_URL#*:*:}"; exit 3'
      });

      const problem = problemOf(await replayMigrations(input));

      expect(problem).toContain('"code":3');
      expect(problem).toContain('url ***');
      expect(problem).not.toContain(input.url);
      expect(problem).not.toContain(connection.password);
      expect(problem).not.toContain(encodeURIComponent(connection.password));
    });

    test('keeps the password out of a problem when the address ends with ?sslmode=disable, as a started database’s does, also printed with the parameter cut off', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const input = inputFor(connection, repo, where, {
        url: `${urlOf(connection)}?sslmode=disable`,
        command:
          'echo "url $DATABASE_URL"; echo "cut ${DATABASE_URL%\\?sslmode=disable}"; echo "password ${DATABASE_URL#*:*:}"; exit 3'
      });

      const problem = problemOf(await replayMigrations(input));

      expect(input.url).toEndWith('?sslmode=disable');
      expect(problem).toContain('url ***');
      expect(problem).toContain(`cut postgresql://${connection.user}:***@`);
      expect(problem).not.toContain(connection.password);
      expect(problem).not.toContain(encodeURIComponent(connection.password));
    });
  });
});

// The tests that read the catalog, to tell what a replay changed and what a database holds: on
// every major. `replayMigrations` itself checks no version (the pipeline's replaying step does,
// with SUPPORTED_VERSIONS, 15 to 18)
describePostgres(
  "the run's server, the catalog read by the replay",
  () => {
    describe('replayMigrations, what it reads of the catalog', () => {
      test('gives the snapshots at the base and the head, and the diff tells what the head added', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'migrations/001.sql': USERS },
          {
            'migrations/002.sql': `ALTER TABLE users RENAME COLUMN email TO mail;
            ALTER TABLE users ADD COLUMN name text;
            CREATE TABLE posts (id integer PRIMARY KEY);`
          }
        );
        const where = join(tempFolder(), 'where');

        const replayed = runsOf(await replayMigrations(inputFor(connection, repo, where)));
        const { before, after } = replayed;

        expect(replayed.baseTakenAsEmpty).toBe(false);
        expect(before.exit).toBe(0);
        expect(before.output).toBe('applied 001.sql\n');
        expect(after.output).toBe('applied 002.sql\n');
        expect(before.snapshot.tables.map((table) => table.name)).toEqual(['users']);
        expect(diffSnapshots(before.snapshot, after.snapshot, { sameDatabase: true })).toEqual([
          {
            type: 'table-added',
            table: { namespace: 'public', name: 'posts' },
            tableKind: 'table'
          },
          {
            type: 'column-renamed',
            table: { namespace: 'public', name: 'users' },
            attnum: 2,
            before: 'email',
            after: 'mail'
          },
          {
            type: 'column-added',
            table: { namespace: 'public', name: 'users' },
            column: expect.objectContaining({ attnum: 3, name: 'name', type: 'text' })
          }
        ]);

        // The commands ran in two checkouts, which are gone with their temporary folder
        expect(ranIn(where)).toHaveLength(2);
        expect(ranIn(where).filter((folder) => existsSync(folder))).toEqual([]);
        expect(leftBehind(repo, where)).toEqual([]);
      });

      test('shows a column dropped and added again as a removal and an addition', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'migrations/001.sql': USERS },
          {
            'migrations/002.sql': `ALTER TABLE users DROP COLUMN email;
            ALTER TABLE users ADD COLUMN email text NOT NULL DEFAULT '';`
          }
        );
        const where = join(tempFolder(), 'where');

        const { before, after } = runsOf(await replayMigrations(inputFor(connection, repo, where)));

        expect(diffSnapshots(before.snapshot, after.snapshot, { sameDatabase: true })).toEqual([
          {
            type: 'column-removed',
            table: { namespace: 'public', name: 'users' },
            column: expect.objectContaining({ attnum: 2, name: 'email' })
          },
          {
            type: 'column-added',
            table: { namespace: 'public', name: 'users' },
            column: expect.objectContaining({ attnum: 3, name: 'email' })
          }
        ]);
      });

      test('refuses a database that is not empty before running anything', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE precious (id integer)');
        const repo = repoWith({ 'migrations/001.sql': USERS }, {});
        const where = join(tempFolder(), 'where');

        const replayed = await replayMigrations(inputFor(connection, repo, where));

        expect(dataOf(replayed)).toEqual({
          found: 'not_empty',
          database: connection.database,
          place: placeOf(connection),
          tables: [{ namespace: 'public', name: 'precious' }]
        });
        expect(existsSync(where)).toBe(false);
      });

      test('refuses a database holding only a table the snapshot leaves out', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE schema_migrations (version text)');
        const repo = repoWith({ 'migrations/001.sql': USERS }, {});
        const where = join(tempFolder(), 'where');

        const replayed = await replayMigrations(inputFor(connection, repo, where));

        expect(dataOf(replayed)).toEqual({
          found: 'not_empty',
          database: connection.database,
          place: placeOf(connection),
          tables: [{ namespace: 'public', name: 'schema_migrations' }]
        });
        expect(existsSync(where)).toBe(false);
      });

      test('counts every table in the schemas compared, the snapshot’s and the ones it leaves out', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE precious (id integer)');
        await sql.query('CREATE TABLE schema_migrations (version text)');
        const repo = repoWith({ 'migrations/001.sql': USERS }, {});
        const where = join(tempFolder(), 'where');

        const replayed = await replayMigrations(inputFor(connection, repo, where));

        expect(dataOf(replayed)).toEqual({
          found: 'not_empty',
          database: connection.database,
          place: placeOf(connection),
          tables: [
            { namespace: 'public', name: 'precious' },
            { namespace: 'public', name: 'schema_migrations' }
          ]
        });
        expect(existsSync(where)).toBe(false);
      });

      test('names the tables of every schema compared, ordered by schema and name', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA app;
          CREATE TABLE public.profiles (id integer);
          CREATE TABLE app.orders (id integer)`);
        const repo = repoWith({ 'migrations/001.sql': USERS }, {});
        const where = join(tempFolder(), 'where');

        const replayed = await replayMigrations(
          inputFor(connection, repo, where, { schemas: ['public', 'app'] })
        );

        expect(dataOf(replayed)).toEqual({
          found: 'not_empty',
          database: connection.database,
          place: placeOf(connection),
          tables: [
            { namespace: 'app', name: 'orders' },
            { namespace: 'public', name: 'profiles' }
          ]
        });
      });

      test('does not count a table in a schema that is not compared, a platform’s own', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA auth;
          CREATE TABLE auth.users (id integer PRIMARY KEY)`);
        const repo = repoWith({ 'migrations/001.sql': USERS }, {});
        const where = join(tempFolder(), 'where');

        const { before, after } = runsOf(await replayMigrations(inputFor(connection, repo, where)));

        // The migrations ran, and the snapshots hold the schemas compared alone
        expect(before.snapshot.tables.map((table) => table.name)).toEqual(['users']);
        expect(after.snapshot.tables.map((table) => table.name)).toEqual(['users']);
        expect(after.snapshot.schemas).toEqual(['auth', 'public']);
      });

      test('lists a table of bfloo’s own namespace as left out, and does not count it', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE SCHEMA bfloo; CREATE TABLE bfloo.runs (id integer)');
        const repo = repoWith({ 'migrations/001.sql': USERS }, {});
        const where = join(tempFolder(), 'where');

        const { before } = runsOf(await replayMigrations(inputFor(connection, repo, where)));

        expect(before.snapshot.leftOut).toContainEqual({
          namespace: 'bfloo',
          name: 'runs',
          why: 'bfloo'
        });
      });

      test('takes a database holding no table, whatever else it holds, as empty', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE TYPE mood AS ENUM ('a')");
        const repo = repoWith({ 'migrations/001.sql': USERS }, {});
        const where = join(tempFolder(), 'where');

        const { before } = runsOf(await replayMigrations(inputFor(connection, repo, where)));

        expect(before.snapshot.tables.map((table) => table.name)).toEqual(['users']);
      });

      test('keeps the schemas and the enum types the database held before anything ran, not what the migrations made', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query("CREATE SCHEMA auth; CREATE TYPE mood AS ENUM ('a')");
        const repo = repoWith(
          { 'migrations/001.sql': "CREATE SCHEMA app; CREATE TYPE app.status AS ENUM ('open')" },
          {}
        );
        const where = join(tempFolder(), 'where');

        const replayed = runsOf(
          await replayMigrations(inputFor(connection, repo, where, { schemas: ['public', 'app'] }))
        );

        // What was there before, and the schema the migrations made only after the base's run
        expect(replayed.existed).toEqual({
          schemas: ['auth', 'public'],
          enums: [{ namespace: 'public', name: 'mood' }]
        });
        expect(replayed.before.snapshot.schemas).toEqual(['app', 'auth', 'public']);
        expect(replayed.before.snapshot.enums.map(({ name }) => name)).toEqual(['status', 'mood']);
      });
    });
  },
  { versions: 'every' }
);
