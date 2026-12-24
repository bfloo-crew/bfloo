// `bfloo review` against the run's PostgreSQL (the tests that read the catalog run on each of 15
// to 18, as of 2026-11-25, the review replaying on the major of the database it is given, or the
// one `--engine-version` or the config's `version` names) and real git repositories,
// with a small migrator standing in for the team's tool: a pull request that passes and one that
// fails, one whose base moved on, a rename told from a drop, the comment and the record it writes
// (and where), `--json`, each problem with its exit code and no record, a comment only for a run
// that could not run after its commits were found (as of 2026-11-30), the install command,
// the checklist, the major it replays on (the option, the config's key, the keys that disagree, a
// config with problems) and the address kept out of everything printed or written

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { type HeldLock, takeLock } from '@bfloo/database/connection/lock';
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

import { ACCEPTED_DANGERS_DOCS } from '../../acceptance/constants.ts';
import { MANUAL_FOLDER } from '../../manual/folder.ts';
import { render } from '../../output/terminal.ts';
import { REPLAY_LOCK_KEY } from '../../pipeline/constants.ts';
import { run } from '../../program/run.ts';
import { SOUND } from '../../test/config.fixtures.ts';
import { fakeDocker } from '../../test/docker.fixtures.ts';
import { FINDINGS_DOCS, NOT_CHECKED_LINE } from '../../test/manual.fixtures.ts';
import { recordedProgress } from '../../test/progress.fixtures.ts';
import { MASKED_VERSION, maskedVersion, versionOf } from '../../test/server-version.fixtures.ts';
import {
  PLATFORM_BASE,
  PLATFORM_MIGRATION,
  PLATFORM_REFERENCES,
  PLATFORM_STAND_IN
} from '../../test/supabase.fixtures.ts';
import { VERSION } from '../../version/version.ts';
import { COMMANDS } from '../registry.ts';

// The rule above and below the entries to paste, as a pipe shows it: 30 columns, two spaces in
const RULE = `  ${'─'.repeat(30)}`;

// The test migrator, run with the bun that runs the tests, by absolute paths
const MIGRATE = `"${process.execPath}" "${join(import.meta.dirname, '../../test/migrator.fixtures.ts')}"`;

// The first migration of the projects below: users with an id and an email
const USERS = 'CREATE TABLE users (id integer PRIMARY KEY, email text NOT NULL);';

// A finding's closing link in the comment: its code, linked to its section of the findings page
function codeLink(code: string): string {
  return `[\`${code}\`](${FINDINGS_DOCS}#${code})`;
}

// Where a development build's images are read from, which the tests' build is
const IMAGES = 'https://raw.githubusercontent.com/bfloo-crew/bfloo/main/assets/comment';

// The banner of a verdict in the comment, a narrow file and a wide one
function bannerOf(name: 'passed' | 'accepted' | 'failed' | 'not-run', alt: string): string {
  return `<picture><source media="(max-width: 1219px)" srcset="${IMAGES}/banner-${name}-narrow.svg" width="280" height="48"><img src="${IMAGES}/banner-${name}.svg" width="720" height="48" alt="${alt}"></picture>`;
}

// A group's title in the comment: its icon (no alternative text, the words say it), and the count and word
function titleOf(icon: string, words: string): string {
  return `### <picture><img src="${IMAGES}/${icon}-title.svg" width="19" height="22" align="absmiddle" alt=""></picture> ${words}`;
}

// The compared line of the comment, from the two sides as it writes them
function comparedOf(head: string, base: string): string {
  return `<picture><img src="${IMAGES}/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture> Compared ${head} with ${base}`;
}

// What the footer says before the files written: which PostgreSQL it ran on (masked) and that the
// database given in the variable chose the major (as of 2026-11-27), what was checked and what was
// not (as of 2026-11-23), and between them the tables left out, as every run here leaves out the
// migration tool's table the test migrator keeps; the groups a blank line apart (as of 2026-11-28)
const FOOTER_LINES = [
  `  Replayed on PostgreSQL ${MASKED_VERSION} (BFLOO_REPLAY_DATABASE_URL).`,
  '',
  "  Not compared: schema_migrations (a migration tool's own table)",
  '',
  '  Checked: tables, columns, constraints, indexes and enum types.',
  `  ${NOT_CHECKED_LINE}`
];

// The Schemas block of a review of a project that lists `public` and whose databases hold no other
// schema, after a blank line (as of 2026-11-28)
const SCHEMAS_LINES = ['', '  Schemas', '    ✓ compared (1)   public   (bfloo/config.yaml)'];

// The direction a review of `main~1` and `main` shows: the merge base, which is `main~1`, then the
// head, and where the head branched off, and under them the Schemas block
function directionOf(repo: string): string[] {
  return [
    `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
    '  from where main branched off main~1',
    ...SCHEMAS_LINES
  ];
}

// The config of a project with two databases, in one environment
const REVIEW_CONFIG = [
  'databases:',
  '  main: { schemas: [public] }',
  '  analytics: { schemas: [public] }',
  'environments:',
  '  production:',
  '    connections:',
  '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
  '      analytics: { url: { env: ANALYTICS_DATABASE_URL } }',
  ''
].join('\n');

// The config of a project with two databases, `main` and `analytics`, each with the
// `version` given (left out for none), in one environment
function configOf(main?: number, analytics?: number): string {
  const keyed = (name: string, major: number | undefined) =>
    major === undefined
      ? [`  ${name}: { schemas: [public] }`]
      : [`  ${name}:`, '    schemas: [public]', `    version: ${major}`];
  return [
    'databases:',
    ...keyed('main', main),
    ...keyed('analytics', analytics),
    'environments:',
    '  production:',
    '    connections:',
    '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
    '      analytics: { url: { env: ANALYTICS_DATABASE_URL } }',
    ''
  ].join('\n');
}

// A sound file of accepted dangers, accepting one danger
const SOUND_TEXT = [
  'dangers:',
  '  - code: column-dropped',
  '    schema: public',
  '    table: users',
  '    column: nickname',
  '    reason: Unused since March.',
  ''
].join('\n');

// A file of accepted dangers with two problems: a reason left out and a code that is only a note
const BAD_TEXT = [
  'dangers:',
  '  - code: column-dropped',
  '    schema: public',
  '    table: users',
  '    column: nickname',
  '  - code: index-added',
  '    reason: Fine.',
  ''
].join('\n');

// The sound file as the files of a repository, by its path
const SOUND_FILE = { 'bfloo/accepted-dangers.yaml': SOUND_TEXT };

// The bad file as the files of a repository, by its path
const BAD_FILE = { 'bfloo/accepted-dangers.yaml': BAD_TEXT };

// A file that accepts nothing, as the files of a repository, by its path
const EMPTY_FILE = { 'bfloo/accepted-dangers.yaml': 'dangers: []\n' };

// A project's files by path: migrations and the like
type Files = Readonly<Record<string, string>>;

// Writes files into a repository's working folder without committing them
function writeFiles(repo: string, files: Files): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
}

// Writes files into a repository and commits them
function commitFiles(repo: string, files: Files): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'commit');
}

// A repository with the sound config of a project in its working folder, to be committed with the
// first files: a review needs one (as of 2026-11-28), and a test that names its own config
// overwrites this one
function newRepo(): string {
  const repo = createRepo();
  writeFiles(repo, { 'bfloo/config.yaml': SOUND });
  return repo;
}

// A repository with the migrations of a pull request that adds a table and no config at all: what
// a review refuses
function repoWithoutConfig(): string {
  const repo = createRepo();
  commitFiles(repo, { 'migrations/001.sql': USERS });
  commitFiles(repo, { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' });
  return repo;
}

// A repository whose `main~1` holds the base files and `main` the head files laid over them
function repoWith(base: Files, head: Files): string {
  const repo = newRepo();
  commitFiles(repo, base);
  commitFiles(repo, head);
  return repo;
}

// A pull request that only adds a table
function addingATable(): string {
  return repoWith(
    { 'migrations/001.sql': USERS },
    { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
  );
}

// A pull request that drops a column
function droppingAColumn(): string {
  return repoWith(
    { 'migrations/001.sql': USERS },
    { 'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;' }
  );
}

// A pull request whose one migration is this SQL
function changingWith(sql: string): string {
  return repoWith({ 'migrations/001.sql': USERS }, { 'migrations/002.sql': sql });
}

// A repository where `topic` branched off `main` after migration 001, adds an index on
// `users.email`, and `main` then dropped that column in its own migration 003
function movedOnBase(): string {
  const repo = newRepo();
  commitFiles(repo, { 'migrations/001.sql': USERS });
  git(repo, 'switch', '-q', '-c', 'topic');
  commitFiles(repo, { 'migrations/002.sql': 'CREATE INDEX users_email_idx ON users (email);' });
  git(repo, 'switch', '-q', 'main');
  commitFiles(repo, { 'migrations/003.sql': 'ALTER TABLE users DROP COLUMN email;' });
  return repo;
}

// The address of a test's database, as a person's CI would set it
function urlOf(connection: DatabaseConnection): string {
  const { user, password, host, port, database } = connection;
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

// `bfloo review` with its arguments in a folder, with the shell given, as a person reads its
// outcome, the run's server version masked (`maskedVersion`) so no expected text knows its minor;
// the specs of the version itself read the outcome unmasked
async function review(args: string[], cwd: string, shell: Record<string, string>) {
  const outcome = await run(['review', ...args], COMMANDS, { cwd, shell });
  return {
    exitCode: outcome.exitCode,
    stdout: maskedVersion(render(outcome.stdout, 0)),
    stderr: render(outcome.stderr, 0)
  };
}

// The arguments of a review of `main~1` and `main` by this migrate command, with more after them
function argsWith(migrate: string, ...more: string[]): string[] {
  return ['--base', 'main~1', '--head', 'main', '--migrate', migrate, ...more];
}

// The arguments of a review of `main~1` and `main` by the test migrator, with more after them
function argsOf(...more: string[]): string[] {
  return argsWith(MIGRATE, ...more);
}

// Expects text that a run printed to hold neither the address nor its password, but the blanks
// that stand in their place
function expectBlanked(printed: string, connection: DatabaseConnection): void {
  expect(printed).toContain('***');
  expect(printed).not.toContain(connection.password);
  expect(printed).not.toContain(encodeURIComponent(connection.password));
  expect(printed).not.toContain(urlOf(connection));
}

// Expects text that a failing command's output reached to show the passwords of the test that
// printed them as blanks: the given database's, bare and in another address, and an address's no
// one listed
function expectPasswordsBlanked(printed: string, connection: DatabaseConnection): void {
  expectBlanked(printed, connection);

  expect(printed).toContain('the password is ***');
  expect(printed).toContain('postgres://app:***@elsewhere.example.com/app');
  expect(printed).toContain('postgres://other:***@else.example.com:5432/db');
  expect(printed).not.toContain('hunter2xyz');
}

// The shell of a test: git's environment and the database's address
function shellOf(connection: DatabaseConnection, extra: Record<string, string> = {}) {
  return { ...gitEnvironment(), BFLOO_REPLAY_DATABASE_URL: urlOf(connection), ...extra };
}

// The lock another run of bfloo holds on a throwaway database while it replays, taken by the test;
// the test releases it. Fails when it can't be taken
async function holdingThrowaway(connection: DatabaseConnection): Promise<HeldLock> {
  const held = await takeLock(settingsOf(connection), REPLAY_LOCK_KEY);
  if (!('lock' in held)) throw new Error('The test could not take the lock.');
  return held.lock;
}

// The first seven characters of the commit a ref names in a repository, as the text shows it
function shortOf(repo: string, ref: string): string {
  return git(repo, 'rev-parse', ref).trim().slice(0, 7);
}

// The full hash of the commit a ref names in a repository
function commitOf(repo: string, ref: string): string {
  return git(repo, 'rev-parse', ref).trim();
}

// Text lines as a stream holds them: each ended by a line break
function linesOf(...lines: string[]): string {
  return `${lines.join('\n')}\n`;
}

// What a file that can't be written because its folder is missing is said as, on stderr: the error
// of a run that was made, whose file could not be written
function couldNotWrite(path: string): string {
  return linesOf(
    `✗ bfloo review could not write ${path}`,
    '',
    '  why   nothing is at that path',
    '',
    '  Next: check that the folder exists and can be written to, then run it again.'
  );
}

// The record of a `--json` run, parsed
function recordIn(stdout: string): {
  findings: { code: string; severity: string }[];
  changes: { type: string }[];
  outcome: string;
} {
  return JSON.parse(stdout);
}

describePostgres("the run's server", () => {
  describe('bfloo review', () => {
    test('passes a pull request that only adds a table, writing the comment and the record', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      const out = tempFolder();
      const comment = join(out, 'comment.md');
      const record = join(out, 'record.json');

      const outcome = await review(
        argsOf('--comment', comment, '--record', record),
        repo,
        shellOf(connection)
      );

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo review · passed · no destructive or risky steps found in what was checked',
          '',
          ...directionOf(repo),
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  + posts   table added',
          '',
          ...FOOTER_LINES,
          '',
          `  Wrote the comment to ${comment}.`,
          `  Wrote the record to ${record}.`
        ),
        stderr: ''
      });
      expect(readFileSync(comment, 'utf8')).toStartWith('<!-- bfloo:review -->\n');
      expect(readFileSync(comment, 'utf8')).toContain(
        `\n${bannerOf('passed', 'bfloo review passed')}\n`
      );
      expect(readFileSync(comment, 'utf8')).toContain(
        '\n**Passed:** nothing destructive or risky found in tables, columns, constraints, indexes and enum types.\n'
      );
      expect(maskedVersion(readFileSync(comment, 'utf8'))).toContain(
        `<summary>What was checked: 1 of 1 schema, on PostgreSQL ${MASKED_VERSION}</summary>`
      );
      expect(maskedVersion(readFileSync(comment, 'utf8'))).toContain(
        `#### How it was run\n\n- PostgreSQL ${MASKED_VERSION}, the version of the database given in \`BFLOO_REPLAY_DATABASE_URL\`\n- On the database given in \`BFLOO_REPLAY_DATABASE_URL\`\n`
      );
      expect(readFileSync(comment, 'utf8')).toContain(
        `${titleOf('added', '1 Added')}\n\n#### Changes to \`public\` schema\n\n1. Table **\`posts\`** added.\n`
      );
      // The Equivalent SQL, the statement written by the Bfloo CLI under its item
      expect(readFileSync(comment, 'utf8')).toContain(
        '<summary>Equivalent SQL</summary>\n\n```sql\n-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.\n-- These are not the statements the migrations ran.\n\n-- Added 1\nCREATE TABLE public.posts ('
      );

      const written = JSON.parse(readFileSync(record, 'utf8'));

      expect(written).toEqual({
        format_version: 1,
        bfloo_version: VERSION,
        base: { ref: 'main~1', commit: commitOf(repo, 'main~1') },
        head: { ref: 'main', commit: commitOf(repo, 'main') },
        database: null,
        engine_version: await versionOf(connection),
        submodules: false,
        run: {
          major_from: 'database',
          image: null,
          database: 'given',
          submodules_moved: [],
          migration_files_changed: true,
          migrations_removed: [],
          migrations_edited: [],
          base_taken_as_empty: false
        },
        schemas: { compared: ['public'], not_compared: [], not_found: [], removed: [] },
        references: [],
        changes: written.changes,
        findings: [],
        left_out: [
          {
            namespace: 'public',
            name: 'schema_migrations',
            why: 'bookkeeping',
            tool: 'Rails, golang-migrate, dbmate and Ecto'
          }
        ],
        checked: ['tables', 'columns', 'constraints', 'indexes', 'enum_types'],
        not_checked: [
          'views',
          'functions',
          'triggers',
          'rules',
          'sequences',
          'domains',
          'composite_types',
          'range_types',
          'base_types',
          'casts_and_operators',
          'collations_and_conversions',
          'text_search',
          'languages_and_access_methods',
          'statistics_objects',
          'foreign_data',
          'publications_and_subscriptions',
          'extensions',
          'schemas',
          'table_options',
          'column_options',
          'inheritance',
          'comments_and_security_labels',
          'row_security',
          'owners',
          'grants',
          'default_privileges',
          'roles',
          'cluster_objects',
          'rows'
        ],
        counts: { danger: 0, warning: 0, note: 0, accepted: 0 },
        outcome: 'passed'
      });
      expect(written.changes).toHaveLength(1);
      expect(written.changes[0]).toMatchObject({ type: 'table-added' });
    });

    test('fails a pull request that drops a column, naming the finding in the text and the record', async () => {
      const { connection } = await freshDatabase();
      const repo = droppingAColumn();
      const record = join(tempFolder(), 'record.json');

      const outcome = await review(argsOf('--record', record), repo, shellOf(connection));
      const written = JSON.parse(readFileSync(record, 'utf8'));

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).toBe(
        linesOf(
          'bfloo review · failed · 1 danger blocks this pull request',
          '',
          ...directionOf(repo),
          '',
          '  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes',
          '',
          '  users',
          '  └─ ✗ email   dropped: its data is lost  column-dropped',
          '',
          '  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.',
          '',
          RULE,
          'dangers:',
          '  - code: column-dropped',
          '    schema: public',
          '    table: users',
          '    column: email',
          '    reason: <why it is safe>',
          RULE,
          '',
          `  How to accept a danger: ${ACCEPTED_DANGERS_DOCS}`,
          `  What each finding means: ${FINDINGS_DOCS}`,
          '',
          ...FOOTER_LINES,
          '',
          `  Wrote the record to ${record}.`
        )
      );
      expect(written.outcome).toBe('failed');
      expect(written.counts).toEqual({ danger: 1, warning: 0, note: 0, accepted: 0 });
      expect(written.findings).toMatchObject([
        {
          code: 'column-dropped',
          severity: 'danger',
          sentence: expect.stringContaining('`users.email` is dropped'),
          docs: `${FINDINGS_DOCS}#column-dropped`
        }
      ]);
      expect(written.changes).toMatchObject([{ type: 'column-removed' }]);
    });

    test('prints the record as one line of JSON with --json, with the same exit code', async () => {
      const { connection } = await freshDatabase();
      const repo = droppingAColumn();

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));
      const printed = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout.trimEnd().split('\n')).toHaveLength(1);
      expect(printed).toEqual({
        format_version: 1,
        bfloo_version: VERSION,
        base: { ref: 'main~1', commit: commitOf(repo, 'main~1') },
        head: { ref: 'main', commit: commitOf(repo, 'main') },
        database: null,
        engine_version: MASKED_VERSION,
        submodules: false,
        run: {
          major_from: 'database',
          image: null,
          database: 'given',
          submodules_moved: [],
          migration_files_changed: true,
          migrations_removed: [],
          migrations_edited: [],
          base_taken_as_empty: false
        },
        schemas: { compared: ['public'], not_compared: [], not_found: [], removed: [] },
        references: [],
        changes: printed.changes,
        findings: printed.findings,
        left_out: printed.left_out,
        checked: ['tables', 'columns', 'constraints', 'indexes', 'enum_types'],
        not_checked: [
          'views',
          'functions',
          'triggers',
          'rules',
          'sequences',
          'domains',
          'composite_types',
          'range_types',
          'base_types',
          'casts_and_operators',
          'collations_and_conversions',
          'text_search',
          'languages_and_access_methods',
          'statistics_objects',
          'foreign_data',
          'publications_and_subscriptions',
          'extensions',
          'schemas',
          'table_options',
          'column_options',
          'inheritance',
          'comments_and_security_labels',
          'row_security',
          'owners',
          'grants',
          'default_privileges',
          'roles',
          'cluster_objects',
          'rows'
        ],
        counts: { danger: 1, warning: 0, note: 0, accepted: 0 },
        outcome: 'failed'
      });
      expect(printed.changes).toMatchObject([{ type: 'column-removed' }]);
      expect(printed.findings).toMatchObject([{ code: 'column-dropped', severity: 'danger' }]);
    });

    test('reviews HEAD as the head when --head is left out', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();

      const outcome = await review(
        ['--base', 'main~1', '--migrate', MIGRATE, '--json'],
        repo,
        shellOf(connection)
      );

      expect(JSON.parse(outcome.stdout).head).toEqual({
        ref: 'HEAD',
        commit: commitOf(repo, 'HEAD')
      });
    });

    test('shows the branch HEAD is on as the head, the record keeping HEAD as typed', async () => {
      const { connection } = await freshDatabase();
      const again = await freshDatabase();
      const repo = addingATable();
      git(repo, 'switch', '-q', '-c', 'add-posts');
      const comment = join(tempFolder(), 'comment.md');
      const args = ['--base', 'main~1', '--migrate', MIGRATE];

      const text = await review([...args, '--comment', comment], repo, shellOf(connection));
      const record = await review([...args, '--json'], repo, shellOf(again.connection));

      expect(text.stdout).toContain(
        `  main~1 ${shortOf(repo, 'main~1')} ──▶ add-posts ${shortOf(repo, 'HEAD')}\n  from where add-posts branched off main~1\n`
      );
      // The comment, given no branch's name, names the two commits as seven characters, not `HEAD`
      expect(readFileSync(comment, 'utf8')).toContain(
        `${comparedOf(`\`${shortOf(repo, 'HEAD')}\``, `\`${shortOf(repo, 'main~1')}\``)}\n`
      );
      expect(JSON.parse(record.stdout).head.ref).toBe('HEAD');
    });

    test('names the pull request’s branches in the comment’s compared line and links them to GitHub', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      const comment = join(tempFolder(), 'comment.md');

      const outcome = await review(
        argsOf(
          '--head-branch',
          'feat/add-posts',
          '--base-branch',
          'main',
          '--repository-url',
          'https://github.com/bfloo-crew/bfloo/',
          '--comment',
          comment
        ),
        repo,
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(readFileSync(comment, 'utf8')).toContain(
        `${comparedOf(
          '[`feat/add-posts`](https://github.com/bfloo-crew/bfloo/tree/feat/add-posts)',
          '[`main`](https://github.com/bfloo-crew/bfloo/tree/main)'
        )}\n`
      );
    });

    test('links the two commits when the repository’s address is given and no branch', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      const comment = join(tempFolder(), 'comment.md');

      await review(
        argsOf('--repository-url', 'https://github.com/bfloo-crew/bfloo', '--comment', comment),
        repo,
        shellOf(connection)
      );

      expect(readFileSync(comment, 'utf8')).toContain(
        `${comparedOf(
          `[\`${shortOf(repo, 'HEAD')}\`](https://github.com/bfloo-crew/bfloo/commit/${commitOf(repo, 'HEAD')})`,
          `[\`${shortOf(repo, 'main~1')}\`](https://github.com/bfloo-crew/bfloo/commit/${commitOf(repo, 'main~1')})`
        )}\n`
      );
    });

    test('refuses a repository address that is not a web address, as a wrong call', async () => {
      const { connection } = await freshDatabase();

      const outcome = await review(
        argsOf('--repository-url', 'github.com/o/r'),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(2);
      expect(outcome.stderr).toContain(
        "--repository-url must be the repository's web address, such as https://github.com/owner/repo, not 'github.com/o/r'"
      );
    });

    test('writes the whole text to the summary file, the comment’s own when nothing is cut, and says it (as of 2026-11-30)', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const comment = join(out, 'comment.md');
      const summary = join(out, 'summary.md');

      const outcome = await review(
        argsOf('--comment', comment, '--summary', summary),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toEndWith(
        `\n  Wrote the comment to ${comment}.\n  Wrote the summary to ${summary}.\n`
      );
      expect(readFileSync(summary, 'utf8')).toBe(readFileSync(comment, 'utf8'));
      expect(readFileSync(summary, 'utf8')).toContain('<summary>Equivalent SQL</summary>');
    });

    test('says the record holds the cut list when it writes the record, and names --record when not (as of 2026-12-23)', async () => {
      const { connection } = await freshDatabase();
      const other = await freshDatabase();
      const record = join(tempFolder(), 'record.json');
      // A migration making 22 tables, two more than the list shows
      const tables = Array.from(
        { length: 22 },
        (_, number) => `CREATE TABLE t${String(number).padStart(2, '0')} (id integer PRIMARY KEY);`
      ).join('\n');
      const repo = changingWith(tables);

      const written = await review(argsOf('--record', record), repo, shellOf(connection));
      const unwritten = await review(argsOf(), repo, shellOf(other.connection));

      expect(written.stdout).toContain('  and 2 more changes: the record holds them all\n');
      expect(written.stdout).not.toContain('writes them all');
      expect(unwritten.stdout).toContain('  and 2 more changes: --record <file> writes them all\n');
      expect(JSON.parse(readFileSync(record, 'utf8')).changes).toHaveLength(22);
    });

    test('cuts the comment to the limit but not the summary, and links the cut lists to --run-url', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const comment = join(out, 'comment.md');
      const summary = join(out, 'summary.md');
      const runUrl = 'https://github.com/o/r/actions/runs/1';
      // A migration making so many tables that the comment passes GitHub's limit
      const tables = Array.from(
        { length: 1200 },
        (_, number) =>
          `CREATE TABLE a_table_with_a_long_name_to_fill_the_comment_${number} (id integer PRIMARY KEY);`
      ).join('\n');

      const outcome = await review(
        argsOf('--comment', comment, '--summary', summary, '--run-url', runUrl),
        changingWith(tables),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(readFileSync(comment, 'utf8').length).toBeLessThanOrEqual(65_536);
      expect(readFileSync(summary, 'utf8').length).toBeGreaterThan(65_536);
      expect(readFileSync(comment, 'utf8')).toContain(`[this run's job summary](${runUrl})`);
    });

    test('writes the summary alone when no comment is asked for', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const summary = join(out, 'summary.md');

      const outcome = await review(
        argsOf('--summary', summary),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(readFileSync(summary, 'utf8')).toStartWith('<!-- bfloo:review -->\n');
    });

    test('refuses a run’s address that is not a web address, and one file for the summary and the comment, as wrong calls', async () => {
      const { connection } = await freshDatabase();

      const address = await review(
        argsOf('--run-url', 'github.com/o/r/actions/runs/1'),
        addingATable(),
        shellOf(connection)
      );
      const same = await review(
        argsOf('--comment', 'out.md', '--summary', 'out.md'),
        addingATable(),
        shellOf(connection)
      );

      expect(address.exitCode).toBe(2);
      expect(address.stderr).toContain(
        "--run-url must be the run's web address, such as https://github.com/owner/repo/actions/runs/1, not 'github.com/o/r/actions/runs/1'"
      );
      expect(same.exitCode).toBe(2);
      expect(same.stderr).toContain(
        '--comment and --summary name the same file: the second would replace the first'
      );
    });

    test('shows HEAD as it is when HEAD is detached', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      git(repo, 'switch', '-q', '--detach');

      const outcome = await review(
        ['--base', 'main~1', '--migrate', MIGRATE],
        repo,
        shellOf(connection)
      );

      expect(outcome.stdout).toContain(
        `  main~1 ${shortOf(repo, 'main~1')} ──▶ HEAD ${shortOf(repo, 'HEAD')}\n`
      );
    });

    test('reviews a head other than HEAD when --head names one', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      git(repo, 'switch', '-q', '-c', 'elsewhere', 'main~1');

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(JSON.parse(outcome.stdout).head).toEqual({
        ref: 'main',
        commit: commitOf(repo, 'main')
      });
      expect(JSON.parse(outcome.stdout).changes).toHaveLength(1);
    });

    test('runs from a folder inside the repository, and gives the tool the variable asked for', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      mkdirSync(join(repo, 'apps'));

      const outcome = await review(
        ['--base', 'main~1', '--head', 'main', '--migrate', `${MIGRATE} APP_DB`].concat(
          '--url-variable',
          'APP_DB',
          '--json'
        ),
        join(repo, 'apps'),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).outcome).toBe('passed');
    });

    test('says a pull request with no schema change changed none', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, { 'README.md': 'docs\n' });

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo review · passed · no changes found in what was checked',
          '',
          ...directionOf(repo),
          '',
          '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          ...FOOTER_LINES
        ),
        stderr: ''
      });
    });
  });

  describe('bfloo review, a merged migration removed or edited (as of 2026-12-23)', () => {
    // A repository whose `main~1` made users with a nick and dropped it again
    function withADrop(): string {
      const repo = newRepo();
      commitFiles(repo, {
        'migrations/001.sql': 'CREATE TABLE users (id integer PRIMARY KEY, nick text);',
        'migrations/002.sql': 'ALTER TABLE users DROP COLUMN nick;'
      });
      return repo;
    }

    test('warns of the one removed to undo it, in the text, the comment and the record, and passes', async () => {
      const { connection } = await freshDatabase();
      const repo = withADrop();
      git(repo, 'rm', '-q', 'migrations/002.sql');
      commitFiles(repo, {});
      const files = tempFolder();
      const comment = join(files, 'comment.md');
      const record = join(files, 'record.json');

      const outcome = await review(
        argsOf('--comment', comment, '--record', record, '--base-branch', 'main'),
        repo,
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toStartWith(
        linesOf(
          'bfloo review · passed · no changes found in what was checked; 1 merged migration removed',
          '',
          ...directionOf(repo),
          '',
          '  ⚠ 1 migration that main~1 has is removed here',
          '      migrations/002.sql',
          '    A database that ran it keeps what it did. To undo it, add a new migration.',
          '',
          '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
        )
      );
      expect(readFileSync(comment, 'utf8')).toContain(
        [
          '> [!WARNING]',
          '> This pull request removes a migration that `main` has: `migrations/002.sql`. A database that ran it keeps what it did. To undo it, add a new migration.'
        ].join('\n')
      );
      expect(JSON.parse(readFileSync(record, 'utf8')).run).toMatchObject({
        migration_files_changed: true,
        migrations_removed: ['migrations/002.sql'],
        migrations_edited: []
      });
    });

    test('warns of the one edited, whose new text no database that ran it will see', async () => {
      const { connection } = await freshDatabase();
      const repo = withADrop();
      commitFiles(repo, { 'migrations/002.sql': 'ALTER TABLE users ADD COLUMN age integer;' });

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));
      const record = JSON.parse(outcome.stdout);

      expect(record.changes).toEqual([]);
      expect(record.run).toMatchObject({
        migrations_removed: [],
        migrations_edited: ['migrations/002.sql']
      });
    });

    test('says nothing of a migration the pull request added itself and then edited', async () => {
      const { connection } = await freshDatabase();
      const repo = withADrop();
      git(repo, 'switch', '-q', '-c', 'topic');
      commitFiles(repo, { 'migrations/003.sql': 'ALTER TABLE users ADD COLUMN age text;' });
      commitFiles(repo, { 'migrations/003.sql': 'ALTER TABLE users ADD COLUMN age integer;' });

      const outcome = await review(
        ['--base', 'main', '--head', 'topic', '--migrate', MIGRATE],
        repo,
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain('+ age   column added (integer)');
      expect(outcome.stdout).not.toContain('merged migration');
      expect(outcome.stdout).not.toContain('edited here');
    });
  });

  describe('bfloo review, the references into a schema not compared (as of 2026-11-28)', () => {
    // The pull request's migration: a schema the config does not list, and a column of `users`
    // that refers to its table
    const MIGRATION = [
      'CREATE SCHEMA ext;',
      'CREATE TABLE ext.accounts (id integer PRIMARY KEY);',
      'ALTER TABLE users ADD COLUMN account_id integer REFERENCES ext.accounts (id);'
    ].join('\n');

    test('lists the reference the change adds in the footer, in the comment and in the record', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith({ 'migrations/001.sql': USERS }, { 'migrations/002.sql': MIGRATION });
      const folder = tempFolder();
      const comment = join(folder, 'comment.md');
      const record = join(folder, 'record.json');

      const outcome = await review(
        argsOf('--comment', comment, '--record', record),
        repo,
        shellOf(connection)
      );
      const lines = outcome.stdout.split('\n');
      const start = lines.indexOf(
        '  References not checked, as their schemas are not compared: 1 this change adds'
      );

      expect(outcome.exitCode).toBe(0);
      expect(lines).toContain('    – not compared (1)   ext');
      expect(lines.slice(start, start + 6)).toEqual([
        '  References not checked, as their schemas are not compared: 1 this change adds',
        '    ext (1)',
        '    └─ accounts',
        '       └─ id',
        '          └─ public.users.account_id   foreign key users_account_id_fkey',
        ''
      ]);
      expect(readFileSync(comment, 'utf8')).toContain(
        [
          '<summary>1 new reference into schemas not compared</summary>',
          '',
          '- **`ext.accounts.id`**',
          '  - foreign key `users_account_id_fkey` on column `public.users.account_id`',
          '',
          '</details>'
        ].join('\n')
      );
      expect(readFileSync(comment, 'utf8')).toContain(
        '#### 1 reference into schemas not compared\n\n- 1 new in this change, listed in the dropdown above\n'
      );
      expect(JSON.parse(readFileSync(record, 'utf8')).references).toEqual([
        {
          target: { schema: 'ext', name: ['accounts', 'id'] },
          from: {
            schema: 'public',
            table: 'users',
            columns: ['account_id'],
            name: 'users_account_id_fkey'
          },
          kind: 'foreign_key',
          added: true
        }
      ]);
    });
  });

  describe('bfloo review, where the head branched off', () => {
    test('judges the pull request from the merge base, not from a base that moved on', async () => {
      const { connection } = await freshDatabase();
      const repo = movedOnBase();

      const outcome = await review(
        ['--base', 'main', '--head', 'topic', '--migrate', MIGRATE],
        repo,
        shellOf(connection)
      );

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo review · passed · no dangers; 1 note to read',
          '',
          `  main ${shortOf(repo, 'main~1')} ──▶ topic ${shortOf(repo, 'topic')}`,
          '  from where topic branched off main',
          ...SCHEMAS_LINES,
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 1 note',
          '',
          '  users',
          '  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added',
          '',
          `  What each finding means: ${FINDINGS_DOCS}`,
          '',
          ...FOOTER_LINES
        ),
        stderr: ''
      });
    });

    test('records the base as typed and the merge base as its commit', async () => {
      const { connection } = await freshDatabase();
      const repo = movedOnBase();

      const outcome = await review(
        ['--base', 'main', '--head', 'topic', '--migrate', MIGRATE, '--json'],
        repo,
        shellOf(connection)
      );

      expect(JSON.parse(outcome.stdout)).toMatchObject({
        base: { ref: 'main', commit: commitOf(repo, 'main~1') },
        head: { ref: 'topic', commit: commitOf(repo, 'topic') }
      });
    });

    test('reviews the same as a base named by the merge base itself', async () => {
      const { connection } = await freshDatabase();
      const repo = movedOnBase();
      const first = commitOf(repo, 'main~1');

      const outcome = await review(
        ['--base', first, '--head', 'topic', '--migrate', MIGRATE, '--json'],
        repo,
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).base.commit).toBe(first);
    });

    test('says two refs with no commit in common, with the hint to fetch the history', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      git(repo, 'switch', '-q', '--orphan', 'unrelated');
      git(repo, 'commit', '-q', '--allow-empty', '-m', 'unrelated');
      // The orphan branch's working folder is empty, so the project's config is written again
      writeFiles(repo, { 'bfloo/config.yaml': SOUND });

      const outcome = await review(
        ['--base', 'main', '--head', 'unrelated', '--migrate', MIGRATE],
        repo,
        shellOf(connection)
      );

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo review could not be made: main and unrelated share no commit here',
          '',
          '  base   main',
          '  head   unrelated',
          '',
          '  Next: check that unrelated was made from main.'
        )
      });
    });
  });
});

