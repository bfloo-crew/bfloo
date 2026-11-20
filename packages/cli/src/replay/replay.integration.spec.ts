// `replayMigrations` against the run's PostgreSQL 16 and real git repositories, with a small
// migrator standing in for the team's tool: the snapshots at the base and the head and what
// `diffSnapshots` tells of them, a command failing at either commit, the install command, the time
// limit, an interrupt, a database that holds a table or can't be read, a ref or a repository git
// can't use, the clean-up in every case, the variables the commands get, and the address kept out
// of every problem. Every problem is compared whole

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
import { plain, type Words } from '@bfloo/words';

import { diffSnapshots } from '../diff/compare.ts';
import { replayMigrations } from './replay.ts';
import type { ReplayInput } from './types.ts';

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
    command: MIGRATE,
    settings: settingsOf(connection),
    url: urlOf(connection),
    shell: gitEnvironment(),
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

// The words of a replay's problem; the test fails when the replay gave runs
function wordsOf(replayed: Awaited<ReturnType<typeof replayMigrations>>): Words {
  if (!('problem' in replayed)) {
    throw new Error('The replay gave runs, not a problem.');
  }
  return replayed.problem;
}

// The words of a replay's problem as plain text
function problemOf(replayed: Awaited<ReturnType<typeof replayMigrations>>): string {
  return plain(wordsOf(replayed));
}

