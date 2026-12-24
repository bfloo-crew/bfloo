// `replayShown` for a project's first migrations, against the run's PostgreSQL 16 and a real
// repository (as of 2026-12-23): the base holds no migration file, so the team's command fails
// there, and the replay takes the base as an empty database when the command made nothing. The
// run then says so on the checklist, in true words, and in the facts it gives (`baseTakenAsEmpty`);
// it stops with the command's own error, hint and link included, when the command made a table,
// when the base holds a migration file, or when the head's command fails too

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { recordedProgress } from '../test/progress.fixtures.ts';
import { FIRST_MIGRATIONS_DOCS, FIRST_MIGRATIONS_SEE } from './constants.ts';
import { replayShown } from './replaying.ts';

// A project's files by path
type Files = Readonly<Record<string, string>>;

// A repository whose `main~1` holds the base files and `main` the head files laid over them
function repoWith(base: Files, head: Files): string {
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
  write(head);
  return repo;
}

// A project that has no migrations at its base and its first at its head
function firstMigrations(): string {
  return repoWith({ 'README.md': 'a new project' }, { 'migrations/001.sql': 'SELECT 1;' });
}

// A throwaway database given by address, as `throwawayOf` gives one
function givenOf(connection: DatabaseConnection) {
  const settings = settingsOf(connection);
  const { user, password = '', host, database } = settings;
  return {
    url: `postgresql://${user}:${encodeURIComponent(password)}@${host}:${settings.port}/${database}`,
    settings
  };
}

// The command of a project whose tool needs its migrations folder, as `dbmate` does: it fails where
// there is none, as the base has none, and does nothing where there is one
const NEEDS_FOLDER = 'test -d migrations || { echo "no migrations folder" >&2; exit 1; }';

// A command that makes a table on the database it is given, and then fails: bun's own client
// takes the address from DATABASE_URL
const MAKES_TABLE_THEN_FAILS = `"${process.execPath}" -e "const sql = new Bun.SQL(process.env.DATABASE_URL); await sql.unsafe('CREATE TABLE made (id integer)'); await sql.close(); process.exit(2)"`;

// A replay of `main~1` and `main` on a database given, with a checklist that records what it shows
async function replayOn(repo: string, connection: DatabaseConnection, command: string) {
  const progress = recordedProgress();
  const shown = progress.start({ transient: true, checklist: true });
  const replayed = await replayShown(
    {
      repo,
      base: 'main~1',
      head: 'main',
      schemas: ['public'],
      command,
      shell: gitEnvironment(),
      environment: gitEnvironment(),
      timeLimit: 30_000
    },
    givenOf(connection),
    { image: 'postgres:16', expected: { major: 16, because: { found: 'default' } } },
    shown,
    { base: 'main', startWord: 'base', head: 'feat/x' }
  );
  return { replayed, events: progress.events };
}

// A replay that must stop: the problem it gives, as its words and its link, and the checklist's
// events. Fails when the replay did not stop
async function stoppedOn(repo: string, connection: DatabaseConnection, command: string) {
  const { replayed, events } = await replayOn(repo, connection, command);
  if (!('problem' in replayed)) {
    throw new Error('The replay was not stopped.');
  }
  const { problem } = replayed;
  return {
    kind: replayed.kind,
    what: plain(problem.what),
    next: plain(problem.next),
    see: problem.see,
    events
  };
}

describePostgres('replayShown, a base with no migrations yet', () => {
  describe('a command that fails at the base and makes nothing', () => {
    test('takes the base as an empty database, says so on the checklist, and replays the head', async () => {
      const { connection } = await freshDatabase();

      const { replayed, events } = await replayOn(firstMigrations(), connection, NEEDS_FOLDER);

      expect(replayed).toMatchObject({ baseTakenAsEmpty: true });
      expect(events).toEqual([
        'start transient checklist',
        'task Using the database…',
        'succeed Used the database in BFLOO_REPLAY_DATABASE_URL',
        'task Running the migrations at main…',
        'succeed main has no migrations yet: an empty database',
        'task Running the migrations at feat/x…',
        'succeed Ran the migrations at feat/x'
      ]);
      expect(events.join('\n')).not.toContain('Ran the migrations at main');
    });

    test('gives the failed command’s own end as the base’s run, never an exit code of 0', async () => {
      const { connection } = await freshDatabase();

      const { replayed } = await replayOn(firstMigrations(), connection, NEEDS_FOLDER);

      expect(replayed).toMatchObject({
        before: { exit: 1, output: 'no migrations folder' },
        after: { exit: 0 }
      });
    });
  });

  describe('a command that fails at the base and made a table', () => {
    test('stops with the command’s error, the hint and the link included, and shows the step as failed', async () => {
      const { connection } = await freshDatabase();

      const stopped = await stoppedOn(firstMigrations(), connection, MAKES_TABLE_THEN_FAILS);

      expect(stopped.kind).toBe('replay_failed');
      expect(stopped.what).toBe('the migrate command failed at the base commit');
      expect(stopped.next).toBe(
        'run the command in a clean checkout of main to see why. If these are your first migrations, main has none to run yet.'
      );
      expect(stopped.see).toEqual({ see: FIRST_MIGRATIONS_SEE, url: FIRST_MIGRATIONS_DOCS });
      expect(stopped.events).toContain('fail The migrations at main failed');
    });
  });

  describe('a base that holds a migration file', () => {
    test('stops with the command’s error and no hint, as the base is not without migrations', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': 'SELECT 1;' }, { 'migrations/002.sql': '' });

      const stopped = await stoppedOn(repo, connection, 'exit 1');

      expect(stopped.next).toBe('run the command in a clean checkout of main to see why.');
      expect(stopped.see).toBeUndefined();
      expect(stopped.events).toContain('fail The migrations at main failed');
    });
  });

  describe('a head whose command fails too', () => {
    test('stops with the head’s own error, and says the base’s command failed too', async () => {
      const { connection } = await freshDatabase();
      // Fails at the base for want of a folder, and at the head with a code of its own
      const command = `${NEEDS_FOLDER}; test ! -d migrations || exit 5`;

      const stopped = await stoppedOn(firstMigrations(), connection, command);

      expect(stopped.what).toBe('the migrate command failed at the head commit');
      expect(stopped.next).toBe(
        'run the command in a clean checkout of feat/x to see why. The migrate command failed at main too (exit code 1), which has no migrations yet: anything it made there is still in the throwaway database.'
      );
      expect(stopped.see).toBeUndefined();
      expect(stopped.events).toEqual([
        'start transient checklist',
        'task Using the database…',
        'succeed Used the database in BFLOO_REPLAY_DATABASE_URL',
        'task Running the migrations at main…',
        'succeed main has no migrations yet: an empty database',
        'task Running the migrations at feat/x…',
        'fail The migrations at feat/x failed'
      ]);
    });
  });
});