// The tests that read the catalog through the CLI, which accepts PostgreSQL 15 to 18, on every
// major: `review` replays on the major of the database it is given (as of 2026-11-25), or the one
// `--engine-version` or the config's `version` names
describePostgres(
  "the run's server, the catalog read through the CLI",
  () => {
    describe('bfloo review, a rename told from a drop', () => {
      test('passes a pull request that only renames a column, with a warning', async () => {
        const { connection } = await freshDatabase();
        const repo = changingWith('ALTER TABLE users RENAME COLUMN email TO mail;');

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));
        const printed = recordIn(outcome.stdout);

        expect(outcome.exitCode).toBe(0);
        expect(printed.outcome).toBe('passed');
        expect(printed.changes).toMatchObject([{ type: 'column-renamed' }]);
        expect(printed.findings).toMatchObject([{ code: 'column-renamed', severity: 'warning' }]);
      });

      test('changes no constraint and no index when a column they use is renamed, and names the column as it is now', async () => {
        const { connection } = await freshDatabase();
        // A unique constraint, a check and an index over `email`, kept by the rename; the pull
        // request also adds an index over the new name, with an INCLUDE column
        const repo = repoWith(
          {
            'migrations/001.sql': `${USERS}
              ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email);
              ALTER TABLE users ADD CONSTRAINT users_email_ck CHECK (email <> '');
              CREATE INDEX users_email_idx ON users (email);`
          },
          {
            'migrations/002.sql': `ALTER TABLE users RENAME COLUMN email TO mail;
              CREATE INDEX users_mail_idx ON users (mail) INCLUDE (id);`
          }
        );

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));
        const printed = JSON.parse(outcome.stdout);

        expect(outcome.exitCode).toBe(0);
        expect(printed.changes).toMatchObject([
          { type: 'column-renamed', before: 'email', after: 'mail' },
          {
            type: 'index-added',
            index: { name: 'users_mail_idx', columns: ['mail'], includes: ['id'] }
          }
        ]);
        expect(printed.changes).toHaveLength(2);
        expect(outcome.stdout).not.toMatch(/"(oid|expressions_stored|key_names|include_names)"/);
      });

      test('passes a pull request that only renames a table, with a warning', async () => {
        const { connection } = await freshDatabase();
        const repo = changingWith('ALTER TABLE users RENAME TO members;');

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));
        const printed = recordIn(outcome.stdout);

        expect(outcome.exitCode).toBe(0);
        expect(printed.outcome).toBe('passed');
        expect(printed.changes).toMatchObject([{ type: 'table-renamed' }]);
        expect(printed.findings).toMatchObject([{ code: 'table-renamed', severity: 'warning' }]);
      });

      test('fails a pull request that drops a column and adds another by its name', async () => {
        const { connection } = await freshDatabase();
        const repo = changingWith(
          "ALTER TABLE users DROP COLUMN email; ALTER TABLE users ADD COLUMN email text NOT NULL DEFAULT '';"
        );

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));
        const printed = recordIn(outcome.stdout);

        expect(outcome.exitCode).toBe(1);
        expect(printed.outcome).toBe('failed');
        expect(printed.findings).toMatchObject([{ code: 'column-replaced', severity: 'danger' }]);
      });
    });

    describe('bfloo review, a new column added NOT NULL', () => {
      // The migrations that give the same diff: the column with no default, and the column with a
      // default that is dropped again, as Django writes it. The Bfloo CLI compares the database
      // before and after, so both are told the same (only the first fails on a table with rows)
      const NO_DEFAULT = 'ALTER TABLE users ADD COLUMN channel text NOT NULL;';
      const DROPPED_DEFAULT = [
        "ALTER TABLE users ADD COLUMN channel text DEFAULT 'web' NOT NULL;",
        'ALTER TABLE users ALTER COLUMN channel DROP DEFAULT;'
      ].join('\n');

      test.each([
        ['with no default', NO_DEFAULT],
        ['with a default dropped again', DROPPED_DEFAULT]
      ])(
        'tells a column added %s as a new column, in the record and the comment',
        async (_, sql) => {
          const { connection } = await freshDatabase();
          const repo = changingWith(sql);
          const comment = join(tempFolder(), 'comment.md');

          const outcome = await review(
            argsOf('--json', '--comment', comment),
            repo,
            shellOf(connection)
          );
          const printed = recordIn(outcome.stdout);

          expect(outcome.exitCode).toBe(1);
          expect(printed.findings).toMatchObject([
            {
              code: 'not-null-added',
              sentence:
                '`users.channel` is added as NOT NULL without a default: the migration fails if `users` has any row, unless it fills the column itself.'
            }
          ]);
          expect(readFileSync(comment, 'utf8')).toContain(
            `1. Column **\`users.channel\`** added as NOT NULL without a default: the migration fails if \`users\` has any row, unless it fills the column itself. ${codeLink('not-null-added')}\n`
          );
        }
      );
    });

    // A column that names no collation of its own follows its type's, so a column retyped has the
    // type's change alone, and a collation is a change only where one is written
    describe('bfloo review, the collation of a retyped column', () => {
      // The review of a migration over a base that makes `paths (path ltree, name text COLLATE
      // "C")`, with the arguments given
      async function reviewing(sql: string, ...more: string[]) {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          {
            'migrations/001.sql':
              'CREATE EXTENSION ltree; CREATE TABLE paths (path ltree, name text COLLATE "C");'
          },
          { 'migrations/002.sql': sql }
        );
        return review(argsOf(...more), repo, shellOf(connection));
      }

      // The names of the fields each change of a record lists
      function fieldNames(stdout: string): string[][] {
        const record: { changes: { fields: Record<string, unknown> }[] } = JSON.parse(stdout);
        return record.changes.map(({ fields }) => Object.keys(fields));
      }

      test('lists a column moved from ltree to text as a type change alone', async () => {
        const outcome = await reviewing(
          'ALTER TABLE paths ALTER path TYPE text USING path::text;',
          '--json'
        );

        expect(fieldNames(outcome.stdout)).toEqual([['type']]);
      });

      test('says a collation the column names, dropped', async () => {
        const dropping = 'ALTER TABLE paths ALTER name TYPE text COLLATE "default";';

        const json = await reviewing(dropping, '--json');
        const text = await reviewing(dropping);

        expect(fieldNames(json.stdout)).toEqual([['collation']]);
        expect(text.stdout).toContain('collation dropped: "C"');
      });
    });

    describe('bfloo review, indexes, constraints and enum types', () => {
      // The base: two enum types, a unique constraint to drop, a column over one of the types
      const BASE = [
        "CREATE TYPE appointment_status AS ENUM ('BOOKED', 'DONE');",
        "CREATE TYPE staff_role AS ENUM ('VET', 'NURSE', 'INTERN');",
        'CREATE TABLE clinic (id integer PRIMARY KEY, name text NOT NULL, CONSTRAINT clinic_name_key UNIQUE (name));',
        'CREATE TABLE pet (id integer PRIMARY KEY, clinic_id integer NOT NULL, species text);',
        "CREATE TABLE staff (id integer PRIMARY KEY, role staff_role NOT NULL DEFAULT 'VET');"
      ].join('\n');

      // The pull request's migration: an index and a foreign key added, a unique constraint dropped,
      // a label added, and a label removed the way Prisma does it (a new type takes the column and
      // the old name; the migrator already wraps the file in a transaction)
      const MIGRATION = [
        'CREATE INDEX pet_species_idx ON pet (species);',
        'ALTER TABLE pet ADD CONSTRAINT pet_clinic_id_fkey FOREIGN KEY (clinic_id) REFERENCES clinic (id) ON DELETE CASCADE;',
        'ALTER TABLE clinic DROP CONSTRAINT clinic_name_key;',
        "ALTER TYPE appointment_status ADD VALUE 'NO_SHOW';",
        "CREATE TYPE staff_role_new AS ENUM ('VET', 'NURSE');",
        'ALTER TABLE staff ALTER COLUMN role DROP DEFAULT;',
        'ALTER TABLE staff ALTER COLUMN role TYPE staff_role_new USING (role::text::staff_role_new);',
        'ALTER TYPE staff_role RENAME TO staff_role_old;',
        'ALTER TYPE staff_role_new RENAME TO staff_role;',
        'DROP TYPE staff_role_old;',
        "ALTER TABLE staff ALTER COLUMN role SET DEFAULT 'VET';"
      ].join('\n');

      test('lists each change in the diff order, shows the removed label as a danger, and fails', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith({ 'migrations/001.sql': BASE }, { 'migrations/002.sql': MIGRATION });
        const comment = join(tempFolder(), 'comment.md');

        const outcome = await review(argsOf('--comment', comment), repo, shellOf(connection));

        expect(outcome.exitCode).toBe(1);
        expect(maskedVersion(readFileSync(comment, 'utf8'))).toBe(
          linesOf(
            '<!-- bfloo:review -->',
            bannerOf('failed', 'bfloo review failed'),
            '',
            '**Failed:** 1 danger blocks this pull request.',
            '',
            comparedOf(`\`${shortOf(repo, 'main')}\``, `\`${shortOf(repo, 'main~1')}\``),
            '',
            titleOf('danger', '1 Danger'),
            '',
            '#### Changes to `public` schema',
            '',
            `1. Enum type **\`staff_role\`** label \`INTERN\` removed: the migration fails if any row still holds it. ${codeLink('enum-label-removed')}`,
            '',
            `**Next:** fix the danger, or accept it by creating \`bfloo/accepted-dangers.yaml\` with this entry ([how to accept a danger](${ACCEPTED_DANGERS_DOCS})).`,
            '',
            '<details>',
            '<summary>Entries to copy into <code>bfloo/accepted-dangers.yaml</code></summary>',
            '',
            '```yaml',
            'dangers:',
            '  # Danger 1',
            '  - code: enum-label-removed',
            '    schema: public',
            '    enum: staff_role',
            '    label: INTERN',
            '    reason: <why it is safe>',
            '```',
            '',
            '</details>',
            '',
            titleOf('warning', '2 Warnings'),
            '',
            '#### Changes to `public` schema',
            '',
            `1. Unique constraint **\`clinic_name_key\`** on \`clinic\` removed: the database no longer enforces it. ${codeLink('constraint-removed')}`,
            '',
            `2. Foreign key **\`pet_clinic_id_fkey\`** on \`pet\` added: the migration fails if a row points at no row of \`clinic\`. Unless it was added NOT VALID and validated after, writes to both tables wait while the rows are checked. ${codeLink('constraint-added')}`,
            '',
            titleOf('note', '1 Note'),
            '',
            '#### Changes to `public` schema',
            '',
            `1. Index **\`pet_species_idx\`** on \`pet\` added: if it is not built CONCURRENTLY, writes to \`pet\` wait until it is done. ${codeLink('index-added')}`,
            '',
            '---',
            '',
            titleOf('added', '1 Added'),
            '',
            '#### Changes to `public` schema',
            '',
            '1. Enum type **`appointment_status`** label `NO_SHOW` added after `DONE`.',
            '',
            '---',
            '',
            '<details>',
            '<summary>Equivalent SQL</summary>',
            '',
            '```sql',
            '-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.',
            '-- These are not the statements the migrations ran.',
            '',
            '-- Warning 1',
            'ALTER TABLE public.clinic DROP CONSTRAINT clinic_name_key;',
            '',
            '-- Added 1',
            "ALTER TYPE public.appointment_status ADD VALUE 'NO_SHOW' AFTER 'DONE';",
            '',
            '-- Danger 1',
            'ALTER TYPE public.staff_role RENAME TO staff_role_old;',
            "CREATE TYPE public.staff_role AS ENUM ('VET', 'NURSE');",
            "ALTER TABLE public.staff ALTER COLUMN role DROP DEFAULT, ALTER COLUMN role TYPE public.staff_role USING role::text::public.staff_role, ALTER COLUMN role SET DEFAULT 'VET'::public.staff_role;",
            '',
            '-- Note 1',
            'CREATE INDEX pet_species_idx ON public.pet USING btree (species);',
            '',
            '-- Warning 2',
            'ALTER TABLE public.pet ADD CONSTRAINT pet_clinic_id_fkey FOREIGN KEY (clinic_id) REFERENCES public.clinic(id) ON DELETE CASCADE;',
            '',
            '-- Danger 1',
            'DROP TYPE public.staff_role_old;',
            '```',
            '',
            '</details>',
            '',
            '<details>',
            `<summary>What was checked: 1 of 1 schema, on PostgreSQL ${MASKED_VERSION}</summary>`,
            '',
            '#### 1 schema compared',
            '',
            '- `public`',
            '',
            '#### 1 table not compared',
            '',
            "- `schema_migrations`, a migration tool's own table",
            '',
            '#### Checked',
            '',
            '- tables: plain and partitioned tables, and their partitions',
            '- columns: the type, default, NOT NULL, identity, generation and collation of each',
            '- constraints: primary key, unique, foreign key, check and exclusion constraints',
            '- indexes: the indexes of tables, not those of materialized views',
            '- enum types: the labels and their order',
            '',
            '<a name="bfloo-not-checked"></a>',
            '',
            '#### Not checked',
            '',
            '- views: views and materialized views, and the indexes of a materialized view',
            '- functions: functions, procedures and aggregates',
            '- triggers: triggers and event triggers',
            '- rules: rewrite rules (CREATE RULE)',
            "- sequences: a sequence's definition, also of the one behind an identity column, and its current value",
            "- domains: a domain's base type, default, NOT NULL and checks",
            '- composite types: the attributes of a composite type',
            '- range types: range types and multirange types',
            '- base types: types made in C with CREATE TYPE, and shell types',
            '- casts and operators: casts, operators, operator classes and operator families',
            '- collations and conversions: collations themselves, and encoding conversions',
            '- text search: configurations, dictionaries, parsers and templates',
            '- languages and access methods: procedural languages, transforms, and access methods themselves',
            '- statistics objects: extended statistics (CREATE STATISTICS)',
            '- foreign data: foreign-data wrappers, foreign servers, user mappings and foreign tables',
            '- publications and subscriptions: what logical replication publishes and subscribes to',
            '- extensions: the extension itself, its version and its schema',
            '- schemas: a schema itself: that it is made, renamed or dropped, its owner and its privileges',
            "- table options: a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index",
            "- column options: storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint",
            '- inheritance: INHERITS parents and typed tables',
            '- comments and security labels: COMMENT ON and SECURITY LABEL',
            "- row security: a table's two row-level security flags (enabled and forced) and its policies",
            '- owners: who owns a table, a type or another object',
            '- grants: privileges given by GRANT and taken by REVOKE',
            '- default privileges: ALTER DEFAULT PRIVILEGES',
            '- roles: roles and their memberships',
            '- cluster objects: tablespaces, databases, the settings of the server, a role or a database, replication origins',
            '- rows: the data in tables, large objects and planner statistics',
            '',
            '#### How it was run',
            '',
            `- PostgreSQL ${MASKED_VERSION}, the version of the database given in \`BFLOO_REPLAY_DATABASE_URL\``,
            '- On the database given in `BFLOO_REPLAY_DATABASE_URL`',
            '- Schemas compared, from `schemas` in `bfloo/config.yaml`',
            `- Commits \`${shortOf(repo, 'main')}\` and \`${shortOf(repo, 'main~1')}\``,
            '- Bfloo CLI 0.0.0-dev',
            '',
            '</details>'
          )
        );
      });

      test('tells a label removed under a domain as that label alone, the domain made again no type change', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          {
            'migrations/001.sql': `CREATE TYPE status AS ENUM ('open', 'done', 'void');
            CREATE DOMAIN status_d AS status;
            CREATE TABLE tasks (id integer PRIMARY KEY, state status_d, states status_d[]);`
          },
          {
            // As a migration must when a domain is over the type, which DROP TYPE refuses while the
            // domain uses it: the columns to text, both dropped, both made again, the columns back
            'migrations/002.sql': `ALTER TABLE tasks ALTER state TYPE text, ALTER states TYPE text[];
            DROP DOMAIN status_d; DROP TYPE status;
            CREATE TYPE status AS ENUM ('open', 'done'); CREATE DOMAIN status_d AS status;
            ALTER TABLE tasks ALTER state TYPE status_d USING state::status_d,
              ALTER states TYPE status_d[] USING states::status_d[];`
          }
        );

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));
        const record: { findings: { code: string }[] } = JSON.parse(outcome.stdout);

        expect(outcome.exitCode).toBe(1);
        expect(record.findings.map(({ code }) => code)).toEqual(['enum-label-removed']);
      });

      test('names the type each side of a domain made again over another type is over', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          {
            'migrations/001.sql':
              'CREATE DOMAIN d AS integer; CREATE TABLE t (id int PRIMARY KEY, c d);'
          },
          {
            'migrations/002.sql': `ALTER TABLE t ALTER c TYPE integer;
            DROP DOMAIN d; CREATE DOMAIN d AS bigint;
            ALTER TABLE t ALTER c TYPE d USING c::bigint;`
          }
        );

        const outcome = await review(argsOf(), repo, shellOf(connection));

        expect(outcome.exitCode).toBe(1);
        expect(outcome.stdout).toContain('public.d (over integer) to public.d (over bigint)');
      });
    });

    describe('bfloo review, a unique key and a foreign key', () => {
      // The pull request's migration: a unique constraint over an existing column, and a foreign key
      // over a column the same migration adds (every row holds NULL there, which the key passes,
      // but PostgreSQL still scans the table)
      const MIGRATION = [
        'ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email);',
        'CREATE TABLE teams (id integer PRIMARY KEY);',
        'ALTER TABLE users ADD COLUMN team_id integer REFERENCES teams (id);'
      ].join('\n');

      test('warns of the unique constraint, notes the foreign key over a new column, and passes', async () => {
        const { connection } = await freshDatabase();
        const repo = changingWith(MIGRATION);
        const comment = join(tempFolder(), 'comment.md');

        const outcome = await review(argsOf('--comment', comment), repo, shellOf(connection));
        const written = readFileSync(comment, 'utf8');

        expect(outcome.exitCode).toBe(0);
        expect(written).toContain(
          '\n**Passed:** no dangers in tables, columns, constraints, indexes and enum types; 1 warning and 1 note to read.\n'
        );
        expect(written).toContain(
          `1. Unique constraint **\`users_email_key\`** on \`users\` added: the migration fails if two rows share a value. If it was not added from an index built CONCURRENTLY, reads and writes of \`users\` wait until its index is built. ${codeLink('constraint-added')}\n`
        );
        expect(written).toContain(
          `1. Foreign key **\`users_team_id_fkey\`** on \`users\` added over only new columns: a row can break it only if the migration fills them first. Unless it was added NOT VALID and validated after, writes to both tables wait while \`users\` is scanned. ${codeLink('constraint-added-on-new-columns')}\n`
        );
      });

      test('tells a unique index as a unique index, and a plain one as a note', async () => {
        const { connection } = await freshDatabase();
        const repo = changingWith(
          [
            'CREATE UNIQUE INDEX users_email_idx ON users (email);',
            'CREATE INDEX users_id_idx ON users (id);'
          ].join('\n')
        );

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));
        const printed = recordIn(outcome.stdout);

        expect(printed.findings).toMatchObject([
          { code: 'unique-index-added', severity: 'warning', index: 'users_email_idx' },
          { code: 'index-added', severity: 'note', index: 'users_id_idx' }
        ]);
      });

      test('warns of a NULLS NOT DISTINCT key over only new columns, which fails on the rows, and notes one that counts NULLs apart', async () => {
        const { connection } = await freshDatabase();
        const repo = changingWith(
          [
            'ALTER TABLE users ADD COLUMN code integer, ADD CONSTRAINT users_code_key UNIQUE NULLS NOT DISTINCT (code);',
            'ALTER TABLE users ADD COLUMN slug integer, ADD CONSTRAINT users_slug_key UNIQUE (slug);'
          ].join('\n')
        );

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));
        const printed = recordIn(outcome.stdout);

        // The index behind the first key says NULLS NOT DISTINCT, read from the head's snapshot
        // (`judge`), never from the printed definition (as of 2026-12-11): every row is NULL in
        // the column, and two of them break the key
        expect(printed.findings).toMatchObject([
          { code: 'constraint-added', severity: 'warning', constraint: 'users_code_key' },
          {
            code: 'constraint-added-on-new-columns',
            severity: 'note',
            constraint: 'users_slug_key'
          }
        ]);
      });

      test('carries the constraint and the facts in the record with --json', async () => {
        const { connection } = await freshDatabase();
        const repo = changingWith(MIGRATION);

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));
        const printed = recordIn(outcome.stdout);

        expect(printed.findings).toMatchObject([
          {
            code: 'constraint-added',
            severity: 'warning',
            constraint: 'users_email_key',
            facts: { kind: 'unique', definition: 'UNIQUE (email)' }
          },
          {
            code: 'constraint-added-on-new-columns',
            severity: 'note',
            constraint: 'users_team_id_fkey',
            facts: {
              kind: 'foreign-key',
              references_namespace: 'public',
              references_name: 'teams'
            }
          }
        ]);
      });
    });

    describe('bfloo review, the major it replays on', () => {
      // The major after this one, wrapping at 18: one the run's server is not
      const otherThan = (major: number) => (major === 18 ? 15 : major + 1);

      test('replays on the database given with no major named, and says the variable as the source', async () => {
        const { connection } = await freshDatabase();

        const outcome = await review(argsOf(), addingATable(), shellOf(connection));

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain(
          `\n  Replayed on PostgreSQL ${MASKED_VERSION} (BFLOO_REPLAY_DATABASE_URL).\n`
        );
        expect(outcome.stdout).not.toContain('(--engine-version)');
        expect(outcome.stdout).not.toContain(`${MASKED_VERSION} (bfloo/config.yaml)`);
      });

      test('replays on the major --engine-version names when the server runs it, and says so', async () => {
        const { connection } = await freshDatabase();

        const outcome = await review(
          argsOf('--engine-version', String(connection.major)),
          addingATable(),
          shellOf(connection)
        );

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain(
          `\n  Replayed on PostgreSQL ${MASKED_VERSION} (--engine-version).\n`
        );
      });

      test('says the option in the comment too, and leaves the record as it is', async () => {
        const { connection } = await freshDatabase();
        const out = tempFolder();
        const comment = join(out, 'comment.md');
        const record = join(out, 'record.json');

        await review(
          argsOf(
            '--engine-version',
            String(connection.major),
            '--comment',
            comment,
            '--record',
            record
          ),
          addingATable(),
          shellOf(connection)
        );

        expect(maskedVersion(readFileSync(comment, 'utf8'))).toContain(
          `\n- PostgreSQL ${MASKED_VERSION}, from \`--engine-version\`\n`
        );
        expect(Object.keys(JSON.parse(readFileSync(record, 'utf8'))).sort()).toEqual([
          'base',
          'bfloo_version',
          'changes',
          'checked',
          'counts',
          'database',
          'engine_version',
          'findings',
          'format_version',
          'head',
          'left_out',
          'not_checked',
          'outcome',
          'references',
          'run',
          'schemas',
          'submodules'
        ]);
        expect(JSON.parse(readFileSync(record, 'utf8')).engine_version).toBe(
          await versionOf(connection)
        );
        expect(JSON.parse(readFileSync(record, 'utf8')).run).toEqual({
          major_from: 'option',
          image: null,
          database: 'given',
          submodules_moved: [],
          migration_files_changed: true,
          migrations_removed: [],
          migrations_edited: [],
          base_taken_as_empty: false
        });
      });

      test('refuses a server of another major than --engine-version names, before any command runs', async () => {
        const { connection } = await freshDatabase();
        const asked = otherThan(connection.major);

        const outcome = await review(
          argsOf('--engine-version', String(asked)),
          addingATable(),
          shellOf(connection)
        );

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stderr).toStartWith(
          `✗ bfloo review could not be made: the throwaway database is PostgreSQL ${connection.major}, and you asked for PostgreSQL ${asked}\n`
        );
        expect(outcome.stdout).toBe('');
      });

      test('replays on the major the config says when the server runs it, and says so', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'migrations/001.sql': USERS, 'bfloo/config.yaml': configOf(connection.major) },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await review(argsOf(), repo, shellOf(connection));

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain(
          `\n  Replayed on PostgreSQL ${MASKED_VERSION} (bfloo/config.yaml).\n`
        );
      });

      test('writes the config as where the major came from in the record’s run (as of 2026-11-30)', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'migrations/001.sql': USERS, 'bfloo/config.yaml': configOf(connection.major) },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));

        expect(JSON.parse(outcome.stdout).run).toEqual({
          major_from: 'config',
          image: null,
          database: 'given',
          submodules_moved: [],
          migration_files_changed: true,
          migrations_removed: [],
          migrations_edited: [],
          base_taken_as_empty: false
        });
      });

      test('lists in the record’s run the git submodules whose commit moved between the base and the head', async () => {
        const { connection } = await freshDatabase();
        const repo = addingATable();
        git(repo, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},vendor/lib`);
        git(repo, 'commit', '-q', '-m', 'adds a submodule');

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));

        expect(JSON.parse(outcome.stdout).run.submodules_moved).toEqual(['vendor/lib']);
      });

      test('records in the run that no migration file changed for a pull request that changes only a README (as of 2026-12-04)', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'migrations/001.sql': USERS, 'README.md': 'one' },
          { 'README.md': 'two' }
        );

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));

        expect(JSON.parse(outcome.stdout).run.migration_files_changed).toBe(false);
      });

      test('records in the run that a migration file changed for a pull request that adds only a view', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          { 'migrations/001.sql': USERS },
          { 'migrations/002.sql': 'CREATE VIEW everyone AS SELECT id FROM users;' }
        );

        const outcome = await review(argsOf('--json'), repo, shellOf(connection));

        const record = JSON.parse(outcome.stdout);

        expect(record.run.migration_files_changed).toBe(true);
        expect(record.changes).toEqual([]);
      });

      test('refuses a server of another major than the config says, naming the config and its page', async () => {
        const { connection } = await freshDatabase();
        const asked = otherThan(connection.major);
        const repo = repoWith(
          { 'migrations/001.sql': USERS, 'bfloo/config.yaml': configOf(asked) },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await review(argsOf(), repo, shellOf(connection));

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stderr).toStartWith(
          `✗ bfloo review could not be made: the throwaway database is PostgreSQL ${connection.major}, and bfloo/config.yaml says PostgreSQL ${asked} for main\n`
        );
        expect(outcome.stderr).toContain(`See every config option: ${MANUAL_FOLDER}config.md`);
      });

      test('takes the option before a config that says another major', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          {
            'migrations/001.sql': USERS,
            'bfloo/config.yaml': configOf(otherThan(connection.major))
          },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await review(
          argsOf('--engine-version', String(connection.major)),
          repo,
          shellOf(connection)
        );

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain(` (--engine-version).\n`);
      });

      test('reads only the database --db names, so the key of another has no say', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          {
            'migrations/001.sql': USERS,
            'bfloo/config.yaml': configOf(connection.major, otherThan(connection.major))
          },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await review(argsOf('--db', 'main'), repo, shellOf(connection));

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain(` (bfloo/config.yaml).\n`);
      });

      test('ends a config with problems with exit code 4, even for a database given, and runs nothing', async () => {
        const { connection } = await freshDatabase();
        const repo = repoWith(
          {
            'migrations/001.sql': USERS,
            'bfloo/config.yaml': configOf(connection.major).replace(
              `version: ${connection.major}`,
              'version: 19'
            )
          },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await review(argsOf(), repo, shellOf(connection));

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toStartWith('✗ bfloo/config.yaml has 1 problem\n');
        expect(outcome.stderr).not.toContain('Replayed on');
      });

      test('ends a config that can’t be read with exit code 4 too, naming the file', async () => {
        const { connection } = await freshDatabase();
        const repo = addingATable();
        // A file the system won't read: it holds a key, and no permission to read it
        mkdirSync(join(repo, 'bfloo'), { recursive: true });
        rmSync(join(repo, 'bfloo/config.yaml'), { force: true });
        writeFileSync(join(repo, 'bfloo/config.yaml'), configOf(connection.major), { mode: 0o000 });

        const outcome = await review(argsOf(), repo, shellOf(connection));

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toStartWith("✗ bfloo/config.yaml can't be read: ");
      });

      test('says, last in the footer, that the config’s image was not used when a database is given', async () => {
        const { connection } = await freshDatabase();
        const repo = addingATableWith(imagesConfigOf('supabase/postgres:17.12.0.002'));

        const outcome = await review(argsOf(), repo, shellOf(connection));

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain(
          `\n  Replayed on PostgreSQL ${MASKED_VERSION} (BFLOO_REPLAY_DATABASE_URL).\n`
        );
        expect(outcome.stdout).not.toContain('on the image');
        expect(outcome.stdout.trimEnd().split('\n').at(-1)).toBe(
          `  • bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used. ${MANUAL_FOLDER}config.md`
        );
      });

      test('says the note in the comment too, after the line of what was checked, with the link', async () => {
        const { connection } = await freshDatabase();
        const repo = addingATableWith(imagesConfigOf('supabase/postgres:17.12.0.002'));
        const comment = join(tempFolder(), 'comment.md');

        await review(argsOf('--comment', comment), repo, shellOf(connection));

        expect(readFileSync(comment, 'utf8')).toContain(
          '- On the database given in `BFLOO_REPLAY_DATABASE_URL`\n- Image `supabase/postgres:17.12.0.002` not used: `image` in `bfloo/config.yaml` names it for `main`, but a database was given\n'
        );
      });

      test('says no note in the comment with --engine-image, or when the config names no image', async () => {
        const first = await freshDatabase();
        const second = await freshDatabase();
        const asked = join(tempFolder(), 'asked.md');
        const unnamed = join(tempFolder(), 'unnamed.md');

        await review(
          argsOf('--engine-image', 'postgres:17-alpine', '--comment', asked),
          addingATableWith(imagesConfigOf('supabase/postgres:17.12.0.002')),
          shellOf(first.connection)
        );
        await review(
          argsOf('--comment', unnamed),
          addingATableWith(imagesConfigOf()),
          shellOf(second.connection)
        );

        expect(readFileSync(asked, 'utf8')).not.toContain(' not used: ');
        expect(readFileSync(unnamed, 'utf8')).not.toContain(' not used: ');
      });

      test('names every database that names the image in that note', async () => {
        const { connection } = await freshDatabase();
        const config = imagesConfigOf('postgres:17-alpine', 'postgres:17-alpine');

        const outcome = await review(argsOf(), addingATableWith(config), shellOf(connection));

        expect(outcome.stdout).toContain(
          'names the image postgres:17-alpine for main and analytics; the run used'
        );
      });

      test('says no such note when --engine-image was given, or the config names no image', async () => {
        const first = await freshDatabase();
        const second = await freshDatabase();

        const asked = await review(
          argsOf('--engine-image', 'postgres:17-alpine'),
          addingATableWith(imagesConfigOf('supabase/postgres:17.12.0.002')),
          shellOf(first.connection)
        );
        const unnamed = await review(
          argsOf(),
          addingATableWith(imagesConfigOf()),
          shellOf(second.connection)
        );

        expect(asked.stdout).not.toContain('the image was not used');
        expect(unnamed.stdout).not.toContain('the image was not used');
      });

      test('says the variable in the footer when the database given chose the major, and the option when it did', async () => {
        // A database each: a replay leaves its tables in the one it was given
        const first = await freshDatabase();
        const second = await freshDatabase();

        const given = await review(argsOf(), addingATable(), shellOf(first.connection));
        const asked = await review(
          argsOf('--engine-version', String(second.connection.major)),
          addingATable(),
          shellOf(second.connection)
        );

        expect(given.stdout).toContain(
          `\n  Replayed on PostgreSQL ${MASKED_VERSION} (BFLOO_REPLAY_DATABASE_URL).\n`
        );
        expect(asked.stdout).toContain(
          `\n  Replayed on PostgreSQL ${MASKED_VERSION} (--engine-version).\n`
        );
      });
    });

    describe('bfloo review, the PostgreSQL it replayed on', () => {
      test('says the server’s own version in full in the footer, the comment and the record', async () => {
        const { connection } = await freshDatabase();
        const out = tempFolder();
        const comment = join(out, 'comment.md');
        const record = join(out, 'record.json');

        const outcome = await run(
          ['review', ...argsOf('--comment', comment, '--record', record)],
          COMMANDS,
          { cwd: addingATable(), shell: shellOf(connection) }
        );
        const version = await versionOf(connection);

        expect(version).toMatch(new RegExp(`^${connection.major}\\.\\d+$`));
        expect(render(outcome.stdout, 0)).toContain(
          `\n  Replayed on PostgreSQL ${version} (BFLOO_REPLAY_DATABASE_URL).\n\n`
        );
        expect(readFileSync(comment, 'utf8')).toContain(
          `<summary>What was checked: 1 of 1 schema, on PostgreSQL ${version}</summary>`
        );
        expect(readFileSync(comment, 'utf8')).toContain(
          `- PostgreSQL ${version}, the version of the database given in \`BFLOO_REPLAY_DATABASE_URL\`\n`
        );
        expect(JSON.parse(readFileSync(record, 'utf8')).engine_version).toBe(version);
      });
    });
  },
  { versions: 'every' }
);