// The runs of a replay; the test fails with the problem when it gave one
function runsOf(replayed: Awaited<ReturnType<typeof replayMigrations>>) {
  if ('problem' in replayed) {
    throw new Error(plain(replayed.problem));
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

      const { before, after } = runsOf(await replayMigrations(inputFor(connection, repo, where)));

      expect(before.exit).toBe(0);
      expect(before.output).toBe('applied 001.sql\n');
      expect(after.output).toBe('applied 002.sql\n');
      expect(before.snapshot.tables.map((table) => table.name)).toEqual(['users']);
      expect(diffSnapshots(before.snapshot, after.snapshot, { sameDatabase: true })).toEqual([
        { type: 'table-added', table: { namespace: 'public', name: 'posts' }, tableKind: 'table' },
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

    test('says a command that fails at the base failed there, with its exit code and output', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': 'CREATE TABLE oops (' }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(connection, repo, where));

      expect(problemOf(replayed)).toStartWith(
        `The migrate command ${MIGRATE} failed at the base commit 'main~1': it exited with code 1.\nThe end of its output:\n`
      );
      expect(problemOf(replayed)).toContain('failed 001.sql: 42601');
      expect(wordsOf(replayed)).toContainEqual({ text: MIGRATE, style: 'command' });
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

      expect(problemOf(replayed)).toStartWith(
        `The migrate command ${MIGRATE} failed at the head commit 'main': it exited with code 1.\nThe end of its output:\n`
      );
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

      expect(problemOf(replayed)).toBe(
        `The install command ${install} failed at the base commit 'main~1': it exited with code 7.\nThe end of its output:\nno registry`
      );
      expect(wordsOf(replayed)).toContainEqual({ text: install, style: 'command' });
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

      expect(problemOf(replayed)).toBe(
        `The install command ${install} failed at the head commit 'main': it exited with code 7. It printed nothing.`
      );
      expect('before' in replayed).toBe(false);
      expect(await publicTables(sql)).toBe(2);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('stops a command past its time limit and says so', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const command = `${RECORD}; sleep 60`;

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { command, timeLimit: 1000 })
      );

      expect(problemOf(replayed)).toBe(
        `The migrate command ${command} failed at the base commit 'main~1': it ran past its time limit of 1 s and was stopped. It printed nothing.`
      );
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

      expect(problemOf(replayed)).toBe(
        `The migrate command ${command} failed at the base commit 'main~1': it was stopped because the run was interrupted. It printed nothing.`
      );
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('refuses a database that is not empty before running anything', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE precious (id integer)');
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(connection, repo, where));

      expect(problemOf(replayed)).toBe(
        `The replay runs your migrations on its database, so the database must be empty: '${connection.database}' on ${placeOf(connection)} holds a table.`
      );
      expect(existsSync(where)).toBe(false);
    });

    test('refuses a database holding only a table the snapshot leaves out', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE schema_migrations (version text)');
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(connection, repo, where));

      expect(problemOf(replayed)).toBe(
        `The replay runs your migrations on its database, so the database must be empty: '${connection.database}' on ${placeOf(connection)} holds a table.`
      );
      expect(existsSync(where)).toBe(false);
    });

    test('counts every table of the database, the snapshot’s and the ones it leaves out', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE precious (id integer)');
      await sql.query('CREATE TABLE schema_migrations (version text)');
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(connection, repo, where));

      expect(problemOf(replayed)).toBe(
        `The replay runs your migrations on its database, so the database must be empty: '${connection.database}' on ${placeOf(connection)} holds 2 tables.`
      );
      expect(existsSync(where)).toBe(false);
    });

    test('takes a database holding no table, whatever else it holds, as empty', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query("CREATE TYPE mood AS ENUM ('a')");
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const { before } = runsOf(await replayMigrations(inputFor(connection, repo, where)));

      expect(before.snapshot.tables.map((table) => table.name)).toEqual(['users']);
    });

    test('says a database it can not reach, runs nothing, and shows neither address nor password', async () => {
      const { connection } = await freshDatabase();
      const unreachable = { ...connection, port: await closedPort() };
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(unreachable, repo, where));

      expect(problemOf(replayed)).toBe(
        `${placeOf(unreachable)} refused the connection: is PostgreSQL running there?`
      );
      expect(problemOf(replayed)).not.toContain(urlOf(unreachable));
      expect(problemOf(replayed)).not.toContain(connection.password);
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

      expect(problemOf(replayed)).toBe(
        `Couldn't connect to ${placeOf(connection)}: database "${connection.database}" is not currently accepting connections`
      );
      expect(problemOf(replayed)).not.toContain(urlOf(connection));
      expect(problemOf(replayed)).not.toContain(connection.password);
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

      expect(problemOf(replayed)).toBe(
        `Couldn't connect to ${placeOf(connection)}: database "${connection.database}" is not currently accepting connections`
      );
      expect(problemOf(replayed)).not.toContain(urlOf(connection));
      expect(problemOf(replayed)).not.toContain(connection.password);
      expect('before' in replayed).toBe(false);
      expect(ranIn(where)).toHaveLength(2);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('refuses a ref that does not exist, and says to fetch the full history', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { base: 'origin/gone' })
      );

      expect(problemOf(replayed)).toBe(
        "'origin/gone' names no commit in this repository. A shallow clone lacks the history before its newest commit: in CI, fetch the full history (actions/checkout with fetch-depth: 0)."
      );
      expect(wordsOf(replayed)).toContainEqual({ text: 'actions/checkout', style: 'command' });
      expect(existsSync(where)).toBe(false);
      expect(leftBehind(repo, where)).toEqual([]);
    });

    test('refuses a head that does not exist before running the base', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(inputFor(connection, repo, where, { head: 'nope' }));

      expect(problemOf(replayed)).toContain("'nope' names no commit in this repository.");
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

      expect(problemOf(replayed)).toContain("'HEAD~1' names no commit in this repository.");
      expect(problemOf(replayed)).toContain('fetch-depth: 0');
      expect(existsSync(where)).toBe(false);
    });

    test('says there is no git when the shell’s PATH holds none', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, { shell: { PATH: tempFolder() } })
      );

      expect(problemOf(replayed)).toBe('The replay needs git, and there is no git on the PATH.');
      expect(existsSync(where)).toBe(false);
    });

    test('says a folder that is no repository failed, in git’s words', async () => {
      const { connection } = await freshDatabase();
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, tempFolder(), where, { base: 'main', head: 'main' })
      );

      expect(problemOf(replayed)).toMatch(
        /^git couldn't check out the commits: not a git repository/
      );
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

    test('gives the commands the shell’s variables but not its libpq ones', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');

      const replayed = await replayMigrations(
        inputFor(connection, repo, where, {
          shell: { ...gitEnvironment(), KEPT: 'yes', PGHOST: 'prod.example.com' },
          command: `test "$KEPT" = yes && test -z "$PGHOST" && ${MIGRATE}`
        })
      );

      expect(runsOf(replayed).before.exit).toBe(0);
    });

    test('keeps the address and the password out of a problem, whatever the command prints', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, {});
      const where = join(tempFolder(), 'where');
      const input = inputFor(connection, repo, where, {
        command: 'echo "url $DATABASE_URL"; echo "password ${DATABASE_URL#*:*:}"; exit 3'
      });

      const problem = problemOf(await replayMigrations(input));

      expect(problem).toContain('it exited with code 3.');
      expect(problem).toContain('url ***');
      expect(problem).not.toContain(input.url);
      expect(problem).not.toContain(connection.password);
    });
  });
});
