// `bfloo review` and `bfloo gate` when the team's command fails at a base that has no migrations
// yet, against the run's PostgreSQL 16 and real git repositories. A command that made nothing
// before it failed (as of 2026-12-23) takes the base as an empty database: the run goes on, says so
// in the terminal, the pull request comment and the record, and the head's own failure stops it. A
// command that made a table first (as of 2026-12-04) stops the run: the sentence about first
// migrations and the link to the manual's section are in the terminal, in `--json` and in the pull
// request comment, for the migrate command and for the install command, and in no other case: not
// when the base already holds a migration, nor when the head holds none, nor at the head. Also
// `bfloo gate`'s sentence for a deployed commit with none, its drift on a target that is not
// empty, a git-history guard run in the gate's small environment, and, with a recording git, that
// a replay that passes lists no tree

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

import { MANUAL_FOLDER } from '../../manual/folder.ts';
import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { SOUND } from '../../test/config.fixtures.ts';
import { NOT_CHECKED_LINE } from '../../test/manual.fixtures.ts';
import { MASKED_VERSION, maskedVersion } from '../../test/server-version.fixtures.ts';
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
    stdout: maskedVersion(render(outcome.stdout, 0)),
    stderr: render(outcome.stderr, 0)
  };
}

// The test migrator's file, by its absolute path
const MIGRATOR = join(import.meta.dirname, '../../test/migrator.fixtures.ts');

// The command that runs the test migrator, with the bun that runs the tests
const MIGRATE = `"${process.execPath}" "${MIGRATOR}"`;

// A command that makes a table on the database it is given and then fails with exit code 2, as a
// tool that ran a statement before it found no migrations would: bun's own client reads the
// address from DATABASE_URL, where both commands put it
const MAKES_TABLE_THEN_FAILS = `"${process.execPath}" -e "const sql = new Bun.SQL(process.env.DATABASE_URL); await sql.unsafe('CREATE TABLE made (id integer)'); await sql.close(); process.exit(2)"`;

// A pull request that brings the project's first migration, a table of users, to a base with none
const FIRST_USERS = () =>
  repoWith(
    { 'notes.txt': 'one' },
    { 'migrations/001.sql': 'CREATE TABLE users (id integer PRIMARY KEY);' }
  );