// The rest of the command's tests, which depend on no version: once, on the primary major
describePostgres("the run's server", () => {
  describe('bfloo review, the files it writes', () => {
    test('writes a relative path in the folder it ran in, and says it as typed', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      mkdirSync(join(repo, 'apps'));

      const outcome = await review(
        argsOf('--comment', 'out.md', '--record', 'out.json'),
        join(repo, 'apps'),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toEndWith(
        linesOf(
          ...FOOTER_LINES,
          '',
          '  Wrote the comment to out.md.',
          '  Wrote the record to out.json.'
        )
      );
      expect(existsSync(join(repo, 'apps', 'out.md'))).toBe(true);
      expect(existsSync(join(repo, 'apps', 'out.json'))).toBe(true);
      expect(existsSync(join(repo, 'out.md'))).toBe(false);
      expect(existsSync(join(repo, 'out.json'))).toBe(false);
    });

    test('says only the comment when only the comment was asked for', async () => {
      const { connection } = await freshDatabase();
      const comment = join(tempFolder(), 'comment.md');

      const outcome = await review(
        argsOf('--comment', comment),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.stdout).toEndWith(
        linesOf(...FOOTER_LINES, '', `  Wrote the comment to ${comment}.`)
      );
      expect(outcome.stdout).not.toContain('Wrote the record');
    });

    test('replaces a file that is already there', async () => {
      const { connection } = await freshDatabase();
      const comment = join(tempFolder(), 'comment.md');
      writeFileSync(comment, 'old');

      await review(argsOf('--comment', comment), addingATable(), shellOf(connection));

      expect(readFileSync(comment, 'utf8')).toStartWith('<!-- bfloo:review -->\n');
    });

    test('writes both files with --json and prints only the record', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const comment = join(out, 'comment.md');
      const record = join(out, 'record.json');

      const outcome = await review(
        argsOf('--json', '--comment', comment, '--record', record),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).not.toContain('Wrote');
      expect(outcome.stdout.trimEnd()).toBe(JSON.stringify(JSON.parse(outcome.stdout)));
      expect(JSON.parse(outcome.stdout)).toEqual(
        JSON.parse(maskedVersion(readFileSync(record, 'utf8')))
      );
      expect(existsSync(comment)).toBe(true);
    });

    test('says the file it cannot write, naming its path, after the review itself', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const good = join(out, 'good.md');
      const missing = join(out, 'no-such-folder', 'record.json');

      const outcome = await review(
        argsOf('--comment', good, '--record', missing),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toContain('bfloo review · passed');
      expect(outcome.stdout).toEndWith(
        linesOf(...FOOTER_LINES, '', `  Wrote the comment to ${good}.`)
      );
      expect(outcome.stderr).toBe(couldNotWrite(missing));
      expect(existsSync(good)).toBe(true);
    });

    test('says the comment it cannot write while the record is written', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const missing = join(out, 'no-such-folder', 'comment.md');
      const record = join(out, 'record.json');

      const outcome = await review(
        argsOf('--comment', missing, '--record', record),
        droppingAColumn(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toContain('✗ email');
      expect(outcome.stdout).toEndWith(
        linesOf(...FOOTER_LINES, '', `  Wrote the record to ${record}.`)
      );
      expect(outcome.stderr).toBe(couldNotWrite(missing));
      expect(existsSync(record)).toBe(true);
    });

    test('refuses one file for both the comment and the record, writing none', async () => {
      const { connection } = await freshDatabase();
      const same = join(tempFolder(), 'out');

      const outcome = await review(
        argsOf('--comment', same, '--record', same),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: linesOf(
          '✗ --comment and --record name the same file: the second would replace the first',
          '',
          '  Next: bfloo review --help lists every option.'
        )
      });
      expect(existsSync(same)).toBe(false);
    });
  });

  describe('bfloo review, the install command', () => {
    test('runs it first in each checkout, before the migrate command', async () => {
      const { connection } = await freshDatabase();
      const where = join(tempFolder(), 'where');

      const outcome = await review(
        argsWith(
          `test -f installed && ${MIGRATE}`,
          '--json',
          '--install',
          'pwd -P >> "$WHERE"; touch installed'
        ),
        addingATable(),
        shellOf(connection, { WHERE: where })
      );
      const visited = readFileSync(where, 'utf8').trim().split('\n');

      expect(outcome.exitCode).toBe(0);
      expect(visited).toHaveLength(4);
      expect(visited[0]).toBe(visited[1] ?? '');
      expect(visited[2]).toBe(visited[3] ?? '');
      expect(visited[0]).not.toBe(visited[2] ?? '');
    });

    test('ends the review with the replay failing when it fails, and shows the task as failed', async () => {
      const { connection } = await freshDatabase();
      const shown = recordedProgress();

      const outcome = await run(['review', ...argsOf('--install', 'exit 1')], COMMANDS, {
        cwd: addingATable(),
        shell: shellOf(connection),
        progress: shown.start
      });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toEqual([]);
      // A blank line first, which sets the error apart from the checklist above it
      expect(render(outcome.stderr, 0)).toStartWith(
        '\n✗ bfloo review could not be made: the install command failed at the base commit\n'
      );
      expect(shown.events.slice(-3)).toEqual([
        'task Running the migrations at main~1…',
        'fail The migrations at main~1 failed',
        'finish'
      ]);
    });
  });

  describe('bfloo review, what its commands are given', () => {
    test('gives them the whole shell less libpq’s variables, as its project’s tool runs in CI', async () => {
      const { connection } = await freshDatabase();
      const seen = join(tempFolder(), 'environment.txt');

      const outcome = await review(
        argsWith(`env > "${seen}" && ${MIGRATE}`, '--json'),
        addingATable(),
        shellOf(connection, { DEPLOY_SECRET: 'kept', PGHOST: 'prod.example.com' })
      );
      const environment = readFileSync(seen, 'utf8');

      expect(outcome.exitCode).toBe(0);
      expect(environment).toContain('DEPLOY_SECRET=kept');
      expect(environment).toContain('BFLOO_REPLAY_DATABASE_URL=');
      expect(environment).toContain('DATABASE_URL=');
      expect(environment).not.toContain('PGHOST');
    });

    test('says nothing of an environment when a command fails, in the text or in JSON', async () => {
      const { connection } = await freshDatabase();
      const shell = shellOf(connection, { DEPLOY_SECRET: 'kept' });

      const text = await review(argsWith('exit 3'), addingATable(), shell);
      const json = await review(argsWith('exit 3', '--json'), addingATable(), shell);

      expect(text.exitCode).toBe(4);
      expect(text.stderr).toContain('the migrate command failed at the base commit');
      expect(text.stderr).not.toContain('  environment   ');
      expect(text.stderr).not.toContain('--pass-env');
      expect(json.stdout).not.toContain(' environment: ');
      expect(json.stdout).not.toContain('--pass-env');
    });

    test('says nothing of an environment when the migrate command made no tables', async () => {
      const { connection } = await freshDatabase();

      const outcome = await review(argsWith('true'), addingATable(), shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('the migrate command made no tables');
      expect(outcome.stderr).not.toContain('  environment   ');
    });
  });

  describe('bfloo review, a repository with git submodules', () => {
    // The warning the footer, the comment and the record say, as the text
    const WARNING =
      'this repository has git submodules; the replay does not check them out, so migrations inside one are not run';

    // A pull request that adds a table, in a repository whose head also holds a `.gitmodules`
    function withSubmodules(): string {
      return repoWith(
        { 'migrations/001.sql': USERS },
        {
          'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);',
          '.gitmodules': '[submodule "lib"]\n\tpath = lib\n\turl = https://example.test/lib.git\n'
        }
      );
    }

    test('says it once above the version in the footer, in the comment and in the record, and still passes', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const comment = join(out, 'comment.md');
      const record = join(out, 'record.json');

      const outcome = await review(
        argsOf('--comment', comment, '--record', record),
        withSubmodules(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain(
        `\n  ⚠ ${WARNING}\n  Replayed on PostgreSQL ${MASKED_VERSION} (BFLOO_REPLAY_DATABASE_URL).\n\n`
      );
      expect(outcome.stdout.split('git submodules')).toHaveLength(2);
      expect(readFileSync(comment, 'utf8')).toContain(
        '\n- rows: the data in tables, large objects and planner statistics\n- migrations inside a git submodule: the replay does not check submodules out\n'
      );
      expect(readFileSync(comment, 'utf8').split('git submodule')).toHaveLength(2);
      expect(JSON.parse(readFileSync(record, 'utf8')).submodules).toBe(true);
    });

    test('says it when only the base holds the file, and with --json in the record alone', async () => {
      const { connection } = await freshDatabase();
      const repo = newRepo();
      commitFiles(repo, { 'migrations/001.sql': USERS, '.gitmodules': '[submodule "lib"]\n' });
      git(repo, 'rm', '-q', '.gitmodules');
      commitFiles(repo, { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' });

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).submodules).toBe(true);
      expect(outcome.stdout).not.toContain(WARNING);
    });

    test('says nothing of submodules, and records false, for a repository with none', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const comment = join(out, 'comment.md');
      const record = join(out, 'record.json');

      const outcome = await review(
        argsOf('--comment', comment, '--record', record),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.stdout).not.toContain('submodules');
      expect(readFileSync(comment, 'utf8')).not.toContain('submodules');
      expect(JSON.parse(readFileSync(record, 'utf8')).submodules).toBe(false);
    });
  });

  describe('bfloo review, two runs on one throwaway address', () => {
    test('refuses the second while the first holds the database, and runs again once it ends', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      const held = await holdingThrowaway(connection);

      const refused = await review(argsOf(), repo, shellOf(connection));
      await held.release();
      const freed = await review(argsOf(), repo, shellOf(connection));

      expect(refused).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo review could not be made: another bfloo run is using the throwaway database',
          '',
          `  address   ${connection.host}:${connection.port}/${connection.database}`,
          '',
          '  Next: give each run its own database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
        )
      });
      expect(freed.exitCode).toBe(0);
    });

    test('says it with --json as a problem of the kind no_database, with no password', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      const held = await holdingThrowaway(connection);

      const refused = await review(argsOf('--json'), repo, shellOf(connection));
      await held.release();

      expect(refused.exitCode).toBe(4);
      expect(JSON.parse(refused.stdout).problems).toEqual([
        {
          kind: 'no_database',
          message: expect.stringContaining('another bfloo run is using the throwaway database')
        }
      ]);
      expect(refused.stdout).not.toContain(connection.password);
      expect(refused.stdout).not.toContain(encodeURIComponent(connection.password));
    });
  });

  describe('bfloo review, its problems', () => {
    // A run that fails, its outcome, whether any file was written, and the comment's text when it
    // was written (left out when not); the record is never written for a run that fails
    async function refused(
      args: string[],
      cwd: string,
      shell: Record<string, string>
    ): Promise<{
      exitCode: number;
      stdout: string;
      stderr: string;
      wrote: boolean;
      comment?: string;
    }> {
      const out = tempFolder();
      const outcome = await review(
        [...args, '--comment', join(out, 'comment.md'), '--record', join(out, 'record.json')],
        cwd,
        shell
      );

      expect(existsSync(join(out, 'record.json'))).toBe(false);

      return {
        ...outcome,
        wrote: existsSync(join(out, 'comment.md')),
        ...(existsSync(join(out, 'comment.md'))
          ? { comment: readFileSync(join(out, 'comment.md'), 'utf8') }
          : {})
      };
    }

    test('says every option left out or bad, with exit code 2', async () => {
      const { connection } = await freshDatabase();

      const outcome = await refused(['--time-limit', '1.5'], addingATable(), shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: [
          '✗ bfloo review needs 2 more options',
          '',
          "  --base <ref>          the pull request's base, a branch or a commit",
          '  --migrate <command>   the command that runs your migrations',
          '',
          "✗ --time-limit must be a whole number of minutes from 1 to 35791, not '1.5'",
          '',
          '  Next: bfloo review --help lists every option.',
          ''
        ].join('\n'),
        wrote: false
      });
    });

    test.each(['0', '35792', '', '-5'])('refuses the time limit %p', async (limit) => {
      const { connection } = await freshDatabase();

      const outcome = await refused(
        argsOf('--time-limit', limit),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: [
          `✗ --time-limit must be a whole number of minutes from 1 to 35791, not '${limit}'`,
          '',
          '  Next: bfloo review --help lists every option.',
          ''
        ].join('\n'),
        wrote: false
      });
    });

    test('takes a time limit that is given', async () => {
      const { connection } = await freshDatabase();

      const outcome = await review(
        argsOf('--time-limit', '5'),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
    });

    test('takes no option for the database address, only its variable', async () => {
      const { connection } = await freshDatabase();

      const outcome = await refused(
        argsOf('--database-url', urlOf(connection)),
        addingATable(),
        gitEnvironment()
      );

      expect(outcome.exitCode).toBe(2);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toStartWith('✗ bfloo review has no option --database-url\n');
      expect(outcome.stderr).not.toContain(connection.password);
      expect(outcome.stderr).not.toContain(encodeURIComponent(connection.password));
      expect(outcome.wrote).toBe(false);
    });

    test("says an address that can't be used, without the address", async () => {
      const outcome = await refused(argsOf(), addingATable(), {
        ...gitEnvironment(),
        BFLOO_REPLAY_DATABASE_URL: 'not an address with a secret-value'
      });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('BFLOO_REPLAY_DATABASE_URL');
      expect(outcome.stderr).not.toContain('secret-value');
      expect(outcome.comment).toContain('**Could not review:**');
      expect(outcome.comment).toContain('`BFLOO_REPLAY_DATABASE_URL`');
      expect(outcome.comment).not.toContain('secret-value');
    });

    test('says an unknown ref before an address that can’t be used, as the commits are resolved first', async () => {
      const out = tempFolder();

      const outcome = await review(
        [
          '--base',
          'nowhere',
          '--head',
          'main',
          '--migrate',
          MIGRATE,
          '--comment',
          join(out, 'comment.md')
        ],
        addingATable(),
        { ...gitEnvironment(), BFLOO_REPLAY_DATABASE_URL: 'not an address with a secret-value' }
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain("'nowhere' names no commit here");
      expect(outcome.stderr).not.toContain('BFLOO_REPLAY_DATABASE_URL');
      expect(existsSync(join(out, 'comment.md'))).toBe(false);
    });

    test("refuses TLS that checks nothing on another machine's server", async () => {
      const outcome = await refused(argsOf(), addingATable(), {
        ...gitEnvironment(),
        BFLOO_REPLAY_DATABASE_URL: 'postgres://app:secret-value@db.example.com/app?sslmode=require'
      });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('sslmode=verify-full');
      expect(outcome.stderr).not.toContain('secret-value');
      expect(outcome.comment).toContain('sslmode=verify-full');
      expect(outcome.comment).not.toContain('secret-value');
    });

    test('says a folder outside a git repository is in none, with exit code 4', async () => {
      const { connection } = await freshDatabase();
      const folder = tempFolder();
      writeFiles(folder, { 'bfloo/config.yaml': SOUND });

      const outcome = await refused(argsOf(), folder, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo review could not be made: this folder is in no git repository',
          '',
          '  folder   .',
          '',
          '  Next: run it inside the repository of the migrations.'
        ),
        wrote: false
      });
    });

    test('says there is no git on the PATH', async () => {
      const { connection } = await freshDatabase();

      const outcome = await refused(
        argsOf(),
        addingATable(),
        shellOf(connection, { PATH: tempFolder() })
      );

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo review could not be made: git could not be run',
          '',
          '  why   there is no git on the PATH',
          '',
          '  Next: install git.'
        ),
        wrote: false
      });
    });

    test('says a .git that points to a folder that is gone, whatever git says of it', async () => {
      const { connection } = await freshDatabase();
      const folder = tempFolder();
      writeFiles(folder, { 'bfloo/config.yaml': SOUND });
      writeFileSync(join(folder, '.git'), 'gitdir: /nowhere/at/all\n');

      const outcome = await refused(argsOf(), folder, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo review could not be made: the .git here points to a folder that does not exist',
          '',
          '  folder   .',
          '',
          '  Next: fix or remove the .git file here.'
        ),
        wrote: false
      });
    });

    test('says a base that names no commit', async () => {
      const { connection } = await freshDatabase();

      const outcome = await refused(
        ['--base', 'nowhere', '--migrate', MIGRATE],
        addingATable(),
        shellOf(connection)
      );

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          "✗ bfloo review could not be made: 'nowhere' names no commit here",
          '',
          '  ref      nowhere',
          '  option   --base',
          '',
          '  Next: git branch -a lists the branches, git log the commits.'
        ),
        wrote: false
      });
    });

    test('says a head that names no commit', async () => {
      const { connection } = await freshDatabase();

      const outcome = await refused(
        ['--base', 'main~1', '--head', 'nowhere', '--migrate', MIGRATE],
        addingATable(),
        shellOf(connection)
      );

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          "✗ bfloo review could not be made: 'nowhere' names no commit here",
          '',
          '  ref      nowhere',
          '  option   --head',
          '',
          '  Next: git branch -a lists the branches, git log the commits.'
        ),
        wrote: false
      });
    });

    test('says a database that is not empty, without the address', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE someone_elses (id integer)');

      const outcome = await refused(argsOf(), addingATable(), shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toStartWith(
        '✗ bfloo review could not be made: the throwaway database is not empty\n'
      );
      expect(outcome.stderr).toContain(
        `  holds      a table in the schemas compared: public.someone_elses\n`
      );
      expect(outcome.stderr).not.toContain(connection.password);
      expect(outcome.stderr).not.toContain(encodeURIComponent(connection.password));
      expect(outcome.comment).toContain(
        '**Could not review:** the throwaway database is not empty.\n'
      );
      expect(outcome.comment).toContain(
        '- Holds: a table in the schemas compared: `public.someone_elses`\n'
      );
      expect(outcome.comment).not.toContain(connection.password);
      expect(outcome.comment).not.toContain(encodeURIComponent(connection.password));

      const tables = await sql.query('SELECT 1 FROM pg_tables WHERE tablename = $1', ['users']);

      expect(tables.rowCount).toBe(0);
    });

    test('says a migrate command that fails, with the end of its output and not the address', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'ALTER TABLE nowhere ADD COLUMN x integer;' }
      );

      const outcome = await refused(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toContain('002.sql');
      expect(outcome.stderr).not.toContain(connection.password);
      expect(outcome.stderr).not.toContain(encodeURIComponent(connection.password));
      expect(outcome.comment).toContain('002.sql');
      expect(outcome.comment).not.toContain(connection.password);
      expect(outcome.comment).not.toContain(encodeURIComponent(connection.password));
    });

    test("shows a failed command's output a line each, not as one line of escapes", async () => {
      const { connection } = await freshDatabase();

      const outcome = await refused(
        ['--base', 'main~1', '--head', 'main', '--migrate', 'echo first; echo second; exit 1'],
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).not.toContain('\\u000a');
      expect(outcome.stderr.split('\n')).toContain('  │ first');
      expect(outcome.stderr.split('\n')).toContain('  │ second');
      expect(outcome.stderr).toContain('  ended     exit code 1\n');
    });
  });

  describe('bfloo review, its problems with --json', () => {
    test('says a problem as a JSON document with --json, without the address', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();

      const outcome = await review(
        ['--base', 'nowhere', '--migrate', MIGRATE, '--json'],
        repo,
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'unknown_ref',
            message:
              "bfloo review could not be made: 'nowhere' names no commit here. ref: nowhere. option: --base. git branch -a lists the branches, git log the commits."
          }
        ]
      });
      expect(outcome.stdout).not.toContain(connection.password);
      expect(outcome.stdout).not.toContain(encodeURIComponent(connection.password));
    });

    test('says a wrong call as a JSON document with --json and exit code 2', async () => {
      const outcome = await review(['--json'], addingATable(), {});

      expect(outcome.exitCode).toBe(2);
      expect(JSON.parse(outcome.stdout).problems).toEqual([
        { kind: 'invalid_option', message: 'bfloo review needs 2 more options.' },
        {
          kind: 'invalid_option',
          message: "--base is needed: the pull request's base, a branch or a commit."
        },
        {
          kind: 'invalid_option',
          message: '--migrate is needed: the command that runs your migrations.'
        }
      ]);
    });

    test('says a database that is not empty as a replay_failed problem', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE someone_elses (id integer)');

      const outcome = await review(argsOf('--json'), addingATable(), shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'replay_failed',
            message: expect.stringContaining(
              'bfloo review could not be made: the throwaway database is not empty. database: '
            )
          }
        ]
      });
    });

    // A repository whose two commits hold nothing a migrate command could read
    function withoutMigrations(): string {
      return repoWith({ 'notes.txt': 'one' }, { 'notes.txt': 'two' });
    }

    test('refuses a migrate command that made no tables, with exit code 4 and the documented words', async () => {
      const { connection } = await freshDatabase();
      const repo = withoutMigrations();

      const outcome = await review(argsWith('true'), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo review could not be made: the migrate command made no tables',
          '',
          '  command   true',
          `  commits   main~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}`,
          '  ended     exit code 0 at both',
          '',
          '  Next: check that the command runs your migrations on the database in DATABASE_URL.',
          `  See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`
        )
      });
    });

    test('finishes the checklist after the two replays, before the error is shown', async () => {
      const { connection } = await freshDatabase();
      const shown = recordedProgress();

      await run(['review', ...argsWith('true')], COMMANDS, {
        cwd: withoutMigrations(),
        shell: shellOf(connection),
        progress: shown.start
      });

      expect(shown.events.slice(-3)).toEqual([
        'task Running the migrations at main…',
        'succeed Ran the migrations at main',
        'finish'
      ]);
    });

    test('names the variable --url-variable gave, and says the refusal as a replay_failed problem with --json', async () => {
      const { connection } = await freshDatabase();
      const repo = withoutMigrations();

      const outcome = await review(
        argsWith('true', '--url-variable', 'MIGRATIONS_URL', '--json'),
        repo,
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'replay_failed',
            message: `bfloo review could not be made: the migrate command made no tables. command: true. commits: main~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}. ended: exit code 0 at both. Check that the command runs your migrations on the database in MIGRATIONS_URL. See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`
          }
        ]
      });
    });

    test('writes the comment of a review that could not run, and no record, for a migrate command that made no tables', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const repo = withoutMigrations();

      const outcome = await review(
        argsWith(
          'true',
          '--comment',
          join(out, 'comment.md'),
          '--record',
          join(out, 'record.json')
        ),
        repo,
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(readFileSync(join(out, 'comment.md'), 'utf8')).toBe(
        [
          '<!-- bfloo:review -->',
          bannerOf('not-run', 'bfloo review could not run'),
          '',
          '**Could not review:** the migrate command made no tables.',
          '',
          comparedOf(`\`${shortOf(repo, 'main')}\``, `\`${shortOf(repo, 'main~1')}\``),
          '',
          '- Command: `true`',
          `- Commits: main\\~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}`,
          '- Ended: exit code 0 at both',
          '',
          '**Next:** check that the command runs your migrations on the database in `DATABASE_URL`.',
          `See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`,
          ''
        ].join('\n')
      );
      expect(existsSync(join(out, 'record.json'))).toBe(false);
    });

    test('writes the same text to the summary, and leaves the run’s own words on stderr as they were', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const repo = withoutMigrations();

      const outcome = await review(
        argsWith(
          'true',
          '--comment',
          join(out, 'comment.md'),
          '--summary',
          join(out, 'summary.md')
        ),
        repo,
        shellOf(connection)
      );
      const without = await review(argsWith('true'), repo, shellOf(connection));

      expect(outcome).toEqual(without);
      expect(readFileSync(join(out, 'summary.md'), 'utf8')).toBe(
        readFileSync(join(out, 'comment.md'), 'utf8')
      );
    });

    test('writes it for a migrate command that failed, with the commit linked, the fields and the end of its output in a dropdown', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const repo = withoutMigrations();

      const outcome = await review(
        [
          '--base',
          'main~1',
          '--head',
          'main',
          '--migrate',
          "echo one; echo 'two `x`'; exit 3",
          '--comment',
          join(out, 'comment.md'),
          '--repository-url',
          'https://github.com/acme/shop',
          '--head-branch',
          'feat/orders',
          '--base-branch',
          'main'
        ],
        repo,
        shellOf(connection)
      );

      const base = commitOf(repo, 'main~1');

      expect(outcome.exitCode).toBe(4);
      expect(readFileSync(join(out, 'comment.md'), 'utf8')).toBe(
        [
          '<!-- bfloo:review -->',
          bannerOf('not-run', 'bfloo review could not run'),
          '',
          `**Could not review:** the migrate command failed at the base commit, [\`${base.slice(0, 7)}\`](https://github.com/acme/shop/commit/${base}).`,
          '',
          comparedOf(
            '[`feat/orders`](https://github.com/acme/shop/tree/feat/orders)',
            '[`main`](https://github.com/acme/shop/tree/main)'
          ),
          '',
          "- Command: ``echo one; echo 'two `x`'; exit 3``",
          '- Ended: exit code 3',
          '',
          '**Next:** run the command in a clean checkout of `main~1` to see why.',
          '',
          '<details>',
          '<summary>The last 2 lines it printed</summary>',
          '',
          '```text',
          'one',
          'two `x`',
          '```',
          '',
          '</details>',
          ''
        ].join('\n')
      );
    });

    test('says an accepted dangers’ file with problems in the comment, by its path from the repository’s root', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const repo = repoWith(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;', ...BAD_FILE }
      );

      const outcome = await review(
        argsOf('--comment', join(out, 'comment.md'), '--repository-url', 'https://github.com/o/r'),
        repo,
        shellOf(connection)
      );
      const comment = readFileSync(join(out, 'comment.md'), 'utf8');

      expect(outcome.exitCode).toBe(4);
      expect(comment).toContain(
        `**Could not review:** \`bfloo/accepted-dangers.yaml\` has 2 problems at the head commit, [\`${shortOf(repo, 'main')}\`](https://github.com/o/r/commit/${commitOf(repo, 'main')}).\n`
      );
      expect(comment).toContain('- Line 2: ');
      expect(comment).toContain(
        '**Next:** put them right in `bfloo/accepted-dangers.yaml`, then push again.\n'
      );
    });

    test('says a database that is not empty with its place, never its address, in the comment', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE someone_elses (id integer)');
      const out = tempFolder();

      await review(
        argsOf('--comment', join(out, 'comment.md')),
        addingATable(),
        shellOf(connection)
      );
      const comment = readFileSync(join(out, 'comment.md'), 'utf8');

      expect(comment).toContain(`- Address: ${connection.host}:${connection.port}\n`);
      expect(comment).not.toContain(connection.password);
      expect(comment).not.toContain(encodeURIComponent(connection.password));
      expect(comment).not.toContain(urlOf(connection));
    });

    test('says the problem and a file it could not write, in text and with --json, the comment too', async () => {
      const { connection } = await freshDatabase();
      const missing = join(tempFolder(), 'no-such-folder', 'comment.md');

      const text = await review(
        argsWith('true', '--comment', missing),
        withoutMigrations(),
        shellOf(connection)
      );
      const json = await review(
        argsWith('true', '--comment', missing, '--json'),
        withoutMigrations(),
        shellOf(connection)
      );

      expect(text.exitCode).toBe(4);
      expect(text.stderr).toStartWith(
        '✗ bfloo review could not be made: the migrate command made no tables\n'
      );
      expect(text.stderr).toContain(`\n\n${couldNotWrite(missing).trimEnd()}`);
      expect(JSON.parse(json.stdout).problems).toEqual([
        expect.objectContaining({ kind: 'replay_failed' }),
        expect.objectContaining({ kind: 'write_failed' })
      ]);
    });

    test('writes no comment for a run that failed before the commits: a wrong call, an unknown ref', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();

      const wrong = await review(
        ['--base', 'nowhere', '--head', 'main', '--comment', join(out, 'a.md')],
        addingATable(),
        shellOf(connection)
      );
      const unknown = await review(
        [
          '--base',
          'nowhere',
          '--head',
          'main',
          '--migrate',
          MIGRATE,
          '--comment',
          join(out, 'b.md')
        ],
        addingATable(),
        shellOf(connection)
      );

      expect(wrong.exitCode).toBe(2);
      expect(unknown.exitCode).toBe(4);
      expect(existsSync(join(out, 'a.md')) || existsSync(join(out, 'b.md'))).toBe(false);
    });

    test('passes a first migration: nothing at the base, tables at the head', async () => {
      const { connection } = await freshDatabase();
      // The migrator runs only where the marker file is, which only the head holds
      const migrate = `if [ -f marker.txt ]; then ${MIGRATE}; fi`;
      const repo = repoWith(
        { 'notes.txt': 'one' },
        { 'marker.txt': '', 'migrations/001.sql': USERS }
      );

      const outcome = await review(argsWith(migrate), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).toContain('users');
      expect(outcome.stdout).toContain('table added');
    });

    test('passes a project whose tool made only its own bookkeeping table', async () => {
      const { connection } = await freshDatabase();

      const outcome = await review(
        argsOf(),
        repoWith({ 'migrations/.keep': '' }, { 'migrations/.keep': 'x' }),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).toStartWith(
        'bfloo review · passed · no changes found in what was checked\n'
      );
      expect(outcome.stdout).toContain('Not compared: schema_migrations');
    });

    test('says a folder outside a git repository as a no_repository problem', async () => {
      const { connection } = await freshDatabase();
      const folder = tempFolder();
      writeFiles(folder, { 'bfloo/config.yaml': SOUND });

      const outcome = await review(argsOf('--json'), folder, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'no_repository',
            message:
              'bfloo review could not be made: this folder is in no git repository. folder: . Run it inside the repository of the migrations.'
          }
        ]
      });
    });

    test('says a file it cannot write as a write_failed problem', async () => {
      const { connection } = await freshDatabase();
      const missing = join(tempFolder(), 'no-such-folder', 'comment.md');

      const outcome = await review(
        argsOf('--json', '--comment', missing),
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'write_failed',
            message: `bfloo review could not write ${missing}. why: nothing is at that path. Check that the folder exists and can be written to, then run it again.`
          }
        ]
      });
    });
  });

  describe('bfloo review, its progress and its secrets', () => {
    test('shows a checklist: the database used, then the migrations at each commit, each ended as it went', async () => {
      const { connection } = await freshDatabase();
      const shown = recordedProgress();

      await run(['review', ...argsOf()], COMMANDS, {
        cwd: addingATable(),
        shell: shellOf(connection),
        progress: shown.start
      });

      expect(shown.events).toEqual([
        'start transient checklist',
        'task Using the database…',
        'succeed Used the database in BFLOO_REPLAY_DATABASE_URL',
        'task Running the migrations at main~1…',
        'succeed Ran the migrations at main~1',
        'task Running the migrations at main…',
        'succeed Ran the migrations at main',
        'finish'
      ]);
    });

    test('fails a line of its own when the replay stops before the first run, and finishes', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE someone_elses (id integer)');
      const shown = recordedProgress();

      await run(['review', ...argsOf()], COMMANDS, {
        cwd: addingATable(),
        shell: shellOf(connection),
        progress: shown.start
      });

      expect(shown.events).toEqual([
        'start transient checklist',
        'task Using the database…',
        'succeed Used the database in BFLOO_REPLAY_DATABASE_URL',
        'task Preparing the replay…',
        'fail Could not prepare the replay',
        'finish'
      ]);
    });

    test('starts none with --json, whose line is for a program', async () => {
      const { connection } = await freshDatabase();
      const shown = recordedProgress();

      await run(['review', ...argsOf('--json')], COMMANDS, {
        cwd: addingATable(),
        shell: shellOf(connection),
        progress: shown.start
      });

      expect(shown.events).toEqual([]);
    });

    test('keeps the address and its password out of what it prints and writes', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const comment = join(out, 'comment.md');
      const record = join(out, 'record.json');

      const outcome = await review(
        argsWith(`echo "$DATABASE_URL"; ${MIGRATE}`, '--comment', comment, '--record', record),
        droppingAColumn(),
        shellOf(connection)
      );

      const everything = [
        outcome.stdout,
        outcome.stderr,
        readFileSync(comment, 'utf8'),
        readFileSync(record, 'utf8')
      ].join('\n');

      expect(outcome.exitCode).toBe(1);
      expect(everything).not.toContain(connection.password);
      expect(everything).not.toContain(encodeURIComponent(connection.password));
      expect(everything).not.toContain(urlOf(connection));
    });

    test.each([
      ['migrate', argsWith('echo "$DATABASE_URL"; exit 1')],
      ['install', argsOf('--install', 'echo "$DATABASE_URL"; exit 1')]
    ])('blanks the address a failing %s command printed, as text', async (_command, args) => {
      const { connection } = await freshDatabase();
      const comment = join(tempFolder(), 'comment.md');

      const outcome = await review(
        [...args, '--comment', comment],
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');

      expectBlanked(outcome.stderr, connection);
      expectBlanked(readFileSync(comment, 'utf8'), connection);
    });

    test('blanks the given database’s password, bare and in another address, and the password of any address, in the terminal, the comment and the summary', async () => {
      const { connection } = await freshDatabase();
      const comment = join(tempFolder(), 'comment.md');
      const summary = join(tempFolder(), 'summary.md');
      const printing = [
        // The password read from the address, so the command's own text holds none
        `pw="$(printf %s "$DATABASE_URL" | sed -E 's#^[a-z]+://[^:]*:([^@]*)@.*#\\1#')"`,
        'echo "the password is $pw"',
        'echo "retrying postgres://app:$pw@elsewhere.example.com/app"',
        'echo "also postgres://other:hunter2""xyz@else.example.com:5432/db"',
        'exit 1'
      ].join('; ');

      const outcome = await review(
        [...argsWith(printing), '--comment', comment, '--summary', summary],
        addingATable(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);

      expectPasswordsBlanked(outcome.stderr, connection);
      expectPasswordsBlanked(readFileSync(comment, 'utf8'), connection);
      expectPasswordsBlanked(readFileSync(summary, 'utf8'), connection);
    });

    test.each([
      ['migrate', argsWith('echo "$DATABASE_URL"; exit 1')],
      ['install', argsOf('--install', 'echo "$DATABASE_URL"; exit 1')]
    ])('blanks the address a failing %s command printed, as JSON', async (_command, args) => {
      const { connection } = await freshDatabase();

      const outcome = await review([...args, '--json'], addingATable(), shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');

      expectBlanked(outcome.stdout, connection);

      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [{ kind: 'replay_failed', message: expect.stringContaining('***') }]
      });
    });
  });

  describe('bfloo review, the accepted dangers it reads and the database it checks', () => {
    test('passes a pull request whose head holds a sound file of accepted dangers', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);', ...SOUND_FILE }
      );

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stderr).toBe('');
    });

    test('does not read a bad file that is in the working folder but not committed at the head', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATable();
      writeFiles(repo, BAD_FILE);

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stderr).toBe('');
    });

    test('reads the file of the head commit, not the base’s: a bad one at the base alone is not read', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS, ...BAD_FILE },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);', ...EMPTY_FILE }
      );

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
    });

    test('reads the file of a project in a subfolder when run from inside it', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
      );
      commitFiles(repo, {
        'apps/api/bfloo/config.yaml': SOUND,
        'apps/api/bfloo/accepted-dangers.yaml': BAD_TEXT
      });

      const outcome = await review(
        ['--base', 'main~2', '--head', 'main', '--migrate', MIGRATE],
        join(repo, 'apps/api'),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toStartWith('✗ bfloo/accepted-dangers.yaml has 2 problems\n');
    });

    test('ends a folder with no config, which a review needs, with exit code 4, as every command says it, and nothing started', async () => {
      const { connection } = await freshDatabase();

      const outcome = await review(
        argsOf('--db', 'analytics'),
        repoWithoutConfig(),
        shellOf(connection)
      );

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it',
          '',
          '  Next: bfloo init starts one.'
        )
      });
    });

    test('says a folder with no config as a no_project problem with --json, with exit code 4', async () => {
      const { connection } = await freshDatabase();

      const outcome = await review(argsOf('--json'), repoWithoutConfig(), shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'no_project',
            message:
              'No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.'
          }
        ]
      });
    });

    test('writes no comment for a folder with no config, as its commits are not known yet', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();

      const outcome = await review(
        argsOf('--comment', join(out, 'comment.md'), '--summary', join(out, 'summary.md')),
        repoWithoutConfig(),
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(existsSync(join(out, 'comment.md'))).toBe(false);
      expect(existsSync(join(out, 'summary.md'))).toBe(false);
    });

    test('takes --db when the config has the database', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS, 'bfloo/config.yaml': REVIEW_CONFIG },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
      );

      const outcome = await review(argsOf('--db', 'analytics'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
    });

    test('refuses a --db the config does not have, as the config is all a review has to go by', async () => {
      const { connection } = await freshDatabase();

      const outcome = await review(argsOf('--db', 'whatever'), addingATable(), shellOf(connection));

      expect(outcome.exitCode).toBe(2);
      expect(outcome.stderr).toStartWith("✗ bfloo/config.yaml has no database 'whatever'\n");
    });

    test('ends a config with problems with exit code 4 before --db is looked at', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS, 'bfloo/config.yaml': 'databases: {}\n' },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
      );

      const outcome = await review(argsOf('--db', 'whatever'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toStartWith('✗ bfloo/config.yaml has ');
      expect(outcome.stderr).not.toContain('whatever');
    });

    test('says the database an entry names is not in the config, with the nearest, and runs nothing', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS, 'bfloo/config.yaml': REVIEW_CONFIG },
        {
          'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);',
          'bfloo/accepted-dangers.yaml': `${SOUND_TEXT}    database: analitics\n`
        }
      );

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain(
        "'analitics' isn't one of the databases in bfloo/config.yaml: did you mean analytics?"
      );
      expect(outcome.stderr).toContain('│ database: analytics');
    });

    test('takes an entry that names a database the config has', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/001.sql': USERS, 'bfloo/config.yaml': REVIEW_CONFIG },
        {
          'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);',
          'bfloo/accepted-dangers.yaml': `${SOUND_TEXT}    database: analytics\n`
        }
      );

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
    });
  });
});

describePostgres("the run's server, the dangers the file accepts", () => {
  // An entry that accepts the drop of `users.email`, starting on line 2, with lines more under it
  const entryFor = (column: string, more: string[] = []) =>
    [
      'dangers:',
      '  - code: column-dropped',
      '    schema: public',
      '    table: users',
      `    column: ${column}`,
      ...more,
      '    reason: Unused since March.',
      ''
    ].join('\n');

  // The config of a project whose entries name the databases `analytics` and `orders`, which a
  // review checks them against
  const TWO_DATABASES = [
    'databases:',
    '  analytics: { schemas: [public] }',
    '  orders: { schemas: [public] }',
    'environments:',
    '  production:',
    '    connections:',
    '      analytics: { url: { env: ANALYTICS_DATABASE_URL } }',
    '      orders: { url: { env: ORDERS_DATABASE_URL } }',
    ''
  ].join('\n');

  // A pull request that drops `users.email`, with the file as its head commit holds it, in a
  // project whose config lists two databases
  function droppingWith(file: string): string {
    return repoWith(
      { 'migrations/001.sql': USERS, 'bfloo/config.yaml': TWO_DATABASES },
      {
        'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;',
        'bfloo/accepted-dangers.yaml': file
      }
    );
  }

  test('passes a pull request whose danger an entry accepts, yellow, the row naming the entry', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('email'));

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome).toEqual({
      exitCode: 0,
      stdout: linesOf(
        'bfloo review · passed · 1 danger accepted',
        '',
        ...directionOf(repo),
        '',
        '  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes',
        '',
        '  users',
        '  └─ ✗ email   dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:2)  column-dropped',
        '',
        `  What each finding means: ${FINDINGS_DOCS}`,
        '',
        ...FOOTER_LINES
      ),
      stderr: ''
    });
  });

  test('says in the record which entry accepted the danger, with no database when --db is not given', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('email'));

    const outcome = await review(argsOf('--json'), repo, shellOf(connection));
    const printed = JSON.parse(outcome.stdout);

    expect(outcome.exitCode).toBe(0);
    expect(printed.outcome).toBe('passed');
    expect(printed.database).toBeNull();
    expect(printed.counts).toEqual({ danger: 1, warning: 0, note: 0, accepted: 1 });
    expect(printed).not.toHaveProperty('accepted');
    expect(printed.findings).toMatchObject([
      {
        code: 'column-dropped',
        accepted: {
          by: 'file',
          match: 'exact',
          entry: {
            path: 'bfloo/accepted-dangers.yaml',
            line: 2,
            reason: 'Unused since March.',
            new: true
          }
        }
      }
    ]);
  });

  // A pull request that drops `users.email` where the base commit already holds the entry for it
  function droppingAgain(): string {
    return repoWith(
      { 'migrations/001.sql': USERS, 'bfloo/accepted-dangers.yaml': entryFor('email') },
      { 'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;' }
    );
  }

  test('passes yellow, says accepted earlier with a note, for an entry the base already holds', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingAgain();

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome).toEqual({
      exitCode: 0,
      stdout: linesOf(
        'bfloo review · passed · 1 danger accepted earlier',
        '',
        ...directionOf(repo),
        '',
        '  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes',
        '',
        '  users',
        '  └─ ✗ email   dropped: its data is lost (accepted earlier, bfloo/accepted-dangers.yaml:2)  column-dropped',
        '               the entry is older than this pull request: check that its reason still holds',
        '',
        `  What each finding means: ${FINDINGS_DOCS}`,
        '',
        ...FOOTER_LINES
      ),
      stderr: ''
    });
  });

  test('says in the record that the entry is not new, and that the check passed', async () => {
    const { connection } = await freshDatabase();

    const outcome = await review(argsOf('--json'), droppingAgain(), shellOf(connection));
    const printed = JSON.parse(outcome.stdout);

    expect(outcome.exitCode).toBe(0);
    expect(printed.outcome).toBe('passed');
    expect(printed.findings[0].accepted.entry).toEqual({
      path: 'bfloo/accepted-dangers.yaml',
      line: 2,
      reason: 'Unused since March.',
      new: false
    });
  });

  test('says one new and one earlier entry in the verdict, the notes and the comment', async () => {
    const { connection } = await freshDatabase();
    const both = [
      'dangers:',
      '  - code: column-dropped',
      '    schema: public',
      '    table: users',
      '    column: email',
      '    reason: Unused since March.',
      '  - code: column-dropped',
      '    schema: public',
      '    table: users',
      '    column: nick',
      '    reason: Added with this pull request.',
      ''
    ].join('\n');
    const repo = repoWith(
      {
        'migrations/001.sql': `${USERS}\nALTER TABLE users ADD COLUMN nick text;`,
        'bfloo/accepted-dangers.yaml': entryFor('email')
      },
      {
        'migrations/002.sql':
          'ALTER TABLE users DROP COLUMN email;\nALTER TABLE users DROP COLUMN nick;',
        'bfloo/accepted-dangers.yaml': both
      }
    );
    const comment = join(tempFolder(), 'comment.md');

    const outcome = await review(argsOf('--comment', comment), repo, shellOf(connection));
    const written = readFileSync(comment, 'utf8');

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toStartWith(
      'bfloo review · passed · 2 dangers accepted, 1 of them earlier\n'
    );
    expect(outcome.stdout).toContain('(accepted earlier, bfloo/accepted-dangers.yaml:2)');
    expect(outcome.stdout).toContain('(accepted, bfloo/accepted-dangers.yaml:7)');
    expect(outcome.stdout.match(/the entry is older than this pull request/g)).toHaveLength(1);
    expect(written).toContain(
      '**This pull request accepts 1 danger.** Approve it only if each reason holds.\n'
    );
    expect(written).toContain(
      '**1 danger is accepted by an entry from before this pull request.**'
    );
  });

  test('writes accepted earlier into the comment, with the closing line for earlier entries', async () => {
    const { connection } = await freshDatabase();
    const comment = join(tempFolder(), 'comment.md');

    const outcome = await review(
      argsOf('--comment', comment),
      droppingAgain(),
      shellOf(connection)
    );
    const written = readFileSync(comment, 'utf8');

    expect(outcome.exitCode).toBe(0);
    expect(written).toContain(
      `${codeLink('column-dropped')}\n   - Accepted earlier, by an entry from before this pull request (\`bfloo/accepted-dangers.yaml\` line 2): “Unused since March.”\n`
    );
    expect(written).toContain('1 danger is accepted by an entry from before this pull request.');
    expect(written).not.toContain('This pull request accepts');
  });

  test('takes the merge base’s file as the earlier one, not the tip of a base that moved on', async () => {
    const { connection } = await freshDatabase();
    const repo = newRepo();
    commitFiles(repo, { 'migrations/001.sql': USERS });
    git(repo, 'switch', '-q', '-c', 'topic');
    commitFiles(repo, {
      'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;',
      'bfloo/accepted-dangers.yaml': entryFor('email')
    });
    git(repo, 'switch', '-q', 'main');
    commitFiles(repo, { 'bfloo/accepted-dangers.yaml': entryFor('email') });

    const outcome = await review(
      ['--base', 'main', '--head', 'topic', '--migrate', MIGRATE, '--json'],
      repo,
      shellOf(connection)
    );
    const printed = JSON.parse(outcome.stdout);

    expect(outcome.exitCode).toBe(0);
    expect(printed.findings[0].accepted.entry.new).toBe(true);
  });

  test('matches an entry that names the database --db names, and records it', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('email', ['    database: analytics']));

    const outcome = await review(argsOf('--db', 'analytics', '--json'), repo, shellOf(connection));
    const printed = JSON.parse(outcome.stdout);

    expect(outcome.exitCode).toBe(0);
    expect(printed.database).toBe('analytics');
    expect(printed.findings).toMatchObject([{ accepted: { by: 'file' } }]);
  });

  test('fails a danger an entry for a database leaves when --db names none', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('email', ['    database: analytics']));

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).not.toContain('    database:');
    expect(outcome.stdout).not.toContain('did you mean');
    expect(outcome.stdout).toContain(
      '  └─ ✗ email   dropped: its data is lost  column-dropped\n' +
        '               bfloo/accepted-dangers.yaml:2 accepts this for the database analytics; this run named no database (--db)\n'
    );
  });

  test('says the entry for another database in the comment too, and leaves the record as it was', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('email', ['    database: analytics']));
    const comment = join(tempFolder(), 'comment.md');

    const outcome = await review(
      argsOf('--db', 'orders', '--comment', comment),
      repo,
      shellOf(connection)
    );

    expect(outcome.exitCode).toBe(1);
    expect(readFileSync(comment, 'utf8').replace(/\s+/g, ' ')).toContain(
      '- `bfloo/accepted-dangers.yaml:2` accepts this for the database `analytics`; this run checks `orders`'
    );

    const second = await freshDatabase();
    const json = await review(argsOf('--db', 'orders', '--json'), repo, shellOf(second.connection));

    expect(JSON.parse(json.stdout).findings).toMatchObject([{ accepted: null }]);
  });

  test('says the file is new in the next step only when the head commit holds none', async () => {
    const { connection } = await freshDatabase();
    const none = droppingAColumn();
    const held = droppingWith(entryFor('emial'));
    const comment = join(tempFolder(), 'comment.md');

    const without = await review(argsOf('--comment', comment), none, shellOf(connection));
    const withFile = await review(argsOf(), held, shellOf(connection));

    expect(without.stdout).toContain(
      `  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.\n\n${RULE}\ndangers:\n  - code: column-dropped\n`
    );
    expect(readFileSync(comment, 'utf8')).toContain(
      `**Next:** fix the danger, or accept it by creating \`bfloo/accepted-dangers.yaml\` with this entry ([how to accept a danger](${ACCEPTED_DANGERS_DOCS})).\n\n<details>\n<summary>Entries to copy into <code>bfloo/accepted-dangers.yaml</code></summary>\n\n\`\`\`yaml\ndangers:\n  # Danger 1\n  - code: column-dropped\n`
    );
    expect(withFile.stdout).not.toContain('create bfloo');
    expect(withFile.stdout).not.toContain('dangers:\n');
  });

  test('hints that the file has changes not committed, just above the next step, the head checked out', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('emial'));
    writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), entryFor('email'));

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).toContain(
      `\n  • bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (main ${shortOf(repo, 'main')})\n\n  Next: fix the danger`
    );
  });

  test('hints as the last line before the link when the danger is accepted and there is no next step', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('email'));
    writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), `${entryFor('email')}# edited\n`);

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain(
      `\n  • bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (main ${shortOf(repo, 'main')})\n\n  What each finding means:`
    );
  });

  test('hints at a file deleted from the working folder', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('emial'));
    rmSync(join(repo, 'bfloo/accepted-dangers.yaml'));

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.stdout).toContain(
      'bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit'
    );
  });

  test('hints at a file the head commit lacks that is in the working folder, untracked', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingAColumn();
    writeFiles(repo, { 'bfloo/accepted-dangers.yaml': entryFor('email') });

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.stdout).toContain(
      'bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit'
    );
  });

  test('hints at nothing when the file is as the commit holds it', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('emial'));

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.stdout).not.toContain('not committed');
  });

  test('hints at nothing when --head names a commit other than the one checked out', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('emial'));
    commitFiles(repo, { 'README.md': 'later\n' });
    writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), entryFor('email'));

    const outcome = await review(
      ['--base', 'main~2', '--head', 'main~1', '--migrate', MIGRATE],
      repo,
      shellOf(connection)
    );

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).not.toContain('not committed');
  });

  test('hints at nothing with --json, and neither the comment nor the record holds the hint', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('emial'));
    writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), entryFor('email'));
    const folder = tempFolder();
    const comment = join(folder, 'comment.md');
    const record = join(folder, 'record.json');

    const second = await freshDatabase();
    const json = await review(argsOf('--json'), repo, shellOf(connection));
    await review(
      argsOf('--comment', comment, '--record', record),
      repo,
      shellOf(second.connection)
    );

    expect(json.stdout).not.toContain('not committed');
    expect(JSON.parse(json.stdout).outcome).toBe('failed');
    expect(readFileSync(comment, 'utf8')).not.toContain('not committed');
    expect(readFileSync(record, 'utf8')).not.toContain('not committed');
  });

  test('writes a comment for the reviewer: yellow, the entry’s line and reason, what is accepted', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('email'));
    const comment = join(tempFolder(), 'comment.md');

    const outcome = await review(argsOf('--comment', comment), repo, shellOf(connection));
    const written = readFileSync(comment, 'utf8');

    expect(outcome.exitCode).toBe(0);
    expect(written).toContain(
      `\n${bannerOf('accepted', 'bfloo review passed with dangers accepted')}\n`
    );
    expect(written).toContain(
      '\n**Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`. Approve this pull request only if its reason holds.\n'
    );
    expect(written).toContain('</picture> 1 Danger, 1 accepted\n');
    expect(written).toContain(
      `1. Column **\`users.email\`** dropped: its data is lost. ${codeLink('column-dropped')}\n   - Accepted in \`bfloo/accepted-dangers.yaml\` line 2: “Unused since March.”\n`
    );
    expect(written).toContain(
      '**This pull request accepts 1 danger.** Approve it only if each reason holds.\n'
    );
    expect(written).not.toContain('**Next:**');
  });

  test('names the file in the comment from the repository’s root when the project is in a subfolder', async () => {
    const { connection } = await freshDatabase();
    const repo = repoWith(
      { 'migrations/001.sql': USERS },
      {
        'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;',
        'apps/api/bfloo/config.yaml': SOUND,
        'apps/api/bfloo/accepted-dangers.yaml': entryFor('email')
      }
    );
    const comment = join(tempFolder(), 'comment.md');

    const outcome = await review(
      argsOf('--comment', comment),
      join(repo, 'apps/api'),
      shellOf(connection)
    );
    const written = readFileSync(comment, 'utf8');

    expect(outcome.exitCode).toBe(0);
    expect(written).toContain('Accepted in `apps/api/bfloo/accepted-dangers.yaml` line 2: ');
    expect(written).toContain(
      '**Passed:** 1 danger accepted by `apps/api/bfloo/accepted-dangers.yaml`.'
    );
  });

  test('writes the entry to paste in the comment of a failed review, with the database --db named', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('emial'));
    const comment = join(tempFolder(), 'comment.md');

    const outcome = await review(
      argsOf('--db', 'orders', '--comment', comment),
      repo,
      shellOf(connection)
    );

    expect(outcome.exitCode).toBe(1);
    expect(readFileSync(comment, 'utf8')).toContain(
      [
        `**Next:** fix the danger, or accept it by adding this entry to \`bfloo/accepted-dangers.yaml\` ([how to accept a danger](${ACCEPTED_DANGERS_DOCS})).`,
        '',
        '<details>',
        '<summary>Entries to copy into <code>bfloo/accepted-dangers.yaml</code></summary>',
        '',
        '```yaml',
        '  # Danger 1',
        '  - code: column-dropped',
        '    schema: public',
        '    table: users',
        '    column: email',
        '    database: orders',
        '    reason: <why it is safe>',
        '```',
        '',
        '</details>',
        ''
      ].join('\n')
    );
    expect(readFileSync(comment, 'utf8')).toContain(
      "   - `bfloo/accepted-dangers.yaml:2` names '`emial`': did you mean `email`?\n"
    );
  });

  test('fails a danger an entry for a database leaves when --db names another', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('email', ['    database: analytics']));

    const outcome = await review(argsOf('--db', 'orders'), repo, shellOf(connection));

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).toContain('    database: orders\n');
    expect(outcome.stdout).toContain(
      'bfloo/accepted-dangers.yaml:2 accepts this for the database analytics; this run checks orders\n'
    );
  });

  test('fails a danger an entry nearly names, with a note under its row and the entry to paste', async () => {
    const { connection } = await freshDatabase();
    const repo = droppingWith(entryFor('emial'));

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).toStartWith(
      'bfloo review · failed · 1 danger blocks this pull request\n'
    );
    expect(outcome.stdout).toContain(
      '  └─ ✗ email   dropped: its data is lost  column-dropped\n' +
        "               bfloo/accepted-dangers.yaml:2 names 'emial': did you mean email?\n"
    );
    expect(outcome.stdout).toContain('\n  - code: column-dropped\n');
  });

  test('says nothing of an entry that matches nothing, and fails a danger it does not accept', async () => {
    const { connection } = await freshDatabase();
    const elsewhere = entryFor('nickname').replace('table: users', 'table: orders');
    const repo = droppingWith(elsewhere);

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).not.toContain('did you mean');
    expect(outcome.stdout).not.toContain('nickname');
  });

  test('gives the entries for every danger nothing accepts, and only those', async () => {
    const { connection } = await freshDatabase();
    const repo = repoWith(
      { 'migrations/001.sql': `${USERS}\nALTER TABLE users ADD COLUMN nick text;` },
      {
        'migrations/002.sql':
          'ALTER TABLE users DROP COLUMN email;\nALTER TABLE users DROP COLUMN nick;',
        'bfloo/accepted-dangers.yaml': entryFor('email')
      }
    );

    const outcome = await review(argsOf(), repo, shellOf(connection));

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).toStartWith(
      'bfloo review · failed · 1 danger blocks this pull request\n'
    );
    expect(outcome.stdout).toContain('(accepted, bfloo/accepted-dangers.yaml:2)');
    expect(outcome.stdout).toContain(
      '  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.\n' +
        '\n' +
        `${RULE}\n` +
        '  - code: column-dropped\n' +
        '    schema: public\n' +
        '    table: users\n' +
        '    column: nick\n' +
        '    reason: <why it is safe>\n' +
        `${RULE}\n` +
        '\n'
    );
  });
});