// `bfloo gate` of `main~1` and `main` in a repository, against an empty target, with a migrate
// command, as a person reads its outcome. The gate gives its commands a small environment alone,
// so a command that runs here runs as a gate runs it. `onTarget` is SQL run on the target before
// the gate reads it (as of 2026-12-23), for a target that is not empty
async function gating(
  repo: string,
  connection: DatabaseConnection,
  migrate: string,
  onTarget: string = '',
  more: string[] = []
) {
  const target = await freshDatabase();
  if (onTarget !== '') {
    await target.sql.query(onTarget);
  }
  const outcome = await run(
    [
      'gate',
      '--env',
      'local',
      '--deployed',
      'main~1',
      '--head',
      'main',
      '--migrate',
      migrate,
      ...more
    ],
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
    stdout: maskedVersion(render(outcome.stdout, 0)),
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
    test('names the deployed commit in the sentence, and links the manual, when the command made a table first', async () => {
      const { connection } = await freshDatabase();

      const outcome = await gating(FIRST(), connection, MAKES_TABLE_THEN_FAILS);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('the migrate command failed at the deployed commit');
      expect(outcome.stderr).toContain(SENTENCE);
      expect(outcome.stderr).toEndWith(`${LINK}\n`);
    });

    test('takes the deployed commit as an empty database when the command made nothing, and says so (as of 2026-12-23)', async () => {
      const { connection } = await freshDatabase();
      const repo = FIRST_USERS();

      const outcome = await gating(repo, connection, MIGRATE);
      const short = (ref: string) => git(repo, 'rev-parse', ref).trim().slice(0, 7);

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: [
          'bfloo gate · passed · nothing blocks this deploy',
          '',
          `  local matches main~1 ${short('main~1')}  ✓ no drift in what was checked`,
          `  main~1 ${short('main~1')} ──▶ main ${short('main')}`,
          '',
          '  • main~1 has no migrations yet: compared with an empty database',
          '',
          '  Schemas',
          '    ✓ compared (1)   public   (bfloo/config.yaml)',
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  + users   table added',
          '',
          `  Replayed on PostgreSQL ${MASKED_VERSION}.`,
          '',
          "  Not compared: schema_migrations (a migration tool's own table)",
          '',
          '  Checked: tables, columns, constraints, indexes and enum types.',
          `  ${NOT_CHECKED_LINE}`,
          ''
        ].join('\n'),
        stderr: ''
      });
    });

    test('reports the drift of a target that is not empty and blocks, as the deployed commit made nothing', async () => {
      const { connection } = await freshDatabase();

      const outcome = await gating(
        FIRST_USERS(),
        connection,
        MIGRATE,
        'CREATE TABLE accounts (id integer PRIMARY KEY)'
      );

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stdout).toStartWith(
        'bfloo gate · blocked · local has drifted from what main~1 deploys\n'
      );
      expect(outcome.stdout).toContain(
        '  • main~1 has no migrations yet: compared with an empty database\n'
      );
      expect(outcome.stdout).toContain('  Drift on local\n');
      expect(outcome.stdout).toContain('accounts');
    });

    test('says it in the record: the deployed commit was taken as an empty database', async () => {
      const { connection } = await freshDatabase();
      const record = join(tempFolder(), 'record.json');

      const outcome = await gating(FIRST_USERS(), connection, MIGRATE, '', ['--record', record]);

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(readFileSync(record, 'utf8')).run).toMatchObject({
        base_taken_as_empty: true
      });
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

    test('lists each tree once for a command that fails at the base, which the recording sees', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewedWithRecordingGit(FIRST(), connection, 'exit 3');

      // The command fails at the head too, so the run ends with exit code 4 after the base was
      // taken as empty: the two trees were listed once, never again for the error's hint
      expect(outcome.exitCode).toBe(4);
      expect(outcome.calls.split('\n').filter((call) => call.includes('--full-tree'))).toHaveLength(
        2
      );
    });
  });

  describe('bfloo review, a command that fails at a base with no migrations and made nothing (as of 2026-12-23)', () => {
    test('takes the base as an empty database, and says it in the terminal in one note', async () => {
      const { connection } = await freshDatabase();
      const repo = FIRST_USERS();
      const short = (ref: string) => git(repo, 'rev-parse', ref).trim().slice(0, 7);

      const outcome = await reviewing(repo, connection, MIGRATE);

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: [
          'bfloo review · passed · no destructive or risky steps found in what was checked',
          '',
          `  main~1 ${short('main~1')} ──▶ main ${short('main')}`,
          '  from where main branched off main~1',
          '',
          '  • main~1 has no migrations yet: compared with an empty database',
          '',
          '  Schemas',
          '    ✓ compared (1)   public   (bfloo/config.yaml)',
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  + users   table added',
          '',
          `  Replayed on PostgreSQL ${MASKED_VERSION} (BFLOO_REPLAY_DATABASE_URL).`,
          '',
          "  Not compared: schema_migrations (a migration tool's own table)",
          '',
          '  Checked: tables, columns, constraints, indexes and enum types.',
          `  ${NOT_CHECKED_LINE}`,
          ''
        ].join('\n'),
        stderr: ''
      });
    });

    test('takes the base as empty for the install command too', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(
        FIRST_USERS(),
        connection,
        MIGRATE,
        '--install',
        'test -d migrations || exit 5'
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain(
        '  • main~1 has no migrations yet: compared with an empty database\n'
      );
      expect(outcome.stdout).toContain('  + users   table added\n');
    });

    test('says it once in the pull request comment, as a note, and in the record', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const comment = join(out, 'comment.md');
      const record = join(out, 'record.json');

      const outcome = await reviewing(
        FIRST_USERS(),
        connection,
        MIGRATE,
        '--comment',
        comment,
        '--record',
        record,
        '--base-branch',
        'main'
      );
      const text = readFileSync(comment, 'utf8');

      expect(outcome.exitCode).toBe(0);
      expect(text).toContain(
        [
          '> [!NOTE]',
          '> `main` has no migrations yet, so this pull request was compared with an empty database.'
        ].join('\n')
      );
      expect(text.split('has no migrations yet').length - 1).toBe(1);
      expect(JSON.parse(readFileSync(record, 'utf8')).run).toMatchObject({
        base_taken_as_empty: true
      });
    });

    test('says it in --json as a field of the run and nothing else', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(FIRST_USERS(), connection, MIGRATE, '--json');
      const record = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(0);
      expect(record.run.base_taken_as_empty).toBe(true);
      expect(record.outcome).toBe('passed');
    });

    test('says nothing of it for a pull request whose base passes', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(LATER(), connection, 'true');

      expect(outcome.stdout).not.toContain('no migrations yet');
    });

    test('stops with the head’s own error when the head’s command fails too, and says nothing of first migrations', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(FIRST(), connection, 'exit 3');

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('the migrate command failed at the head commit');
      expect(outcome.stderr).not.toContain('first migrations');
      expect(outcome.stderr).not.toContain('when-the-base-has-no-migrations-yet');
    });
  });

  describe('bfloo review, a command that fails at a base with no migrations after making a table', () => {
    test('says it in the terminal for the migrate command, and links the manual', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(FIRST(), connection, MAKES_TABLE_THEN_FAILS);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toEndWith(
        `  Next: run the command in a clean checkout of main~1 to see why. ${SENTENCE}\n  ${LINK}\n`
      );
    });

    test('says it for the install command too', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(
        FIRST(),
        connection,
        'true',
        '--install',
        MAKES_TABLE_THEN_FAILS
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('the install command failed at the base commit');
      expect(outcome.stderr).toContain(SENTENCE);
      expect(outcome.stderr).toEndWith(`${LINK}\n`);
    });

    test('says it in --json, in the problem’s message', async () => {
      const { connection } = await freshDatabase();

      const outcome = await reviewing(FIRST(), connection, MAKES_TABLE_THEN_FAILS, '--json');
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

      const outcome = await reviewing(
        FIRST(),
        connection,
        MAKES_TABLE_THEN_FAILS,
        '--comment',
        comment
      );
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