describe('bfloo review, a file of accepted dangers that breaks a rule', () => {
  // A review of a repository whose head holds a bad file, with a fake docker on the PATH and the
  // migrator recording where it runs: what it ended with, whether any container was asked for and
  // whether any migration ran
  async function badFile(
    files: Files,
    args: string[] = [],
    cwdIn = ''
  ): Promise<{ exitCode: number; stdout: string; stderr: string; docker: string[]; ran: boolean }> {
    const repo = repoWith({ 'migrations/001.sql': USERS }, files);
    const docker = fakeDocker('exit 1');
    const where = join(tempFolder(), 'where');
    const shell = {
      ...gitEnvironment(),
      PATH: `${docker.folder}:${gitEnvironment().PATH}`,
      WHERE: where
    };

    const outcome = await review(argsOf(...args), join(repo, cwdIn), shell);

    return { ...outcome, docker: docker.calls(), ran: existsSync(where) };
  }

  test('ends with 4 before the throwaway database starts or any migration runs, listing every problem', async () => {
    const outcome = await badFile({ 'migrations/002.sql': 'SELECT 1;', ...BAD_FILE });

    expect(outcome).toEqual({
      exitCode: 4,
      stdout: '',
      stderr: linesOf(
        '✗ bfloo/accepted-dangers.yaml has 2 problems',
        '',
        '  1  bfloo/accepted-dangers.yaml:2:5  dangers[0].reason',
        '     Every danger says why it is safe, under reason.',
        '     Fix:',
        '     │ reason: <why it is safe>',
        '',
        '  2  bfloo/accepted-dangers.yaml:6:11  dangers[1].code',
        "     'index-added' is a note, not a danger: only dangers are accepted.",
        '',
        '  Next: put them right in bfloo/accepted-dangers.yaml.',
        `  See every option: ${ACCEPTED_DANGERS_DOCS}`
      ),
      docker: [],
      ran: false
    });
  });

  test('says them as problems of the kind invalid_acceptances with --json, at the same exit code', async () => {
    const outcome = await badFile({ 'migrations/002.sql': 'SELECT 1;', ...BAD_FILE }, ['--json']);

    expect(outcome).toMatchObject({ exitCode: 4, stderr: '', docker: [], ran: false });
    expect(JSON.parse(outcome.stdout)).toEqual({
      problems: [
        {
          kind: 'invalid_acceptances',
          file: 'bfloo/accepted-dangers.yaml',
          line: 2,
          column: 5,
          path: 'dangers[0].reason',
          message: 'Every danger says why it is safe, under reason.',
          fix: ['reason: <why it is safe>']
        },
        {
          kind: 'invalid_acceptances',
          file: 'bfloo/accepted-dangers.yaml',
          line: 6,
          column: 11,
          path: 'dangers[1].code',
          message: "'index-added' is a note, not a danger: only dangers are accepted."
        }
      ]
    });
  });

  test('writes the comment of a review that could not run, and no record (as of 2026-11-30)', async () => {
    const out = tempFolder();

    const outcome = await badFile({ 'migrations/002.sql': 'SELECT 1;', ...BAD_FILE }, [
      '--comment',
      join(out, 'comment.md'),
      '--record',
      join(out, 'record.json')
    ]);

    expect(outcome.exitCode).toBe(4);
    expect(readFileSync(join(out, 'comment.md'), 'utf8')).toContain(
      '**Could not review:** `bfloo/accepted-dangers.yaml` has 2 problems at the head commit, `'
    );
    expect(existsSync(join(out, 'record.json'))).toBe(false);
  });

  test('says in that comment the database --db named and the project’s folder, not the one it ran in', async () => {
    const out = tempFolder();

    const outcome = await badFile(
      {
        'migrations/002.sql': 'SELECT 1;',
        'apps/api/src/.keep': '',
        'apps/api/bfloo/config.yaml': SOUND,
        'apps/api/bfloo/accepted-dangers.yaml': BAD_TEXT
      },
      [
        '--db',
        'main',
        '--head-branch',
        'step-2',
        '--base-branch',
        'main',
        '--comment',
        join(out, 'comment.md')
      ],
      'apps/api/src'
    );

    expect(outcome.exitCode).toBe(4);
    expect(readFileSync(join(out, 'comment.md'), 'utf8')).toContain(
      ' Compared `step-2` with `main` for the database `main` in `apps/api`\n'
    );
  });

  test('says a file that is not even YAML as the one problem it is, nothing else read', async () => {
    const outcome = await badFile({
      'migrations/002.sql': 'SELECT 1;',
      'bfloo/accepted-dangers.yaml': 'dangers: [\n'
    });

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stderr).toStartWith('✗ bfloo/accepted-dangers.yaml has 1 problem\n');
    expect(outcome.docker).toEqual([]);
  });

  test('reads the file of the project the review runs in, shown from where it runs', async () => {
    const files = { 'migrations/002.sql': 'SELECT 1;', 'apps/api/src/.keep': '' };
    const inApi = {
      'apps/api/bfloo/config.yaml': SOUND,
      'apps/api/bfloo/accepted-dangers.yaml': BAD_TEXT
    };

    const fromProject = await badFile({ ...files, ...inApi }, [], 'apps/api');
    const fromBelow = await badFile({ ...files, ...inApi }, [], 'apps/api/src');

    expect(fromProject.stderr).toStartWith('✗ bfloo/accepted-dangers.yaml has 2 problems\n');
    expect(fromBelow.stderr).toStartWith('✗ ../bfloo/accepted-dangers.yaml has 2 problems\n');
    expect(fromBelow.docker).toEqual([]);
  });

  test('takes the file of the project whose config it read, not one in the repository’s root', async () => {
    const outcome = await badFile(
      {
        'migrations/002.sql': 'SELECT 1;',
        'bfloo/accepted-dangers.yaml': BAD_TEXT,
        'apps/api/bfloo/config.yaml': SOUND,
        'apps/api/bfloo/accepted-dangers.yaml': 'dangers: []\n'
      },
      [],
      'apps/api'
    );

    // The project's own file is sound, so the run goes on to start a database: the fake docker
    // is asked, and refuses
    expect(outcome.stderr).not.toContain('accepted-dangers');
    expect(outcome.docker.length).toBeGreaterThan(0);
  });

  test('takes the file of the config’s folder, not one in a nearer bfloo folder with no config', async () => {
    const outcome = await badFile(
      {
        'migrations/002.sql': 'SELECT 1;',
        'bfloo/accepted-dangers.yaml': 'dangers: []\n',
        'apps/api/bfloo/accepted-dangers.yaml': BAD_TEXT
      },
      [],
      'apps/api'
    );

    // The config is the root's, so its sound file is the one read and the bad one nearer to where
    // the review runs is not: the run goes on to start a database, and the fake docker refuses
    expect(outcome.stderr).not.toContain('accepted-dangers');
    expect(outcome.docker.length).toBeGreaterThan(0);
  });

  test('does not read a bad file that is in the working folder but not committed', async () => {
    const repo = repoWith({ 'migrations/001.sql': USERS }, { 'migrations/002.sql': 'SELECT 1;' });
    writeFiles(repo, BAD_FILE);
    const docker = fakeDocker('exit 1');
    const shell = { ...gitEnvironment(), PATH: `${docker.folder}:${gitEnvironment().PATH}` };

    const outcome = await review(argsOf(), repo, shell);

    expect(outcome.stderr).not.toContain('accepted-dangers');
    expect(docker.calls().length).toBeGreaterThan(0);
  });

  test('says nothing of the file when there is none: the run goes on to its database', async () => {
    const outcome = await badFile({ 'migrations/002.sql': 'SELECT 1;' });

    expect(outcome.stderr).not.toContain('accepted-dangers');
    expect(outcome.docker.length).toBeGreaterThan(0);
  });
});

describe('bfloo review, --db', () => {
  // A review that ends at once: the options or the config are wrong, so no database is asked for
  async function refusedAtOnce(args: string[], files: Files = {}) {
    const repo = repoWith(
      { 'migrations/001.sql': USERS, ...files },
      { 'migrations/002.sql': 'SELECT 1;' }
    );
    const docker = fakeDocker('exit 1');
    const shell = { ...gitEnvironment(), PATH: `${docker.folder}:${gitEnvironment().PATH}` };

    const outcome = await review(argsOf(...args), repo, shell);

    return { ...outcome, docker: docker.calls() };
  }

  test('refuses a name that breaks the config’s rule, with exit code 2 and the rule', async () => {
    expect(await refusedAtOnce(['--db', 'Analytics'])).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: linesOf(
        "✗ --db 'Analytics' isn't a name bfloo takes",
        '',
        "  rule   A name is lowercase letters, digits, '-' and '_', starting with a letter.",
        '',
        '  Next: bfloo review --help lists every option.'
      ),
      docker: []
    });
  });

  test('refuses an empty name as an option that needs one, and says it as JSON too', async () => {
    const text = await refusedAtOnce(['--db', '']);
    const json = await refusedAtOnce(['--db', '', '--json']);

    expect(text).toMatchObject({ exitCode: 2, docker: [] });
    expect(text.stderr).toStartWith('✗ --db needs a name\n');
    expect(JSON.parse(json.stdout)).toEqual({
      problems: [{ kind: 'invalid_option', message: '--db needs a name.' }]
    });
  });

  test('refuses a database the config does not have, with the nearest, with exit code 2', async () => {
    expect(
      await refusedAtOnce(['--db', 'analitics'], { 'bfloo/config.yaml': REVIEW_CONFIG })
    ).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: linesOf(
        "✗ bfloo/config.yaml has no database 'analitics'. Did you mean analytics?",
        '',
        '  Next: bfloo env lists every database and what it reads.'
      ),
      docker: []
    });
  });

  test('says it as an unknown_database problem with --json', async () => {
    const outcome = await refusedAtOnce(['--db', 'analitics', '--json'], {
      'bfloo/config.yaml': REVIEW_CONFIG
    });

    expect(outcome.exitCode).toBe(2);
    expect(JSON.parse(outcome.stdout)).toEqual({
      problems: [
        {
          kind: 'unknown_database',
          message: "bfloo/config.yaml has no database 'analitics'. Did you mean analytics?"
        }
      ]
    });
  });

  test('lists the databases there are for a name none is near to', async () => {
    const outcome = await refusedAtOnce(['--db', 'warehouse'], {
      'bfloo/config.yaml': REVIEW_CONFIG
    });

    expect(outcome.exitCode).toBe(2);
    expect(outcome.stderr).toContain('databases   main and analytics');
  });

  test('refuses a name the config does not have even when no other database is near it', async () => {
    const outcome = await refusedAtOnce(['--db', 'warehouse']);

    expect(outcome.exitCode).toBe(2);
    expect(outcome.docker).toEqual([]);
  });

  test('lists --db in the help of the command, as the manual does', async () => {
    const outcome = await run(['review', '--help'], COMMANDS, { cwd: tempFolder(), shell: {} });

    expect(render(outcome.stdout, 0)).toContain('--db <name>');
    expect(render(outcome.stdout, 0)).toContain(
      'The database this run checks, by its name in the config'
    );
  });
});

describe('bfloo review, --engine-version and the config’s version', () => {
  // A review of a repository with these files, with a docker that fails, so a review that goes on
  // to start its database ends there and one that is a wrong call ends before it
  async function reviewed(
    args: string[],
    files: Files = {},
    extraShell: Record<string, string> = {}
  ) {
    const repo = repoWith(
      { 'migrations/001.sql': USERS, ...files },
      { 'migrations/002.sql': 'SELECT 1;' }
    );
    const docker = fakeDocker('exit 1');
    const shell = {
      ...gitEnvironment(),
      PATH: `${docker.folder}:${gitEnvironment().PATH}`,
      ...extraShell
    };

    const outcome = await review(argsOf(...args), repo, shell);

    return { ...outcome, docker: docker.calls() };
  }

  test('refuses a major outside 15 to 18, echoed as typed, with exit code 2 and nothing started', async () => {
    expect(await reviewed(['--engine-version', '19'])).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: linesOf(
        "✗ --engine-version must be a PostgreSQL major from 15 to 18, not '19'",
        '',
        '  Next: bfloo review --help lists every option.'
      ),
      docker: []
    });
  });

  test.each(['14', '17.4', 'x', ''])(
    'refuses %p in the same sentence, as JSON too',
    async (value) => {
      const text = await reviewed(['--engine-version', value]);
      const json = await reviewed(['--engine-version', value, '--json']);

      expect(text.exitCode).toBe(2);
      expect(text.stderr).toStartWith(
        `✗ --engine-version must be a PostgreSQL major from 15 to 18, not '${value}'\n`
      );
      expect(JSON.parse(json.stdout)).toEqual({
        problems: [
          {
            kind: 'invalid_option',
            message: `--engine-version must be a PostgreSQL major from 15 to 18, not '${value}'.`
          }
        ]
      });
      expect(text.docker).toEqual([]);
    }
  );

  test('takes a major from 15 to 18 and goes on to start its database', async () => {
    const outcome = await reviewed(['--engine-version', '17']);

    expect(outcome.exitCode).toBe(4);
    expect(outcome.docker.length).toBeGreaterThan(0);
  });

  test('refuses databases that name different majors, naming each with both ways out, before anything runs', async () => {
    expect(await reviewed([], { 'bfloo/config.yaml': configOf(16, 17) })).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: linesOf(
        '✗ bfloo/config.yaml names different PostgreSQL versions for the databases a review replays on one throwaway database',
        '',
        '  main        PostgreSQL 16',
        '  analytics   PostgreSQL 17',
        '',
        '  Next: replay one database with --db <name>, or say the version with --engine-version.',
        `  See every config option: ${MANUAL_FOLDER}config.md`
      ),
      docker: []
    });
  });

  test('says the disagreement as one message with --json', async () => {
    const outcome = await reviewed(['--json'], { 'bfloo/config.yaml': configOf(16, 17) });

    expect(outcome.exitCode).toBe(2);
    expect(JSON.parse(outcome.stdout)).toEqual({
      problems: [
        {
          kind: 'invalid_option',
          message: `bfloo/config.yaml names different PostgreSQL versions for the databases a review replays on one throwaway database (main 16, analytics 17). Next: replay one database with --db <name>, or say the version with --engine-version. See every config option: ${MANUAL_FOLDER}config.md`
        }
      ]
    });
  });

  test.each<{ way: string; args: string[] }>([
    { way: '--db names one of the databases', args: ['--db', 'main'] },
    { way: '--engine-version says the version', args: ['--engine-version', '18'] }
  ])('goes on where $way', async ({ args }) => {
    const outcome = await reviewed(args, { 'bfloo/config.yaml': configOf(16, 17) });

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stderr).not.toContain('different PostgreSQL versions');
    expect(outcome.docker.length).toBeGreaterThan(0);
  });

  test('lets a database without the key have no say, and starts the image of the key’s major', async () => {
    const outcome = await reviewed([], { 'bfloo/config.yaml': configOf(undefined, 17) });

    expect(outcome.exitCode).toBe(4);
    expect(outcome.docker.join('\n')).toContain('postgres:17-alpine@sha256:');
  });

  test('starts the image of the default major when nothing says one', async () => {
    const outcome = await reviewed([], { 'bfloo/config.yaml': configOf() });

    expect(outcome.docker.join('\n')).toContain('postgres:16-alpine@sha256:');
  });

  test('starts the image of the option’s major, before a config that says another', async () => {
    const outcome = await reviewed(['--engine-version', '15'], {
      'bfloo/config.yaml': configOf(17, 17)
    });

    expect(outcome.docker.join('\n')).toContain('postgres:15-alpine@sha256:');
  });

  test('ends a config with a key it cannot use with exit code 4, naming the problem, and starts nothing', async () => {
    const outcome = await reviewed([], { 'bfloo/config.yaml': configOf(19) });

    expect(outcome).toMatchObject({ exitCode: 4, stdout: '', docker: [] });
    expect(outcome.stderr).toStartWith('✗ bfloo/config.yaml has 1 problem\n');
    expect(outcome.stderr).toContain(
      "bfloo/config.yaml:4:14  databases.main.version\n     version must be a PostgreSQL major from 15 to 18, not '19'."
    );
    expect(outcome.stderr).toContain('Next: put it right in bfloo/config.yaml.');
    expect(outcome.stderr).toContain(`See every config option: ${MANUAL_FOLDER}config.md`);
  });

  test('ends a config that is not YAML with exit code 4, naming the problem, and starts nothing', async () => {
    const outcome = await reviewed([], { 'bfloo/config.yaml': 'databases: [unclosed\n' });

    expect(outcome).toMatchObject({ exitCode: 4, stdout: '', docker: [] });
    expect(outcome.stderr).toStartWith('✗ bfloo/config.yaml has 1 problem\n');
    expect(outcome.stderr).toContain('bfloo/config.yaml:2:1');
    expect(outcome.stderr).toContain(`See every config option: ${MANUAL_FOLDER}config.md`);
  });

  test('ends a config with problems with exit code 4 whatever the options say', async () => {
    const outcome = await reviewed(['--engine-version', '17', '--db', 'main'], {
      'bfloo/config.yaml': configOf(19)
    });

    expect(outcome).toMatchObject({ exitCode: 4, stdout: '', docker: [] });
    expect(outcome.stderr).toStartWith('✗ bfloo/config.yaml has 1 problem\n');
  });

  test('says the problems of a config it cannot use as the same --json problems, with exit code 4', async () => {
    const outcome = await reviewed(['--json'], { 'bfloo/config.yaml': configOf(19) });
    const document: unknown = JSON.parse(outcome.stdout);

    expect(outcome).toMatchObject({ exitCode: 4, stderr: '', docker: [] });
    expect(document).toMatchObject({
      problems: [{ kind: 'config', file: 'bfloo/config.yaml', path: 'databases.main.version' }]
    });
  });

  test('replays with a config that says no version, and starts the default image', async () => {
    const outcome = await reviewed([]);

    expect(outcome.exitCode).toBe(4);
    expect(outcome.docker.join('\n')).toContain('postgres:16-alpine@sha256:');
  });

  test('lists --engine-version in the help of the command, as the manual does', async () => {
    const outcome = await run(['review', '--help'], COMMANDS, { cwd: tempFolder(), shell: {} });

    expect(render(outcome.stdout, 0)).toContain('--engine-version <major>');
  });
});

// The config of a project with two databases, `main` and `analytics`, each with the `image` given
// (left out for none), in one environment
function imagesConfigOf(main?: string, analytics?: string): string {
  const keyed = (name: string, image: string | undefined) =>
    image === undefined
      ? [`  ${name}: { schemas: [public] }`]
      : [`  ${name}:`, '    schemas: [public]', `    image: ${image}`];
  return [
    'databases:',
    ...keyed('main', main),
    ...keyed('analytics', analytics),
    'environments:',
    '  production:',
    '    connections:',
    '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
    '      analytics: { url: { env: ANALYTICS_DATABASE_URL } }',
    ''
  ].join('\n');
}

describe('bfloo review, --engine-image and the config’s image', () => {
  // The image of Supabase's platform and a plain one, for the examples
  const SUPABASE = 'supabase/postgres:17.12.0.002';
  const ALPINE = 'postgres:17-alpine';

  // A review of a repository with these files, with a docker that fails and records what it is
  // asked, so the image a run starts is read from the `run` call, and a wrong call ends before it
  async function reviewed(args: string[], config: string) {
    const repo = repoWith(
      { 'migrations/001.sql': USERS, 'bfloo/config.yaml': config },
      { 'migrations/002.sql': 'SELECT 1;' }
    );
    const docker = fakeDocker('exit 1');
    const shell = { ...gitEnvironment(), PATH: `${docker.folder}:${gitEnvironment().PATH}` };

    const outcome = await review(argsOf(...args), repo, shell);

    return { ...outcome, docker: docker.calls() };
  }

  test('starts the image the one database that names it gives, and no pinned image', async () => {
    const outcome = await reviewed([], imagesConfigOf(SUPABASE));

    expect(outcome.exitCode).toBe(4);
    expect(outcome.docker.join('\n')).toContain(SUPABASE);
    expect(outcome.docker.join('\n')).not.toContain('postgres:16-alpine@sha256:');
  });

  test('starts the image the databases that agree name, one having no key', async () => {
    const outcome = await reviewed([], imagesConfigOf(SUPABASE, undefined));

    expect(outcome.docker.join('\n')).toContain(SUPABASE);
  });

  test('starts the pinned image of the major when no database names an image', async () => {
    const outcome = await reviewed([], imagesConfigOf());

    expect(outcome.docker.join('\n')).toContain('postgres:16-alpine@sha256:');
  });

  test('starts the image --engine-image names, before the config’s', async () => {
    const outcome = await reviewed(['--engine-image', ALPINE], imagesConfigOf(SUPABASE));

    expect(outcome.docker.join('\n')).toContain(ALPINE);
    expect(outcome.docker.join('\n')).not.toContain(SUPABASE);
  });

  test('refuses databases that name different images, naming each with both ways out, before anything runs', async () => {
    expect(await reviewed([], imagesConfigOf(SUPABASE, ALPINE))).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: linesOf(
        '✗ bfloo/config.yaml names different images for the databases a review replays on one throwaway database',
        '',
        `  main        ${SUPABASE}`,
        `  analytics   ${ALPINE}`,
        '',
        '  Next: replay one database with --db <name>, or say the image with --engine-image.',
        `  See every config option: ${MANUAL_FOLDER}config.md`
      ),
      docker: []
    });
  });

  test('says the disagreement as one message with --json', async () => {
    const outcome = await reviewed(['--json'], imagesConfigOf(SUPABASE, ALPINE));

    expect(outcome.exitCode).toBe(2);
    expect(JSON.parse(outcome.stdout)).toEqual({
      problems: [
        {
          kind: 'invalid_option',
          message: `bfloo/config.yaml names different images for the databases a review replays on one throwaway database (main ${SUPABASE}, analytics ${ALPINE}). Next: replay one database with --db <name>, or say the image with --engine-image. See every config option: ${MANUAL_FOLDER}config.md`
        }
      ]
    });
  });

  test('goes on with the image of the database --db names, whatever another says', async () => {
    const outcome = await reviewed(['--db', 'analytics'], imagesConfigOf(SUPABASE, ALPINE));

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stderr).not.toContain('different images');
    expect(outcome.docker.join('\n')).toContain(ALPINE);
    expect(outcome.docker.join('\n')).not.toContain(SUPABASE);
  });

  test('goes on where --engine-image says the image, the keys disagreeing', async () => {
    const outcome = await reviewed(
      ['--engine-image', 'postgres:18'],
      imagesConfigOf(SUPABASE, ALPINE)
    );

    expect(outcome.exitCode).toBe(4);
    expect(outcome.docker.join('\n')).toContain('postgres:18');
  });

  test('refuses an image written with a space, naming the key, and starts nothing', async () => {
    const outcome = await reviewed([], imagesConfigOf('"postgres 17"'));

    expect(outcome).toMatchObject({ exitCode: 4, stdout: '', docker: [] });
    expect(outcome.stderr).toContain(
      "image must be the name of a Docker image, as text with no spaces and no leading dash, not 'postgres 17'."
    );
    expect(outcome.stderr).toContain(`See every config option: ${MANUAL_FOLDER}config.md`);
  });
});

// The config of a project whose databases list these schemas, each by name (`main` and, when its
// list is given, `analytics`), in one environment
function schemasConfigOf(main: string, analytics?: string): string {
  return [
    'databases:',
    `  main: { schemas: [${main}] }`,
    ...(analytics === undefined ? [] : [`  analytics: { schemas: [${analytics}] }`]),
    'environments:',
    '  production:',
    '    connections:',
    '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
    ...(analytics === undefined
      ? []
      : ['      analytics: { url: { env: ANALYTICS_DATABASE_URL } }']),
    ''
  ].join('\n');
}

// A pull request that adds `posts` to the `public` schema, in a project with this config
function addingATableWith(config: string): string {
  return repoWith(
    { 'migrations/001.sql': USERS, 'bfloo/config.yaml': config },
    { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
  );
}

describePostgres("the run's server", () => {
  describe('bfloo review, the schemas it compares', () => {
    test('compares the schemas the config lists, and records which it compared and which it did not', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA auth; CREATE SCHEMA vault; CREATE SCHEMA unused');
      const repo = addingATableWith(schemasConfigOf('public'));

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).schemas).toEqual({
        compared: ['public'],
        not_compared: ['auth', 'unused', 'vault'],
        not_found: [],
        removed: []
      });
    });

    test('keeps the config’s order for the schemas compared, and counts a schema the head makes', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        {
          'migrations/001.sql': USERS,
          'bfloo/config.yaml': schemasConfigOf('app, public')
        },
        { 'migrations/002.sql': 'CREATE SCHEMA app; CREATE TABLE app.posts (id integer);' }
      );

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).schemas).toEqual({
        compared: ['app', 'public'],
        not_compared: [],
        not_found: [],
        removed: []
      });
      expect(JSON.parse(outcome.stdout).changes).toMatchObject([
        { type: 'table-added', table: { namespace: 'app', name: 'posts' } }
      ]);
    });

    test('reads nothing of a schema it does not compare: a platform’s tables are no change and no finding', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY)');
      const repo = addingATableWith(schemasConfigOf('public'));

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));
      const record = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(0);
      expect(record.changes).toMatchObject([{ type: 'table-added', table: { name: 'posts' } }]);
      expect(record.left_out.map((item: { name: string }) => item.name)).not.toContain('users');
      expect(record.schemas.not_compared).toEqual(['auth']);
    });

    test('says the tables a database holds in the schemas compared, every one and by schema and name', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE public.profiles (id integer);
        CREATE TABLE public.orders (id integer);
        CREATE SCHEMA auth;
        CREATE TABLE auth.users (id integer)`);
      const repo = addingATableWith(schemasConfigOf('public'));

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain(
        '  holds      2 tables in the schemas compared: public.orders, public.profiles\n'
      );
      expect(outcome.stderr).not.toContain('auth.users');
    });

    test('refuses lists that name different schemas, naming each database and its list, exit code 2', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public', 'app'));

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo/config.yaml lists different schemas for the databases a review replays on one throwaway database',
          '',
          '  main        public',
          '  analytics   app',
          '',
          '  Next: replay one database with --db <name>.',
          `  See every config option: ${MANUAL_FOLDER}config.md`
        )
      });
    });

    test('says the lists that differ as one invalid_option message with --json', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public', 'app'));

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(2);
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'invalid_option',
            message: `bfloo/config.yaml lists different schemas for the databases a review replays on one throwaway database (main: public; analytics: app). Next: replay one database with --db <name>. See every config option: ${MANUAL_FOLDER}config.md`
          }
        ]
      });
    });

    test('takes lists that name the same schemas in another order as one', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public, app', 'app, public'));

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(JSON.parse(outcome.stdout).schemas).toMatchObject({
        compared: ['public'],
        not_found: ['app']
      });
    });

    test('replays the one database --db names, whatever the other lists', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public', 'app'));

      const outcome = await review(argsOf('--db', 'main', '--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout)).toMatchObject({
        database: 'main',
        schemas: { compared: ['public'] }
      });
    });

    test('refuses a run in which none of the schemas listed exists, after the migrations ran, exit code 4', async () => {
      const { connection, sql } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('pubic, ap'));

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          "✗ bfloo review could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'ap'",
          '',
          '  migrations   ran at both commits',
          '',
          '  Next: check the names of the schemas in bfloo/config.yaml, then run it again.',
          `  See every config option: ${MANUAL_FOLDER}config.md`
        )
      });

      // The migrations did run: the throwaway database holds their tables
      const tables = await sql.query('SELECT 1 FROM pg_tables WHERE tablename = $1', ['posts']);

      expect(tables.rows).toHaveLength(1);
    });

    test('refuses a command that made nothing, with none of the schemas listed there, as that: exit code 4', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('app'));

      const outcome = await review(argsWith('true'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain(
        "✗ bfloo review could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'app'"
      );
      expect(outcome.stderr).not.toContain('made no tables');
    });

    // A pull request whose migrations folder is empty at the base and whose head adds this one
    // migration, in a project whose config lists these schemas: a first migration
    function firstMigration(sql: string, listed: string): string {
      return repoWith(
        { 'migrations/.gitkeep': '', 'bfloo/config.yaml': schemasConfigOf(listed) },
        { 'migrations/001.sql': sql }
      );
    }

    // The enum type a first migration of types makes
    const STATUS_TYPE = "CREATE TYPE app.status AS ENUM ('open', 'done');";

    test('reviews a first migration that makes only an enum type in a listed schema', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA app');
      const repo = firstMigration(STATUS_TYPE, 'app');

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo review · passed · no destructive or risky steps found in what was checked',
          '',
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          '  from where main branched off main~1',
          '',
          '  Schemas',
          '    ✓ compared (1)       app   (bfloo/config.yaml)',
          '    – not compared (1)   public',
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  + type app.status   added with open, done',
          '',
          `  Replayed on PostgreSQL ${MASKED_VERSION} (BFLOO_REPLAY_DATABASE_URL).`,
          '',
          '  Checked: tables, columns, constraints, indexes and enum types.',
          `  ${NOT_CHECKED_LINE}`
        ),
        stderr: ''
      });
    });

    test('reviews a first migration of an enum type in public as it reviews any change', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        { 'migrations/.gitkeep': '' },
        { 'migrations/001.sql': "CREATE TYPE status AS ENUM ('open', 'done');" }
      );

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo review · passed · no destructive or risky steps found in what was checked',
          '',
          ...directionOf(repo),
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  + type status   added with open, done',
          '',
          ...FOOTER_LINES
        ),
        stderr: ''
      });
    });

    test('says that review with --json as an added enum type, with the schema compared', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA app');
      const repo = firstMigration(STATUS_TYPE, 'app');

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout)).toMatchObject({
        schemas: { compared: ['app'] },
        changes: [{ type: 'enum-added' }]
      });
    });

    test('reviews a first migration that makes only a listed schema, with no change listed', async () => {
      const { connection } = await freshDatabase();
      const repo = firstMigration('CREATE SCHEMA app;', 'app');

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo review · passed · no changes found in what was checked',
          '',
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          '  from where main branched off main~1',
          '',
          '  Schemas',
          '    ✓ compared (1)       app   (bfloo/config.yaml)',
          '    – not compared (1)   public',
          '',
          '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          `  Replayed on PostgreSQL ${MASKED_VERSION} (BFLOO_REPLAY_DATABASE_URL).`,
          '',
          '  Checked: tables, columns, constraints, indexes and enum types.',
          `  ${NOT_CHECKED_LINE}`
        ),
        stderr: ''
      });
    });

    test('reviews a first migration that makes only the tool’s own table, when the config lists its schema', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA app');
      const repo = firstMigration(
        'CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations (id int);',
        'app, drizzle'
      );

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain('0 changes');
      expect(outcome.stdout).toContain(
        "Not compared: drizzle.__drizzle_migrations (Drizzle's own table)"
      );
    });

    test('refuses a first migration that makes only a schema the config does not list, naming it', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA app');
      const repo = firstMigration('CREATE SCHEMA drizzle;', 'app');

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo review could not be made: the migrate command made no tables',
          '',
          `  command   ${MIGRATE}`,
          `  commits   main~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}`,
          '  ended     exit code 0 at both',
          '  made      schema drizzle, which the config does not list',
          '',
          '  Next: the command ran, but made nothing in the schemas the config lists (app). Check that it found your migrations. If they make things in drizzle, list it under schemas in bfloo/config.yaml.',
          `  See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`
        )
      });
    });

    test('says that refusal as a replay_failed problem with --json, with the made field', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA app');
      const repo = firstMigration('CREATE SCHEMA drizzle;', 'app');

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'replay_failed',
            message: `bfloo review could not be made: the migrate command made no tables. command: ${MIGRATE}. commits: main~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}. ended: exit code 0 at both. made: schema drizzle, which the config does not list. The command ran, but made nothing in the schemas the config lists (app). Check that it found your migrations. If they make things in drizzle, list it under schemas in bfloo/config.yaml. See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`
          }
        ]
      });
    });

    test('says that refusal in the comment of a review that could not run, with the made line', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA app');
      const out = tempFolder();
      const repo = firstMigration('CREATE SCHEMA drizzle;', 'app');

      await review(argsOf('--comment', join(out, 'comment.md')), repo, shellOf(connection));

      expect(readFileSync(join(out, 'comment.md'), 'utf8')).toBe(
        [
          '<!-- bfloo:review -->',
          bannerOf('not-run', 'bfloo review could not run'),
          '',
          '**Could not review:** the migrate command made no tables.',
          '',
          comparedOf(`\`${shortOf(repo, 'main')}\``, `\`${shortOf(repo, 'main~1')}\``),
          '',
          `- Command: \`${MIGRATE}\``,
          `- Commits: main\\~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}`,
          '- Ended: exit code 0 at both',
          '- Made: schema `drizzle`, which the config does not list',
          '',
          '**Next:** the command ran, but made nothing in the schemas the config lists (`app`). Check that it found your migrations. If they make things in `drizzle`, list it under `schemas` in `bfloo/config.yaml`.',
          `See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`,
          ''
        ].join('\n')
      );
    });

    test('does not count a listed schema the database had already: today’s refusal, word for word', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA app');
      const repo = firstMigration('CREATE SCHEMA IF NOT EXISTS app;', 'app');

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo review could not be made: the migrate command made no tables',
          '',
          `  command   ${MIGRATE}`,
          `  commits   main~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}`,
          '  ended     exit code 0 at both',
          '',
          '  Next: check that the command runs your migrations on the database in DATABASE_URL.',
          `  See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`
        )
      });
    });

    test('says that refusal as a config problem with --json, in the form the gate says it', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('pubic'));

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'config',
            message: `bfloo review could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic'. migrations: ran at both commits. Check the names of the schemas in bfloo/config.yaml, then run it again. See every config option: ${MANUAL_FOLDER}config.md`
          }
        ]
      });
    });

    test('writes the comment of a review that could not run, and no record, when none of the schemas listed exists', async () => {
      const { connection } = await freshDatabase();
      const out = tempFolder();
      const repo = addingATableWith(schemasConfigOf('pubic'));

      const outcome = await review(
        argsOf(
          '--comment',
          join(out, 'comment.md'),
          '--summary',
          join(out, 'summary.md'),
          '--record',
          join(out, 'record.json')
        ),
        repo,
        shellOf(connection)
      );

      expect(outcome.exitCode).toBe(4);
      expect(readFileSync(join(out, 'comment.md'), 'utf8')).toBe(
        [
          '<!-- bfloo:review -->',
          bannerOf('not-run', 'bfloo review could not run'),
          '',
          "**Could not review:** none of the schemas `bfloo/config.yaml` lists is in the databases: '`pubic`'.",
          '',
          comparedOf(`\`${shortOf(repo, 'main')}\``, `\`${shortOf(repo, 'main~1')}\``),
          '',
          '- Migrations: ran at both commits',
          '',
          '**Next:** check the names of the schemas in `bfloo/config.yaml`, then run it again.',
          `See every config option: ${MANUAL_FOLDER}config.md`,
          ''
        ].join('\n')
      );
      expect(readFileSync(join(out, 'summary.md'), 'utf8')).toBe(
        readFileSync(join(out, 'comment.md'), 'utf8')
      );
      expect(existsSync(join(out, 'record.json'))).toBe(false);
    });

    test('starts the error with a blank line after the checklist, as the other refusals do', async () => {
      const { connection } = await freshDatabase();
      const shown = recordedProgress();

      const outcome = await run(['review', ...argsOf()], COMMANDS, {
        cwd: addingATableWith(schemasConfigOf('pubic')),
        shell: shellOf(connection),
        progress: shown.start
      });

      expect(outcome.exitCode).toBe(4);
      expect(render(outcome.stderr, 0)).toStartWith(
        "\n✗ bfloo review could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic'\n"
      );
    });

    test('compares schemas named with a capital, a quote and a dot and a space, exactly as written', async () => {
      const { connection } = await freshDatabase();
      const repo = repoWith(
        {
          'migrations/001.sql':
            'CREATE SCHEMA "Billing"; CREATE SCHEMA "a""b"; CREATE SCHEMA "my.schema x"; CREATE TABLE "Billing".t (id integer PRIMARY KEY);',
          'bfloo/config.yaml': schemasConfigOf(`"Billing", 'a"b', "my.schema x"`)
        },
        {
          'migrations/002.sql':
            'CREATE TABLE "a""b".t (id integer PRIMARY KEY); CREATE TABLE "my.schema x".t (id integer PRIMARY KEY);'
        }
      );

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).schemas).toEqual({
        compared: ['Billing', 'a"b', 'my.schema x'],
        not_compared: ['public'],
        not_found: [],
        removed: []
      });
    });

    test('names a table of a schema named with a dot and a space, whole, when the database is not empty', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA "my.schema x"; CREATE TABLE "my.schema x".t (id integer)');
      const repo = addingATableWith(schemasConfigOf('"my.schema x"'));

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('my.schema x.t');
    });

    test('does not refuse a run when one listed schema is found and another is not, and says which was not', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public, pubic'));

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).schemas).toEqual({
        compared: ['public'],
        not_compared: [],
        not_found: ['pubic'],
        removed: []
      });
    });

    test('shows the Schemas block under the direction, the schemas compared and the others in two rows', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA auth; CREATE SCHEMA vault');
      const repo = addingATableWith(schemasConfigOf('public'));

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain(
        linesOf(
          ...directionOf(repo).slice(0, 2),
          '',
          '  Schemas',
          '    ✓ compared (1)       public   (bfloo/config.yaml)',
          '    – not compared (2)   auth · vault',
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
        )
      );
    });

    test('marks a listed schema no database has, says it under the block with the link, and passes', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public, pubic'));

      const outcome = await review(argsOf(), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain(
        linesOf(
          '  Schemas',
          '    ✓ compared (2)   public · pubic ⚠ in no database   (bfloo/config.yaml)',
          '',
          "  ⚠ 'pubic' is in bfloo/config.yaml but in none of the databases: check its spelling.",
          `    ${MANUAL_FOLDER}config.md`,
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
        )
      );
      expect(outcome.stdout).toStartWith(
        'bfloo review · passed · no destructive or risky steps found in what was checked'
      );
    });

    test('says a listed schema no database has as not found in what was checked, apart from the one compared', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public, pubic'));
      const comment = join(tempFolder(), 'comment.md');

      await review(argsOf('--comment', comment), repo, shellOf(connection));

      expect(maskedVersion(readFileSync(comment, 'utf8'))).toContain(
        [
          `<summary>What was checked: 1 of 1 schema, on PostgreSQL ${MASKED_VERSION}</summary>`,
          '',
          '#### 1 schema compared',
          '',
          '- `public`',
          '',
          '#### 1 schema not found',
          '',
          '- `pubic`',
          ''
        ].join('\n')
      );
    });

    test('says the box of a listed schema no database has, under the compared line', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public, pubic'));
      const comment = join(tempFolder(), 'comment.md');

      await review(argsOf('--comment', comment), repo, shellOf(connection));

      expect(readFileSync(comment, 'utf8')).toContain(
        [
          '> [!WARNING]',
          '> Schema `pubic` is in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of that name, so nothing was compared for it. Correct the name in the list, or remove it.',
          ''
        ].join('\n')
      );
    });

    test('records a foreign key to a table in a schema not compared, added by the pull request', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY)');
      const repo = repoWith(
        { 'migrations/001.sql': USERS, 'bfloo/config.yaml': schemasConfigOf('public') },
        {
          'migrations/002.sql':
            'CREATE TABLE profiles (id uuid PRIMARY KEY REFERENCES auth.users (id));'
        }
      );

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).references).toEqual([
        {
          target: { schema: 'auth', name: ['users', 'id'] },
          from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
          kind: 'foreign_key',
          added: true
        }
      ]);
      expect(JSON.parse(outcome.stdout).schemas.not_compared).toEqual(['auth']);
    });

    test('records a reference the base already had as not added', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY)');
      const repo = repoWith(
        {
          'migrations/001.sql':
            'CREATE TABLE profiles (id uuid PRIMARY KEY REFERENCES auth.users (id));',
          'bfloo/config.yaml': schemasConfigOf('public')
        },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
      );

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(JSON.parse(outcome.stdout).references).toMatchObject([
        { kind: 'foreign_key', from: { table: 'profiles' }, added: false }
      ]);
    });

    test('records no reference for a pull request that refers to nothing outside the schemas compared', async () => {
      const { connection } = await freshDatabase();
      const repo = addingATableWith(schemasConfigOf('public'));

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));

      expect(JSON.parse(outcome.stdout).references).toEqual([]);
    });
  });
});

// The paths a project on Supabase's platform takes, on a plain image given a hand-made `auth`
// schema and an `extensions` schema, on every PostgreSQL major: the migrations the local spec of
// Supabase's own image replays (supabase.docker.spec.ts), which CI never runs (as of 2026-11-28)
describePostgres(
  "the run's server, a project on a platform's schemas",
  () => {
    test('replays migrations that refer to auth.users, use auth.uid() and add a citext column, and records the references', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(PLATFORM_STAND_IN);
      const repo = repoWith(
        { 'migrations/001.sql': PLATFORM_BASE, 'bfloo/config.yaml': schemasConfigOf('public') },
        { 'migrations/002.sql': PLATFORM_MIGRATION }
      );

      const outcome = await review(argsOf('--json'), repo, shellOf(connection));
      const record = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(0);
      expect(record.changes).toMatchObject([{ type: 'table-added', table: { name: 'profiles' } }]);
      expect(record.schemas).toEqual({
        compared: ['public'],
        not_compared: ['auth', 'extensions'],
        not_found: [],
        removed: []
      });
      expect(record.references).toEqual(PLATFORM_REFERENCES);
    });
  },
  { versions: 'every' }
);
