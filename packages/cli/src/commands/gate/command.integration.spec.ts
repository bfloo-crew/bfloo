// `bfloo gate` against the run's PostgreSQL (16, and each of 15 to 18 for the tests that read the
// catalog or name the version), real git repositories with a `bfloo/config.yaml`
// in them, and a small migrator standing in for the team's tool: a deploy that passes, drift that
// blocks, a danger that blocks and that `--accept-danger` lets through (drift never), the problems
// with their exit codes, `--json` and `--record`, a target that is only read (its catalog
// unchanged, a role with read rights alone able to run the gate), what its commands are given (the
// small environment, `--pass-env`, the address, bfloo's own docker with the whole shell) and what a
// command that fails says it had, the rows it counts of the target for the findings a count
// settles (in the `--json` record, never changing the outcome or the exit code) and the addresses
// kept out of everything printed

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Client } from 'pg';

import { type HeldLock, takeLock } from '@bfloo/database/connection/lock';
import { closedPort, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment,
  runProcess,
  tempFolder,
  TEST_ROLE_PREFIX,
  type TestDatabase,
  testRole
} from '@bfloo/test-harness';

import { ACCEPTED_DANGERS_DOCS } from '../../acceptance/constants.ts';
import { MANUAL_FOLDER } from '../../manual/folder.ts';
import { render } from '../../output/terminal.ts';
import { REPLAY_LOCK_KEY } from '../../pipeline/constants.ts';
import { run } from '../../program/run.ts';
import { fakeDocker } from '../../test/docker.fixtures.ts';
import { FINDINGS_DOCS, NOT_CHECKED_LINE } from '../../test/manual.fixtures.ts';
import { recordedProgress } from '../../test/progress.fixtures.ts';
import { MASKED_VERSION, maskedVersion, versionOf } from '../../test/server-version.fixtures.ts';
import { VERSION } from '../../version/version.ts';
import { COMMANDS } from '../registry.ts';

// The rule above and below the entries to paste, as a pipe shows it: 30 columns, two spaces in
const RULE = `  ${'─'.repeat(30)}`;

// The test migrator's file, by its absolute path
const MIGRATOR = join(import.meta.dirname, '../../test/migrator.fixtures.ts');

// The command that runs the test migrator, with the bun that runs the tests
const MIGRATE = `"${process.execPath}" "${MIGRATOR}"`;

// What the text's footer says first, after a blank line, in groups a blank line apart (as of
// 2026-11-28): which PostgreSQL it ran on (masked), the tables left out (every run here leaves out
// the migration tool's table the test migrator keeps), then what was checked and what was not, in
// every report that was made (as of 2026-11-23)
const FOOTER_LINES = [
  `  Replayed on PostgreSQL ${MASKED_VERSION}.`,
  '',
  "  Not compared: schema_migrations (a migration tool's own table)",
  '',
  '  Checked: tables, columns, constraints, indexes and enum types.',
  `  ${NOT_CHECKED_LINE}`
];

// The Schemas block of a gate on a project that lists `public` and whose databases hold no other
// schema, after a blank line (as of 2026-11-28)
const SCHEMAS_LINES = ['', '  Schemas', '    ✓ compared (1)   public   (bfloo/config.yaml)'];

// The first migration of the projects below: users with an id and an email
const USERS = 'CREATE TABLE users (id integer PRIMARY KEY, email text NOT NULL);';

// The project's config: production reaches its one database by a variable, and `both` lists two
const CONFIG = [
  'databases:',
  '  main: { schemas: [public] }',
  '  analytics: { schemas: [public] }',
  'environments:',
  '  production:',
  '    connections:',
  '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
  '  both:',
  '    connections:',
  '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
  '      analytics: { url: { env: ANALYTICS_DATABASE_URL } }',
  ''
].join('\n');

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

// A project's files by path: migrations and the like
type Files = Readonly<Record<string, string>>;

// Writes files into a folder
function writeFiles(folder: string, files: Files): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}

// Writes files into a repository and commits them
function commitFiles(repo: string, files: Files): void {
  writeFiles(repo, files);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'commit');
}

// The address of a test's database, as a person's CI would set it
function urlOf(connection: DatabaseConnection, login?: { user: string; password: string }): string {
  const { user, password, host, port, database } = connection;
  return `postgresql://${login?.user ?? user}:${encodeURIComponent(login?.password ?? password)}@${host}:${port}/${database}`;
}

// A deploy to production: a repository whose `main~1` holds the base files (the deployed commit)
// and `main` the head files laid over them, the throwaway database, and the target, which holds
// what the base's migrations make because the migrator ran them on it, after the SQL a platform
// ran on it first (`platform`), when one is given, and with the encoding each database is made in
// (`encodings`, as of 2026-12-11), the server's own, UTF8, for one left out
async function deploy(
  base: Files,
  head: Files,
  config = CONFIG,
  platform = '',
  encodings: { target?: string; throwaway?: string } = {}
) {
  // 1. The repository, the config committed with the base
  const repo = createRepo();
  commitFiles(repo, { 'bfloo/config.yaml': config, ...base });
  commitFiles(repo, head);

  // 2. The two databases, what the platform made on the target, and the base's migrations run on
  // the target as the team's tool would
  const throwaway = await freshDatabase(
    encodings.throwaway === undefined ? {} : { encoding: encodings.throwaway }
  );
  const target = await freshDatabase(
    encodings.target === undefined ? {} : { encoding: encodings.target }
  );
  if (platform !== '') await target.sql.query(platform);
  const folder = tempFolder();
  writeFiles(folder, base);
  const ran = await runProcess([process.execPath, MIGRATOR], {
    cwd: folder,
    env: { DATABASE_URL: urlOf(target.connection) },
    timeout: 30_000
  });
  if (ran.exitCode !== 0) {
    throw new Error(`The target's migrations failed: ${ran.stderr}`);
  }

  // 3. What a run is given: git's environment and both addresses
  const shell = {
    ...gitEnvironment(),
    BFLOO_REPLAY_DATABASE_URL: urlOf(throwaway.connection),
    PRODUCTION_DATABASE_URL: urlOf(target.connection)
  };
  return { repo, shell, throwaway, target };
}

// A deploy that only adds a table
function addingATable() {
  return deploy(
    { 'migrations/001.sql': USERS },
    { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
  );
}

// A PostgreSQL major other than this one, so a config can name one the target does not run
function otherMajor(major: number): number {
  return major === 18 ? 15 : major + 1;
}

// The project's config with `main` given this major, written over the working folder's (the gate
// reads the config from the folder it runs in, not from a commit)
function keyed(repo: string, major: number): void {
  writeFiles(repo, {
    'bfloo/config.yaml': CONFIG.replace(
      '  main: { schemas: [public] }',
      `  main:\n    schemas: [public]\n    version: ${major}`
    )
  });
}

// The project's config with `main` given this image, written over the working folder's
function imaged(repo: string, image: string): void {
  writeFiles(repo, {
    'bfloo/config.yaml': CONFIG.replace(
      '  main: { schemas: [public] }',
      `  main:\n    schemas: [public]\n    image: ${image}`
    )
  });
}

// A deploy that drops a column
function droppingAColumn() {
  return deploy(
    { 'migrations/001.sql': USERS },
    { 'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;' }
  );
}

// The first migration of the projects whose rows are counted: users, whose nick may be NULL
const NICKED = 'CREATE TABLE users (id integer PRIMARY KEY, email text NOT NULL, nick text);';

// Five users for the target to hold, three of them with no nick
const FIVE_USERS = [
  'INSERT INTO users (id, email, nick) VALUES',
  "(1, 'a@x.test', NULL), (2, 'b@x.test', 'bee'), (3, 'c@x.test', NULL),",
  "(4, 'd@x.test', 'dee'), (5, 'e@x.test', NULL);"
].join(' ');

// A deploy of the SQL given as the head's migration, from a base that makes `NICKED`, to a target
// that holds the five users
async function deployingToFiveUsers(head: string) {
  const deployed = await deploy({ 'migrations/001.sql': NICKED }, { 'migrations/002.sql': head });
  await deployed.target.sql.query(FIVE_USERS);
  return deployed;
}

// What a gate's record holds of what was counted for each finding, in the findings' order: the
// record as a gate's `--json` prints it, or as the file `--record` writes it, read as `stdout`
function countedOf(outcome: { stdout: string }): unknown[] {
  return JSON.parse(outcome.stdout).findings.map((found: { rows: unknown }) => found.rows);
}

// A gate's record as the file `--record` wrote it, in the form `countedOf` reads
function writtenIn(record: string): { stdout: string } {
  return { stdout: readFileSync(record, 'utf8') };
}

// `bfloo gate` with its arguments in a folder, with the shell given, as a person reads its outcome,
// the run's server version masked (`maskedVersion`) so no expected text knows its minor
async function gate(args: string[], cwd: string, shell: Record<string, string>) {
  const outcome = await run(['gate', ...args], COMMANDS, { cwd, shell });
  return {
    exitCode: outcome.exitCode,
    stdout: maskedVersion(render(outcome.stdout, 0)),
    stderr: render(outcome.stderr, 0)
  };
}

// A gate that is refused, with `--record` given: its outcome, and whether the record was written
async function refusedGate(args: string[], cwd: string, shell: Record<string, string>) {
  const record = join(tempFolder(), 'record.json');
  const outcome = await gate([...args, '--record', record], cwd, shell);
  return { ...outcome, wrote: existsSync(record) };
}

// The arguments of a gate of production from `main~1` to `main` by this migrate command, with
// more after them
function argsWith(migrate: string, ...more: string[]): string[] {
  return [
    '--env',
    'production',
    '--deployed',
    'main~1',
    '--head',
    'main',
    '--migrate',
    migrate,
    ...more
  ];
}

// The arguments of a gate of production from `main~1` to `main` by the test migrator, with more
// after them
function argsOf(...more: string[]): string[] {
  return argsWith(MIGRATE, ...more);
}

// The shell of a run given another empty throwaway database, as a replay leaves its own with
// tables, and that database's connection to look for its address in what was printed
async function withEmptyThrowaway(shell: Record<string, string>) {
  const next = await freshDatabase();
  return {
    connection: next.connection,
    shell: { ...shell, BFLOO_REPLAY_DATABASE_URL: urlOf(next.connection) }
  };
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

// What the target's catalog holds that a write would change: its relations, columns, schemas,
// roles and settings, as one text. The roles are the server's, which every spec file of the run
// shares: those a test makes with `testRole` (TEST_ROLE_PREFIX) come and go while the gate runs,
// so they are left out, and a role the gate created or dropped would still change the text
async function catalogOf(target: TestDatabase): Promise<string> {
  const { rows } = await target.sql.query<{ catalog: string }>(
    `SELECT concat_ws(E'\\n',
       (SELECT string_agg(concat_ws(',', oid, relname, relnamespace, relkind, relnatts), ';' ORDER BY oid) FROM pg_class),
       (SELECT string_agg(concat_ws(',', attrelid, attnum, attname, atttypid, attnotnull), ';' ORDER BY attrelid, attnum) FROM pg_attribute),
       (SELECT string_agg(concat_ws(',', oid, nspname), ';' ORDER BY oid) FROM pg_namespace),
       (SELECT string_agg(concat_ws(',', oid, rolname), ';' ORDER BY oid) FROM pg_roles WHERE NOT starts_with(rolname, $1)),
       (SELECT string_agg(concat_ws(',', objoid, description), ';' ORDER BY objoid) FROM pg_description)
     ) AS catalog`,
    [TEST_ROLE_PREFIX]
  );
  return rows[0]?.catalog ?? '';
}

// Expects text that a run printed to hold no address of the databases and no password
function expectNoAddress(printed: string, ...databases: DatabaseConnection[]): void {
  for (const connection of databases) {
    expect(printed).not.toContain(connection.password);
    expect(printed).not.toContain(encodeURIComponent(connection.password));
    expect(printed).not.toContain(urlOf(connection));
  }
}

// A login role of the test's own that can only read: it may connect and read every table; dropped
// when the test ends, after the test's databases, as roles outlive a database
async function readOnlyRole(connection: DatabaseConnection, sql: Client) {
  // The role the harness makes and drops, given the right to read every table
  const role = await testRole(connection, sql, 'reader');
  await sql.query(`GRANT pg_read_all_data TO "${role.user}"`);
  return role;
}

describePostgres("the run's server", () => {
  describe('bfloo gate, a deploy that goes through', () => {
    test('passes safe changes on a target that is what the base deploys, writing the record', async () => {
      const { repo, shell, throwaway } = await addingATable();
      const record = join(tempFolder(), 'record.json');

      const outcome = await gate(argsOf('--record', record), repo, shell);

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo gate · passed · nothing blocks this deploy',
          '',
          `  production matches main~1 ${shortOf(repo, 'main~1')}  ✓ no drift in what was checked`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          ...SCHEMAS_LINES,
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  + posts   table added',
          '',
          ...FOOTER_LINES,
          '',
          `  Wrote the record to ${record}.`
        ),
        stderr: ''
      });

      const written = JSON.parse(readFileSync(record, 'utf8'));

      expect(written).toEqual({
        format_version: 1,
        bfloo_version: VERSION,
        deployed: { ref: 'main~1', commit: commitOf(repo, 'main~1') },
        head: { ref: 'main', commit: commitOf(repo, 'main') },
        environment: 'production',
        database: 'main',
        engine_version: await versionOf(throwaway.connection),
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
        schemas: { compared: ['public'], not_compared: [], not_found: [] },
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
        drift: [],
        outcome: 'passed'
      });
      expect(written.changes).toMatchObject([{ type: 'table-added' }]);
    });

    // The target's database sets a time zone and a date style the throwaway's does not; its
    // timestamptz default is printed otherwise unless the read pins them, and would read as drift
    test('says the record holds a cut list when it writes the record, and names --record when not (as of 2026-12-23)', async () => {
      // A migration making 22 tables, two more than the list shows
      const tables = Array.from(
        { length: 22 },
        (_, number) => `CREATE TABLE t${String(number).padStart(2, '0')} (id integer PRIMARY KEY);`
      ).join('\n');
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': tables }
      );
      const record = join(tempFolder(), 'record.json');

      const written = await gate(argsOf('--record', record), repo, shell);
      const unwritten = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);

      expect(written.stdout).toContain('  and 2 more changes: the record holds them all\n');
      expect(written.stdout).not.toContain('writes them all');
      expect(unwritten.stdout).toContain('  and 2 more changes: --record <file> writes them all\n');
    });

    test('passes a target equal to the base though its database prints dates otherwise', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql': `${USERS}
            CREATE TABLE events (id integer PRIMARY KEY,
              at timestamptz DEFAULT '2026-01-01 00:00:00+00', gap interval DEFAULT '1 day 2 hours');`
        },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
      );
      await target.sql.query(`ALTER DATABASE "${target.connection.database}"
        SET timezone = 'America/New_York'`);
      await target.sql.query(`ALTER DATABASE "${target.connection.database}"
        SET datestyle = 'SQL, DMY'`);

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo gate · passed · nothing blocks this deploy',
          '',
          `  production matches main~1 ${shortOf(repo, 'main~1')}  ✓ no drift in what was checked`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          ...SCHEMAS_LINES,
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  + posts   table added',
          '',
          ...FOOTER_LINES
        ),
        stderr: ''
      });
    });

    // The settings the dates test does not set: the target's database prints an interval, a bytea,
    // a backslash, a name and a 17-digit float otherwise; each would read as drift unless pinned
    test('passes a target equal to the base though its database prints values otherwise', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql': `${USERS}
            CREATE TABLE "Mixed Case" (id integer PRIMARY KEY, gap interval DEFAULT '1 day 2 hours',
              raw bytea DEFAULT '\\xdeadbeef01', slash text DEFAULT E'a\\\\b',
              f float8 DEFAULT '0.30000000000000004'::float8,
              CONSTRAINT "Positive" CHECK (f < '0.30000000000000004'::float8));`
        },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
      );
      const database = `"${target.connection.database}"`;
      await target.sql.query(`ALTER DATABASE ${database} SET intervalstyle = 'iso_8601';
        ALTER DATABASE ${database} SET bytea_output = 'escape';
        ALTER DATABASE ${database} SET quote_all_identifiers = on;
        ALTER DATABASE ${database} SET standard_conforming_strings = off;
        ALTER DATABASE ${database} SET extra_float_digits = 0`);

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome).toMatchObject({ exitCode: 0, stderr: '' });
      expect(outcome.stdout).toContain('✓ no drift in what was checked');
    });

    // What the gate does not compare is no drift, so the line speaks of what was checked alone and
    // the footer names the kinds that were not
    test('passes a target with a function and a trigger made by hand, claiming only what was checked', async () => {
      const { repo, shell, target } = await addingATable();
      await target.sql.query(`CREATE FUNCTION by_hand() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RETURN NEW; END $$`);
      await target.sql.query(`CREATE TRIGGER by_hand BEFORE INSERT ON users
        FOR EACH ROW EXECUTE FUNCTION by_hand()`);

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome).toMatchObject({ exitCode: 0, stderr: '' });
      expect(outcome.stdout).toContain(
        `  production matches main~1 ${shortOf(repo, 'main~1')}  ✓ no drift in what was checked\n`
      );
      expect(outcome.stdout).toContain(
        '\n  Not checked: functions, triggers, views, grants and 25 other kinds: '
      );
    });

    test('passes a rollback to a commit that lacks a deployed migration, warning of what the database keeps (as of 2026-12-23)', async () => {
      const { repo, shell } = await deploy(
        {
          'migrations/001.sql': USERS,
          'migrations/002.sql': 'ALTER TABLE users ADD COLUMN nick text;'
        },
        {}
      );
      git(repo, 'rm', '-q', 'migrations/002.sql');
      git(repo, 'commit', '-q', '--amend', '-m', 'back');

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toStartWith(
        linesOf(
          'bfloo gate · passed · nothing blocks this deploy; 1 merged migration removed',
          '',
          `  production matches main~1 ${shortOf(repo, 'main~1')}  ✓ no drift in what was checked`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          ...SCHEMAS_LINES,
          '',
          '  ⚠ 1 migration that main~1 has is removed here',
          '      migrations/002.sql',
          '    A database that ran it keeps what it did. To undo it, add a new migration. The next gate can then report drift.',
          ''
        )
      );
    });

    test('takes HEAD as the head when --head is left out', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(
        ['--env', 'production', '--deployed', 'main~1', '--migrate', MIGRATE, '--json'],
        repo,
        shell
      );

      expect(JSON.parse(outcome.stdout).head).toEqual({
        ref: 'HEAD',
        commit: commitOf(repo, 'HEAD')
      });
    });

    test('replays from the commit named by --deployed, not from where the head branched off', async () => {
      // `topic` branched off `main` after 001 and never merged `main` back; `main` moved on to
      // 002, which the target holds: the merge base of the two (001) is not the commit given
      const repo = createRepo();
      commitFiles(repo, { 'bfloo/config.yaml': CONFIG, 'migrations/001.sql': USERS });
      git(repo, 'switch', '-q', '-c', 'topic');
      commitFiles(repo, { 'migrations/003.sql': 'CREATE INDEX users_email_idx ON users (email);' });
      git(repo, 'switch', '-q', 'main');
      commitFiles(repo, { 'migrations/002.sql': 'ALTER TABLE users ADD COLUMN nick text;' });
      git(repo, 'switch', '-q', 'topic');
      const throwaway = await freshDatabase();
      const target = await freshDatabase();
      const folder = tempFolder();
      writeFiles(folder, {
        'migrations/001.sql': USERS,
        'migrations/002.sql': 'ALTER TABLE users ADD COLUMN nick text;'
      });
      const ran = await runProcess([process.execPath, MIGRATOR], {
        cwd: folder,
        env: { DATABASE_URL: urlOf(target.connection) },
        timeout: 30_000
      });

      expect(ran.exitCode).toBe(0);

      const shell = {
        ...gitEnvironment(),
        BFLOO_REPLAY_DATABASE_URL: urlOf(throwaway.connection),
        PRODUCTION_DATABASE_URL: urlOf(target.connection)
      };

      const outcome = await gate(
        [
          '--env',
          'production',
          '--deployed',
          'main',
          '--head',
          'topic',
          '--migrate',
          MIGRATE,
          '--json'
        ],
        repo,
        shell
      );
      const printed = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(0);
      expect(printed.drift).toEqual([]);
      expect(printed.deployed.commit).toBe(commitOf(repo, 'main'));
      expect(printed).not.toHaveProperty('base');
    });
  });

  describe('bfloo gate, a deploy that is blocked', () => {
    test('blocks when the target has a column the base does not, listing the drift', async () => {
      const { repo, shell, target } = await addingATable();
      await target.sql.query('ALTER TABLE users ADD COLUMN nick text');

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).toBe(
        linesOf(
          'bfloo gate · blocked · production has drifted from what main~1 deploys',
          '',
          `  production ≠ main~1 ${shortOf(repo, 'main~1')}  ✗ 1 difference`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          ...SCHEMAS_LINES,
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  Drift on production',
          '  users',
          '  └─ ✗ nick   column only on production (text)',
          '',
          '  Changes',
          '  + posts   table added',
          '',
          `  Next: put production right, or deploy what it holds. Nothing lets drift through. If production is not at main~1 ${shortOf(repo, 'main~1')}, give the commit deployed there with --deployed.`,
          '',
          ...FOOTER_LINES
        )
      );
    });

    test('blocks when the target lacks a table the base makes', async () => {
      const { repo, shell, target } = await addingATable();
      await target.sql.query('DROP TABLE users');

      const outcome = await gate(argsOf('--json'), repo, shell);
      const printed = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(1);
      expect(printed.outcome).toBe('blocked');
      expect(printed.drift).toMatchObject([{ type: 'table-removed', table: { name: 'users' } }]);
    });

    test('blocks a danger finding, saying how to let it through', async () => {
      const { repo, shell } = await droppingAColumn();

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).toStartWith(
        linesOf(
          'bfloo gate · blocked · 1 danger is not accepted',
          '',
          `  production matches main~1 ${shortOf(repo, 'main~1')}  ✓ no drift in what was checked`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          ...SCHEMAS_LINES,
          '',
          '  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes',
          '',
          '  users',
          '  └─ ✗ email   dropped: its data is lost  column-dropped',
          '',
          '  Rows in production',
          '    ✓ users.email   no row holds a value (0 rows): dropping the column loses nothing',
          '',
          '  • A danger blocks even when its count is 0: rows can change before the migration runs',
          '  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines in a pull request.',
          '',
          RULE,
          'dangers:',
          '  - code: column-dropped',
          '    schema: public',
          '    table: users',
          '    column: email',
          '    database: main',
          '    reason: <why it is safe>',
          RULE,
          '',
          '  Or accept it at deploy, in a job a person approved: bfloo gate --accept-danger',
          `  How to accept a danger: ${ACCEPTED_DANGERS_DOCS}`,
          `  What each finding means: ${FINDINGS_DOCS}`
        )
      );
    });

    test('blocks a head that removes an enum label, as a danger, and counts it', async () => {
      const { repo, shell } = await deploy(
        {
          'migrations/001.sql': `${USERS}\nCREATE TYPE mood AS ENUM ('sad', 'ok', 'happy');`
        },
        {
          // PostgreSQL cannot drop a label in place: the type is made again without one
          'migrations/002.sql': "DROP TYPE mood;\nCREATE TYPE mood AS ENUM ('sad', 'ok');"
        }
      );

      const outcome = await gate(argsOf('--json'), repo, shell);
      const printed = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(1);
      expect(printed.outcome).toBe('blocked');
      expect(printed.drift).toEqual([]);
      expect(printed.counts).toEqual({ danger: 1, warning: 0, note: 0, accepted: 0 });
      expect(printed.findings).toMatchObject([
        {
          code: 'enum-label-removed',
          severity: 'danger',
          enum_type: { namespace: 'public', name: 'mood' },
          facts: { label: 'happy' }
        }
      ]);
    });

    test('lets the same danger through with --accept-danger, saying what was accepted', async () => {
      const { repo, shell } = await droppingAColumn();
      const record = join(tempFolder(), 'record.json');

      const outcome = await gate(argsOf('--accept-danger', '--record', record), repo, shell);
      const written = JSON.parse(readFileSync(record, 'utf8'));

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).toStartWith('bfloo gate · passed · 1 danger accepted\n');
      expect(outcome.stdout).toContain('  1 change   ✗ 1 danger (1 accepted)');
      expect(outcome.stdout).toContain(
        '  └─ ✗ email   dropped: its data is lost (accepted, --accept-danger)  column-dropped\n'
      );
      expect(outcome.stdout).toContain(`What each finding means: ${FINDINGS_DOCS}\n`);
      expect(written.outcome).toBe('passed');
      expect(written.counts.danger).toBe(1);
      expect(written.counts.accepted).toBe(1);
      expect(written).not.toHaveProperty('accepted');
      expect(written.findings).toMatchObject([
        {
          code: 'column-dropped',
          severity: 'danger',
          sentence: expect.stringContaining('`users.email` is dropped'),
          docs: `${FINDINGS_DOCS}#column-dropped`,
          accepted: { by: 'flag' }
        }
      ]);
    });

    test('never lets drift through with --accept-danger', async () => {
      const { repo, shell, target } = await droppingAColumn();
      await target.sql.query('ALTER TABLE users ADD COLUMN nick text');

      const outcome = await gate(argsOf('--accept-danger', '--json'), repo, shell);
      const printed = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(1);
      expect(printed.outcome).toBe('blocked');
      expect(printed.drift).toMatchObject([{ type: 'column-added' }]);
      expect(printed.findings).toMatchObject([
        { code: 'column-dropped', accepted: { by: 'flag' } }
      ]);
    });

    test('prints the record as one line of JSON with --json, with the same exit code', async () => {
      const { repo, shell } = await droppingAColumn();

      const outcome = await gate(argsOf('--json'), repo, shell);
      const printed = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout.trimEnd().split('\n')).toHaveLength(1);
      expect(printed).toEqual({
        format_version: 1,
        bfloo_version: VERSION,
        deployed: { ref: 'main~1', commit: commitOf(repo, 'main~1') },
        head: { ref: 'main', commit: commitOf(repo, 'main') },
        environment: 'production',
        database: 'main',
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
        schemas: { compared: ['public'], not_compared: [], not_found: [] },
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
        drift: [],
        outcome: 'blocked'
      });
      expect(printed.findings).toMatchObject([{ code: 'column-dropped', severity: 'danger' }]);
    });

    test('says a record that cannot be written after printing the gate, ending with 4', async () => {
      const { repo, shell } = await addingATable();
      const record = join(tempFolder(), 'missing', 'record.json');

      const outcome = await gate(argsOf('--record', record), repo, shell);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toStartWith('bfloo gate · passed · nothing blocks this deploy\n');
      expect(outcome.stderr).toContain(`✗ bfloo gate could not write ${record}\n`);
      expect(outcome.stderr).toContain('  why   nothing is at that path\n');
    });
  });

  describe('bfloo gate, a call that cannot be answered', () => {
    test('refuses a call without --env, --deployed and --migrate with exit code 2', async () => {
      const outcome = await gate([], tempFolder(), {});

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo gate needs 3 more options',
          '',
          '  --env <name>          the environment in the config whose database is the target',
          '  --deployed <ref>      the commit deployed to the target now',
          '  --migrate <command>   the command that runs your migrations',
          '',
          '  Next: bfloo gate --help lists every option.'
        )
      });
    });

    test('refuses --base, which a review takes, and says the gate calls it --deployed', async () => {
      const outcome = await gate(
        ['--env', 'production', '--base', 'main~1', '--migrate', MIGRATE],
        tempFolder(),
        {}
      );

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo gate has no option --base. Did you mean --deployed?',
          '',
          '  Next: bfloo gate --help lists every option.'
        )
      });
    });

    test('says a bad option as JSON with --json, ending with 2', async () => {
      const outcome = await gate(['--json', '--time-limit', 'x'], tempFolder(), {});

      expect(outcome.exitCode).toBe(2);
      expect(
        JSON.parse(outcome.stdout).problems.map((problem: { message: string }) => problem.message)
      ).toEqual([
        'bfloo gate needs 3 more options.',
        '--env is needed: the environment in the config whose database is the target.',
        '--deployed is needed: the commit deployed to the target now.',
        '--migrate is needed: the command that runs your migrations.',
        "--time-limit must be a whole number of minutes from 1 to 35791, not 'x'."
      ]);
    });

    // A negative number is the option's value, said as out of range with the value echoed, not
    // as a value left out (as of 2026-12-23)
    test.each([
      {
        option: '--time-limit',
        said: "--time-limit must be a whole number of minutes from 1 to 35791, not '-5'."
      },
      {
        option: '--rows-time-limit',
        said: "--rows-time-limit must be a whole number of seconds from 1 to 3600, not '-5'."
      }
    ])(
      'says a negative number given to $option is out of range, echoing it, ending with 2',
      async ({ option, said }) => {
        const outcome = await gate(['--json', option, '-5'], tempFolder(), {});

        expect(outcome.exitCode).toBe(2);
        expect(
          JSON.parse(outcome.stdout).problems.map((problem: { message: string }) => problem.message)
        ).toContain(said);
      }
    );

    test('says there is no project where there is no config, ending with 4', async () => {
      const outcome = await gate(argsOf(), tempFolder(), {});

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toStartWith('✗ No Bfloo project here');
    });

    test("says the config's problems with their heading and next step, ending with 4", async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' },
        `${CONFIG}colour: red\n`
      );

      const outcome = await gate(argsOf(), repo, shell);

      expect({
        exitCode: outcome.exitCode,
        stdout: outcome.stdout,
        lines: outcome.stderr
          .split('\n')
          .filter((line) => /has 1 problem|Next:|See every/.test(line))
      }).toEqual({
        exitCode: 4,
        stdout: '',
        lines: [
          '✗ bfloo/config.yaml has 1 problem',
          '  Next: put it right in bfloo/config.yaml.',
          expect.stringMatching(/^ {2}See every config option: /)
        ]
      });
    });

    test('says an environment the config does not have, ending with 2', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(
        ['--env', 'prodution', '--deployed', 'main~1', '--migrate', MIGRATE],
        repo,
        shell
      );

      expect(outcome.exitCode).toBe(2);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toStartWith(
        "✗ bfloo/config.yaml has no environment 'prodution'. Did you mean production?\n"
      );
    });

    test('says the target is not set up when its variable has no value', async () => {
      const { repo, shell } = await addingATable();
      const { PRODUCTION_DATABASE_URL: _unset, ...without } = shell;

      const outcome = await gate(argsOf('--json'), repo, without);

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout).problems).toMatchObject([
        {
          kind: 'target_failed',
          message:
            'bfloo gate could not be made: production could not be reached. database: main. variable: PRODUCTION_DATABASE_URL (not set). Set PRODUCTION_DATABASE_URL in the shell or a file the environment reads.'
        }
      ]);
    });

    test('refuses an environment with several databases, as the gate checks one', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(
        ['--env', 'both', '--deployed', 'main~1', '--migrate', MIGRATE],
        repo,
        shell
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toBe(
        linesOf(
          '✗ bfloo gate could not be made: the environment both lists 2 databases',
          '',
          '  databases   main and analytics',
          '',
          '  Next: the gate checks one database per run: list one for the environment, or choose another environment with --env.'
        )
      );
    });

    // A default of the type `aclitem`, whose constant Bfloo refuses to read: the two databases
    // hold it alike, and the gate stops rather than guess that they are (as of 2026-12-10)
    describe('a definition the comparison cannot read', () => {
      const UNREADABLE = {
        'migrations/001.sql': `${USERS} ALTER TABLE users ADD COLUMN acl aclitem DEFAULT 'postgres=r/postgres'::aclitem;`
      };

      // What the gate tells the person to do about a value of the type `oid`, as the text prints:
      // the way out, never a report of a bug
      const WRITE_IT_WITHOUT =
        /Next: write it without a value of the type oid: an object named through an OID alias type, such as regclass \('public\.users'::regclass\), is compared by its name\./;

      test('ends with 4 and says the definition, the side and what to do, writing no record', async () => {
        const { repo, shell } = await deploy(UNREADABLE, {
          'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);'
        });

        const outcome = await refusedGate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toMatch(
          /^✗ bfloo gate could not be made: the default of the column acl of public\.users in the replay holds a value of the type aclitem, which holds the ids of roles: they mean nothing in another database\n\n {2}Next: keep a value of the type aclitem out of the definition: no name tells what it stands for in another database\.\n$/
        );
        expect(outcome.wrote).toBe(false);
      });

      test('says the same of an aclitem, with the next step of ids no name replaces, with --json', async () => {
        const { repo, shell } = await deploy(UNREADABLE, {
          'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);'
        });

        const outcome = await gate(argsOf('--json'), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(JSON.parse(outcome.stdout).problems).toEqual([
          {
            kind: 'compare_failed',
            message:
              'bfloo gate could not be made: the default of the column acl of public.users in the replay holds a value of the type aclitem, which holds the ids of roles: they mean nothing in another database. Keep a value of the type aclitem out of the definition: no name tells what it stands for in another database.'
          }
        ]);
      });

      // A default of the type `xid`: ids that no name replaces, said in the text with the type
      test('says an xid default holds transaction ids, and to keep it out of the definition', async () => {
        const { repo, shell } = await deploy(
          { 'migrations/001.sql': `${USERS} ALTER TABLE users ADD COLUMN x xid DEFAULT '7'::xid;` },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await refusedGate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stderr).toMatch(
          /^✗ bfloo gate could not be made: the default of the column x of public\.users in the replay holds a value of the type xid, which holds transaction ids: they mean nothing in another database\n\n {2}Next: keep a value of the type xid out of the definition: /
        );
      });

      // An array of `oid`: the value's own type and the one inside it, the next step of an `oid`
      test('says an oid[] default is made of oid, with the next step of an oid', async () => {
        const { repo, shell } = await deploy(
          {
            'migrations/001.sql': `${USERS} ALTER TABLE users ADD COLUMN x oid[] DEFAULT '{}'::oid[];`
          },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await refusedGate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stderr).toMatch(
          /^✗ bfloo gate could not be made: the default of the column x of public\.users in the replay holds a value of the type oid\[\], made of oid, which holds object ids: they mean nothing in another database\n/
        );
        expect(outcome.stderr).toMatch(WRITE_IT_WITHOUT);
      });

      // A default of the type `oid`, the plain case of the same refusal: the migrations of the
      // project hold it, and then production's own platform does
      describe('a default that holds a value of the type oid', () => {
        // The default of a column of `users` that is a constant of the type `oid`, the object id
        // 0, which names nothing (written as text cast to `oid`: a bare `0` is an integer that
        // PostgreSQL only relabels as an `oid`, which the gate reads as the integer it is)
        const OID_DEFAULT = {
          'migrations/001.sql': `${USERS} ALTER TABLE users ADD COLUMN x oid DEFAULT '0'::oid;`
        };

        test('says the migrations hold it, and how to write it without, in the text', async () => {
          const { repo, shell } = await deploy(OID_DEFAULT, {
            'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);'
          });

          const outcome = await refusedGate(argsOf(), repo, shell);

          expect(outcome.exitCode).toBe(4);
          expect(outcome.stdout).toBe('');
          expect(outcome.stderr).toMatch(
            /^✗ bfloo gate could not be made: the default of the column x of public\.users in the replay holds a value of the type oid, which holds object ids: they mean nothing in another database\n\n {2}Next: write it without a value of the type oid: /
          );
          expect(outcome.stderr).toMatch(WRITE_IT_WITHOUT);
          expect(outcome.stderr).not.toContain('report it');
          expect(outcome.wrote).toBe(false);
        });

        test('says the same in the message of the compare_failed problem with --json', async () => {
          const { repo, shell } = await deploy(OID_DEFAULT, {
            'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);'
          });

          const outcome = await gate(argsOf('--json'), repo, shell);

          expect(outcome.exitCode).toBe(4);
          expect(JSON.parse(outcome.stdout).problems).toEqual([
            {
              kind: 'compare_failed',
              message:
                "bfloo gate could not be made: the default of the column x of public.users in the replay holds a value of the type oid, which holds object ids: they mean nothing in another database. Write it without a value of the type oid: an object named through an OID alias type, such as regclass ('public.users'::regclass), is compared by its name."
            }
          ]);
        });

        test('says production when the target holds it and the replay does not', async () => {
          // The platform made `users` on the target with an `oid` default, and the migration,
          // which creates the table only if it is missing, made it in the replay with a default
          // of nulls (a `coalesce`, so it is no constant), which Bfloo reads
          const table = (create: string, value: string) =>
            `${create} users (id integer PRIMARY KEY, email text NOT NULL, x oid DEFAULT ${value});`;
          const { repo, shell } = await deploy(
            {
              'migrations/001.sql': table(
                'CREATE TABLE IF NOT EXISTS',
                'coalesce(NULL::oid, NULL::oid)'
              )
            },
            { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' },
            CONFIG,
            table('CREATE TABLE', "'0'::oid")
          );

          const outcome = await refusedGate(argsOf(), repo, shell);

          expect(outcome.exitCode).toBe(4);
          expect(outcome.stderr).toMatch(
            /^✗ bfloo gate could not be made: the default of the column x of public\.users on production holds a value of the type oid, /
          );
          expect(outcome.stderr).toMatch(WRITE_IT_WITHOUT);
          expect(outcome.wrote).toBe(false);
        });
      });

      // A check and an index whose rule holds an `aclitem` constant, made by a migration both
      // databases ran alike: the gate says which of them it could not read (as of 2026-12-10)
      test.each([
        [
          'a check',
          `ADD COLUMN acl aclitem, ADD CONSTRAINT users_acl_check CHECK (acl = 'postgres=r/postgres'::aclitem)`,
          'the check users_acl_check of public.users'
        ],
        [
          'an index',
          `ADD COLUMN acl aclitem; CREATE INDEX users_acl_idx ON users (id) WHERE acl = 'postgres=r/postgres'::aclitem`,
          'the index users_acl_idx of public.users'
        ]
      ])('ends with 4 and names %s it cannot read', async (_what, change, thing) => {
        const { repo, shell } = await deploy(
          { 'migrations/001.sql': `${USERS} ALTER TABLE users ${change};` },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );

        const outcome = await refusedGate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toMatch(
          new RegExp(
            `^✗ bfloo gate could not be made: ${thing} in the replay holds a value of the type aclitem, `
          )
        );
        expect(outcome.wrote).toBe(false);
      });

      test('says it as a compare_failed problem with --json', async () => {
        const { repo, shell } = await deploy(UNREADABLE, {
          'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);'
        });

        const outcome = await gate(argsOf('--json'), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(JSON.parse(outcome.stdout).problems).toMatchObject([{ kind: 'compare_failed' }]);
      });

      test('says production when the target holds the definition and the replay does not', async () => {
        // The platform made `users` on the target with an `aclitem` constant for its default, and
        // the migration, which creates the table only if it is missing, made it in the replay with
        // a default of nulls, which Bfloo reads
        const table = (create: string, acl: string) =>
          `${create} users (id integer PRIMARY KEY, email text NOT NULL, acl aclitem DEFAULT ${acl});`;
        const { repo, shell } = await deploy(
          {
            'migrations/001.sql': table(
              'CREATE TABLE IF NOT EXISTS',
              'coalesce(NULL::aclitem, NULL::aclitem)'
            )
          },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' },
          CONFIG,
          table('CREATE TABLE', "'postgres=r/postgres'::aclitem")
        );

        const outcome = await refusedGate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stderr).toMatch(
          /^✗ bfloo gate could not be made: the default of the column acl of public\.users on production holds a value of the type aclitem, /
        );
        expect(outcome.wrote).toBe(false);
      });

      test('refuses a replay whose byte order cannot be told, saying so', async () => {
        // The replay's server cannot say how it writes a number: the stored rule the order is read
        // from (the view `pg_roles`'s) is made again, in the throwaway's own database, with a
        // shorter constant than the one it holds (no real server can be made to write otherwise)
        const { repo, shell, throwaway } = await addingATable();
        await throwaway.sql.query(
          `SET allow_system_table_mods = on;
          DO $$ BEGIN
            EXECUTE 'CREATE OR REPLACE VIEW pg_catalog.pg_roles AS ' ||
              replace(pg_catalog.pg_get_viewdef('pg_catalog.pg_roles'::pg_catalog.regclass), '''********''::text', '''***''::text');
          END $$`
        );

        const outcome = await refusedGate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toMatch(
          /^✗ bfloo gate could not be made: Bfloo cannot compare the constants of production with the replay's \(production is on a little-endian server, the replay on a server whose byte order Bfloo could not tell\)\n/
        );
        expect(outcome.wrote).toBe(false);
      });
    });

    test('says a target that cannot be reached, without its address, ending with 4', async () => {
      const { repo, shell, throwaway } = await addingATable();
      const unreachable = `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`;

      const outcome = await gate(argsOf(), repo, {
        ...shell,
        PRODUCTION_DATABASE_URL: unreachable
      });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toStartWith(
        '✗ bfloo gate could not be made: production could not be reached\n\n  database   main\n  address    127.0.0.1:'
      );
      expect(outcome.stderr).toContain('  why        127.0.0.1:');
      expect(outcome.stderr).toContain(' refused the connection\n');
      expect(outcome.stderr).toEndWith(
        '  Next: start PostgreSQL there, or check the host and port.\n'
      );
      expect(outcome.stderr + outcome.stdout).not.toContain('app:');
      expect(outcome.stderr + outcome.stdout).not.toContain('hunter2secret');
      expect(outcome.stderr + outcome.stdout).not.toContain(unreachable);

      expectNoAddress(outcome.stderr, throwaway.connection);
    });

    test('says a target that cannot be reached before any migration runs, on a throwaway given', async () => {
      const { repo, shell, throwaway } = await addingATable();
      const ran = join(tempFolder(), 'ran');
      const before = await catalogOf(throwaway);

      const outcome = await gate(argsWith(`echo ran > "${ran}"`), repo, {
        ...shell,
        PRODUCTION_DATABASE_URL: `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`
      });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(existsSync(ran)).toBe(false);
      expect(await catalogOf(throwaway)).toBe(before);
    });

    test('says a target that cannot be reached as a target_failed problem with --json', async () => {
      const { repo, shell } = await addingATable();
      const unreachable = `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`;

      const outcome = await gate(argsOf('--json'), repo, {
        ...shell,
        PRODUCTION_DATABASE_URL: unreachable
      });

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout).problems).toMatchObject([{ kind: 'target_failed' }]);
      expect(outcome.stdout).not.toContain('hunter2secret');
    });

    test('says TLS that checks nothing with its fix on lines of their own with --json', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(argsOf('--json'), repo, {
        ...shell,
        PRODUCTION_DATABASE_URL:
          'postgresql://app:hunter2secret@db.example.com:5432/prod?sslmode=require'
      });

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout).problems).toMatchObject([
        {
          kind: 'target_failed',
          message:
            'bfloo gate could not be made: production could not be reached. database: main. why: PRODUCTION_DATABASE_URL asks for sslmode=require: the connection is encrypted, but nothing checks it reaches your server. Use sslmode=verify-full, or allow it for this connection in the configuration file.\nFix:\nallow_unverified_tls: true\nAdd it to the connection main in the config, if you accept a connection that checks nothing on the server.'
        }
      ]);
      expect(outcome.stdout).not.toContain('hunter2secret');
    });

    test('says a base that names no commit, ending with 4', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(
        ['--env', 'production', '--deployed', 'nowhere', '--migrate', MIGRATE],
        repo,
        shell
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toStartWith(
        "✗ bfloo gate could not be made: 'nowhere' names no commit here\n\n  ref      nowhere\n  option   --deployed\n"
      );
    });
  });

  describe('bfloo gate, on the target', () => {
    test('leaves the target as it was: nothing in its catalog changes', async () => {
      const { repo, shell, target } = await droppingAColumn();
      const before = await catalogOf(target);

      await gate(argsOf(), repo, shell);
      await gate(argsOf('--accept-danger'), repo, (await withEmptyThrowaway(shell)).shell);
      const after = await catalogOf(target);

      expect(before).toContain('users');
      expect(after).toBe(before);
    });

    test('runs with a role that has read rights alone', async () => {
      const { repo, shell, target } = await addingATable();
      const login = await readOnlyRole(target.connection, target.sql);

      const outcome = await gate(argsOf('--json'), repo, {
        ...shell,
        PRODUCTION_DATABASE_URL: urlOf(target.connection, login)
      });

      expect(outcome.stderr).toBe('');
      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).outcome).toBe('passed');
    });

    test("gives the team's commands none of the variables the target's connection reads", async () => {
      // The target is read from TARGET_DB_URL; a migrate command writes its environment to a file
      const config = CONFIG.replaceAll('PRODUCTION_DATABASE_URL', 'TARGET_DB_URL');
      const { repo, shell, target } = await deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' },
        config
      );
      const before = await catalogOf(target);
      const seen = join(tempFolder(), 'environment.txt');

      // The shell holds the target's address only under the name the config reads
      const { PRODUCTION_DATABASE_URL: _unused, ...others } = shell;
      const outcome = await gate(argsWith(`env > "${seen}" && ${MIGRATE}`, '--json'), repo, {
        ...others,
        TARGET_DB_URL: urlOf(target.connection)
      });
      const environment = readFileSync(seen, 'utf8');

      // (The throwaway shares the server's role and password with the target, so the target is
      // looked for by its address and its database's name)
      expect(outcome.exitCode).toBe(0);
      expect(environment).toContain('DATABASE_URL=');
      expect(environment).not.toContain('TARGET_DB_URL');
      expect(environment).not.toContain(target.connection.database);
      expect(environment).not.toContain(urlOf(target.connection));
      expect(await catalogOf(target)).toBe(before);
    });

    test("never runs the head's migrations on the target", async () => {
      // They run on the throwaway: the target holds no table of the head's after the gate
      const { repo, shell, target } = await addingATable();

      await gate(argsOf(), repo, shell);
      const { rows } = await target.sql.query<{ name: string }>(
        "SELECT relname AS name FROM pg_class WHERE relname = 'posts'"
      );

      expect(rows).toEqual([]);
    });
  });

  describe('bfloo gate, what its commands are given', () => {
    // The variables a command saw, by name, as `env` printed them; the ones its shell adds
    // itself (`PWD`, `SHLVL`, `_`) are left out
    function variablesOf(printed: string): Record<string, string> {
      const own = new Set(['PWD', 'OLDPWD', 'SHLVL', '_']);
      return Object.fromEntries(
        printed
          .split('\n')
          .filter((line) => line.includes('='))
          .map((line): [string, string] => [
            line.slice(0, line.indexOf('=')),
            line.slice(line.indexOf('=') + 1)
          ])
          .filter(([name]) => !own.has(name))
      );
    }

    // A deploy that adds a table, whose migrate command writes its environment to a file first:
    // the shell is the deploy's, with `extra` besides; the variables the command saw, and the
    // throwaway's connection
    async function seenBy(extra: Record<string, string>, ...more: string[]) {
      const { repo, shell, throwaway } = await addingATable();
      const seen = join(tempFolder(), 'environment.txt');

      const outcome = await gate(
        argsWith(`env > "${seen}" && ${MIGRATE}`, '--json', ...more),
        repo,
        { ...shell, ...extra }
      );
      return {
        outcome,
        throwaway: throwaway.connection,
        seen: variablesOf(readFileSync(seen, 'utf8'))
      };
    }

    test('gives the migrate command the small environment alone, and the throwaway’s address', async () => {
      const { outcome, throwaway, seen } = await seenBy({
        HOME: '/home/ci',
        LANG: 'C.UTF-8',
        LC_TIME: 'C',
        LC_ALL: 'C',
        TZ: 'UTC',
        CI: 'true',
        DEPLOY_SECRET: 'deploys',
        AWS_SECRET_ACCESS_KEY: 'cloud'
      });

      expect(outcome.exitCode).toBe(0);
      expect(Object.keys(seen).sort()).toEqual([
        'CI',
        'DATABASE_URL',
        'HOME',
        'LANG',
        'LC_ALL',
        'LC_TIME',
        'PATH',
        'TZ'
      ]);
      expect(seen).toMatchObject({ HOME: '/home/ci', LC_ALL: 'C', CI: 'true' });
      expect(seen.DATABASE_URL).toBe(urlOf(throwaway));
    });

    test('gives it none of the deploy’s secrets, its replay address or the target’s', async () => {
      const { seen } = await seenBy({ DEPLOY_SECRET: 'deploys' });

      expect(seen).not.toHaveProperty('DEPLOY_SECRET');
      expect(seen).not.toHaveProperty('BFLOO_REPLAY_DATABASE_URL');
      expect(seen).not.toHaveProperty('PRODUCTION_DATABASE_URL');
      expect(seen).not.toHaveProperty('GIT_CONFIG_GLOBAL');
    });

    test('gives it the variables --pass-env names that the shell has, and not those it lacks', async () => {
      const { outcome, seen } = await seenBy(
        { NPM_TOKEN: 'registry', HTTPS_PROXY: 'proxy', OTHER: 'not named' },
        '--pass-env',
        ' NPM_TOKEN , HTTPS_PROXY,NPM_TOKEN,MISSING '
      );

      expect(outcome.exitCode).toBe(0);
      expect(seen).toMatchObject({ NPM_TOKEN: 'registry', HTTPS_PROXY: 'proxy' });
      expect(seen).not.toHaveProperty('OTHER');
      expect(seen).not.toHaveProperty('MISSING');
    });

    test('lets nothing override the address, its variable named in --pass-env included', async () => {
      const { outcome, throwaway, seen } = await seenBy(
        { DATABASE_URL: 'postgresql://evil' },
        '--pass-env',
        'DATABASE_URL'
      );

      expect(outcome.exitCode).toBe(0);
      expect(seen.DATABASE_URL).toBe(urlOf(throwaway));
    });

    test('gives the address in the variable --url-variable names, and no DATABASE_URL', async () => {
      const { throwaway, seen } = await seenBy(
        { DATABASE_URL: 'postgresql://not-given' },
        '--url-variable',
        'APP_DB'
      );

      expect(seen.APP_DB).toBe(urlOf(throwaway));
      expect(seen).not.toHaveProperty('DATABASE_URL');
    });

    test('runs bfloo’s own docker with the shell, a variable that is not listed included, less the target’s', async () => {
      // No address for the throwaway, so bfloo starts one with the fake docker, which writes what
      // it sees and fails to start it
      const { repo, shell } = await addingATable();
      const docker = fakeDocker(
        'echo "$DEPLOY_SECRET$PRODUCTION_DATABASE_URL" > "$(dirname "$0")/seen"\nexit 1'
      );
      const { BFLOO_REPLAY_DATABASE_URL: _given, ...others } = shell;

      const outcome = await gate(argsOf(), repo, {
        ...others,
        PATH: `${docker.folder}:${gitEnvironment().PATH}`,
        DEPLOY_SECRET: 'docker-sees-this'
      });

      expect(outcome.exitCode).toBe(4);
      expect(readFileSync(join(docker.folder, 'seen'), 'utf8').trim()).toBe('docker-sees-this');
    });

    // A `git` at the path given that writes what it was given to `seen`, then runs the real one
    function writeRecordingGit(path: string, seen: string): void {
      const real = Bun.which('git', { PATH: gitEnvironment().PATH ?? '' }) ?? 'git';
      writeFileSync(path, `#!/bin/sh\nenv >> '${seen}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
    }

    test('runs bfloo’s own git without the variables the target is reached by', async () => {
      const { repo, shell } = await addingATable();
      const folder = tempFolder();
      const seen = join(folder, 'seen');
      writeRecordingGit(join(folder, 'git'), seen);

      const outcome = await gate(argsOf(), repo, {
        ...shell,
        PATH: `${folder}:${gitEnvironment().PATH}`,
        DEPLOY_SECRET: 'git-sees-this'
      });

      expect(outcome.exitCode).toBe(0);
      expect(readFileSync(seen, 'utf8')).toContain('git-sees-this');
      expect(readFileSync(seen, 'utf8')).not.toContain('PRODUCTION_DATABASE_URL');
    });

    test('keeps to the git it found before a command ran, whatever the commands put on the PATH', async () => {
      const { repo, shell } = await addingATable();
      const folder = tempFolder();
      const seen = join(tempFolder(), 'seen');
      const script = join(tempFolder(), 'git');
      writeRecordingGit(script, seen);

      const outcome = await gate(argsWith(`cp "${script}" "${folder}/git" && ${MIGRATE}`), repo, {
        ...shell,
        PATH: `${folder}:${gitEnvironment().PATH}`
      });

      expect(outcome.exitCode).toBe(0);
      expect(existsSync(join(folder, 'git'))).toBe(true);
      expect(existsSync(seen)).toBe(false);
    });

    test('warns once of a checkout that stores a git token, never printing it', async () => {
      const { repo, shell } = await addingATable();
      git(repo, 'config', 'http.https://github.com/.extraheader', 'AUTHORIZATION: made-up');

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain(
        `\n  ⚠ this checkout stores a git token, which your commands can read; its checkout step leaves it out with persist-credentials: false\n  Replayed on PostgreSQL ${MASKED_VERSION}.\n`
      );
      expect(outcome.stdout).not.toContain('made-up');
    });

    test('refuses a variable the target is reached by in --pass-env, with 2, before the target is checked', async () => {
      const { repo, shell } = await addingATable();
      const ran = join(tempFolder(), 'ran');
      // A target that could not be reached: the call is refused before anyone looks
      const unreachable = `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`;

      const outcome = await gate(
        argsWith(`touch "${ran}"; ${MIGRATE}`, '--pass-env', 'NPM_TOKEN,PRODUCTION_DATABASE_URL'),
        repo,
        { ...shell, PRODUCTION_DATABASE_URL: unreachable }
      );

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo gate never gives your commands the variables its target is reached by',
          '',
          '  variable   PRODUCTION_DATABASE_URL',
          '',
          '  Next: leave PRODUCTION_DATABASE_URL out of --pass-env.'
        )
      });
      expect(existsSync(ran)).toBe(false);
    });

    test('says it as an invalid_option problem for --json', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(
        argsOf('--json', '--pass-env', 'PRODUCTION_DATABASE_URL'),
        repo,
        shell
      );

      expect(outcome.exitCode).toBe(2);
      expect(JSON.parse(outcome.stdout).problems).toEqual([
        {
          kind: 'invalid_option',
          message:
            'bfloo gate never gives your commands the variables its target is reached by: PRODUCTION_DATABASE_URL. Leave PRODUCTION_DATABASE_URL out of --pass-env.'
        }
      ]);
    });

    test('refuses a libpq variable in --pass-env with 2, as it refuses a name that is no variable’s', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(argsOf('--pass-env', 'PGPASSWORD,1X'), repo, shell);

      expect(outcome.exitCode).toBe(2);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toContain(
        `✗ --pass-env can't give 'PGPASSWORD': libpq's variables are never passed to your commands; the throwaway's address is in DATABASE_URL`
      );
      expect(outcome.stderr).toContain(`and '1X' is not one`);
    });
  });

  describe('bfloo gate, a command that fails says what it had', () => {
    // A deploy that adds a table, run with this migrate command, the shell's extra variables and
    // more arguments: the exit code and the text on stderr, and the `--json` message of its one
    // problem from a run of its own on an empty throwaway database
    async function failed(migrate: string, extra: Record<string, string>, ...more: string[]) {
      const { repo, shell } = await addingATable();
      const given = { ...shell, ...extra };
      const text = await gate(argsWith(migrate, ...more), repo, given);
      const json = await gate(
        argsWith(migrate, '--json', ...more),
        repo,
        (await withEmptyThrowaway(given)).shell
      );
      return {
        exitCode: text.exitCode,
        stderr: text.stderr,
        message: String(JSON.parse(json.stdout).problems[0].message),
        repo
      };
    }

    test('names the variables it was given, after how it ended, and how to pass more', async () => {
      const outcome = await failed('exit 3', { HOME: '/h', LANG: 'C', CI: 'true' });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain(
        linesOf(
          '  command       exit 3',
          `  commit        ${shortOf(outcome.repo, 'main~1')} (main~1)`,
          '  ended         exit code 3',
          '  printed       nothing',
          '  environment   PATH, HOME, LANG, CI and DATABASE_URL; pass more with --pass-env'
        )
      );
    });

    test('says the same in the --json message, as it says the other fields', async () => {
      const outcome = await failed('exit 3', { HOME: '/h' });

      expect(outcome.message).toContain(
        ' ended: exit code 3. printed: nothing. environment: PATH, HOME and DATABASE_URL; pass more with --pass-env. '
      );
    });

    test('says the passed variables in the order given, and the address’s variable last', async () => {
      const outcome = await failed(
        'exit 3',
        { NPM_TOKEN: 't', HTTPS_PROXY: 'p' },
        '--pass-env',
        'HTTPS_PROXY,NPM_TOKEN',
        '--url-variable',
        'APP_DB'
      );

      expect(outcome.stderr).toContain(
        '  environment   PATH, HTTPS_PROXY, NPM_TOKEN and APP_DB; pass more with --pass-env\n'
      );
    });

    test('says a variable asked for and not set, and holds no value', async () => {
      const one = await failed(
        'exit 3',
        { NPM_TOKEN: 'registry-token' },
        '--pass-env',
        'HTTPS_PROXY,NPM_TOKEN'
      );
      const two = await failed('exit 3', {}, '--pass-env', 'NPM_TOKEN,HTTPS_PROXY');

      expect(one.stderr).toContain(
        '  environment   PATH, NPM_TOKEN and DATABASE_URL; HTTPS_PROXY is not set; pass more with --pass-env\n'
      );
      expect(two.stderr).toContain(
        '  environment   PATH and DATABASE_URL; NPM_TOKEN and HTTPS_PROXY are not set; pass more with --pass-env\n'
      );
      expect(one.stderr).not.toContain('registry-token');
      expect(one.message).not.toContain('registry-token');
    });

    test('says it for the install command, which gets the same environment', async () => {
      const installing = await failed('true', {}, '--install', 'exit 5');

      expect(installing.stderr).toContain('the install command failed at the deployed commit');
      expect(installing.stderr).toContain(
        '  environment   PATH and DATABASE_URL; pass more with --pass-env\n'
      );
    });

    test('says it when the migrate command ends with 0 and made no tables', async () => {
      const outcome = await failed('true', { LANG: 'C' });

      expect(outcome.stderr).toContain('the migrate command made no tables');
      expect(outcome.stderr).toContain(
        linesOf(
          '  ended         exit code 0 at both',
          '  environment   PATH, LANG and DATABASE_URL; pass more with --pass-env'
        )
      );
      expect(outcome.message).toContain(
        'environment: PATH, LANG and DATABASE_URL; pass more with --pass-env.'
      );
    });
  });
});

// The tests that read the catalog through the CLI, which accepts PostgreSQL 15 to 18: on every
// major (as of 2026-11-25)
describePostgres(
  "the run's server, the catalog read through the CLI",
  () => {
    describe('bfloo gate, drift told by name', () => {
      test('tells a column renamed on the target as one removed and one added, never a rename', async () => {
        const { repo, shell, target } = await addingATable();
        await target.sql.query('ALTER TABLE users RENAME COLUMN email TO mail');

        const outcome = await gate(argsOf('--json'), repo, shell);
        const printed = JSON.parse(outcome.stdout);

        expect(outcome.exitCode).toBe(1);
        expect(printed.outcome).toBe('blocked');
        expect(printed.drift).toHaveLength(2);
        expect(printed.drift).toContainEqual(
          expect.objectContaining({
            type: 'column-removed',
            column: expect.objectContaining({ name: 'email' })
          })
        );
        expect(printed.drift).toContainEqual(
          expect.objectContaining({
            type: 'column-added',
            column: expect.objectContaining({ name: 'mail' })
          })
        );
      });

      test('tells a table renamed on the target as one removed and one added, never a rename', async () => {
        const { repo, shell, target } = await addingATable();
        await target.sql.query('ALTER TABLE users RENAME TO people');

        const outcome = await gate(argsOf('--json'), repo, shell);
        const types = JSON.parse(outcome.stdout).drift.map(
          (change: { type: string }) => change.type
        );

        expect(types.toSorted()).toEqual(['table-added', 'table-removed']);
      });

      test('passes a head that only warns: a table renamed is shown and never blocks', async () => {
        const { repo, shell } = await deploy(
          { 'migrations/001.sql': USERS },
          { 'migrations/002.sql': 'ALTER TABLE users RENAME TO people;' }
        );

        const outcome = await gate(argsOf('--json'), repo, shell);
        const printed = JSON.parse(outcome.stdout);

        expect(outcome.exitCode).toBe(0);
        expect(printed.outcome).toBe('passed');
        expect(printed.counts).toMatchObject({ danger: 0 });
        expect(printed.counts.warning).toBeGreaterThan(0);
      });

      test('tells a sequence default named after the table before it was renamed as drift', async () => {
        // The base creates `orders` directly (orders_id_seq); the target made it as `old_orders` and
        // renamed it, which leaves its default on old_orders_id_seq: another sequence by name, so
        // the default is not the same (as of 2026-12-10)
        const { repo, shell, target } = await deploy(
          { 'migrations/001.sql': 'CREATE TABLE orders (id bigserial);' },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );
        await target.sql.query('DROP TABLE orders');
        await target.sql.query('CREATE TABLE old_orders (id bigserial)');
        await target.sql.query('ALTER TABLE old_orders RENAME TO orders');

        const outcome = await gate(argsOf('--json'), repo, shell);
        const printed = JSON.parse(outcome.stdout);

        expect(printed.drift).toMatchObject([
          {
            type: 'column-changed',
            table: { namespace: 'public', name: 'orders' },
            column: { name: 'id' },
            fields: {
              default: {
                before: "nextval('public.orders_id_seq'::regclass)",
                after: "nextval('public.old_orders_id_seq'::regclass)"
              }
            }
          }
        ]);
        expect(outcome.exitCode).toBe(1);
      });

      test('lists the tables the target leaves out in the record, and gives no drift for them', async () => {
        const { repo, shell, target } = await addingATable();
        await target.sql.query('CREATE TABLE _prisma_migrations (id text PRIMARY KEY)');

        const outcome = await gate(argsOf('--json'), repo, shell);
        const printed = JSON.parse(outcome.stdout);

        expect(outcome.exitCode).toBe(0);
        expect(printed.drift).toEqual([]);
        expect(printed.left_out).toContainEqual({
          namespace: 'public',
          name: '_prisma_migrations',
          why: 'bookkeeping',
          tool: 'Prisma'
        });
      });
    });

    describe('bfloo gate, drift in indexes, constraints and enum types', () => {
      // The text of a blocked gate whose only drift is the given tree, over a head that adds `posts`
      function blockedBy(repo: string, drift: string[]): string {
        return linesOf(
          'bfloo gate · blocked · production has drifted from what main~1 deploys',
          '',
          `  production ≠ main~1 ${shortOf(repo, 'main~1')}  ✗ 1 difference`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          ...SCHEMAS_LINES,
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  Drift on production',
          ...drift.map((line) => `  ${line}`),
          '',
          '  Changes',
          '  + posts   table added',
          '',
          `  Next: put production right, or deploy what it holds. Nothing lets drift through. If production is not at main~1 ${shortOf(repo, 'main~1')}, give the commit deployed there with --deployed.`,
          '',
          ...FOOTER_LINES
        );
      }

      // A deploy whose base makes the given SQL after `users`, and whose head adds `posts`
      function baseWith(sql: string) {
        return deploy(
          { 'migrations/001.sql': `${USERS}\n${sql}` },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );
      }

      test('blocks a target that lacks an index the commit makes, telling it', async () => {
        const { repo, shell, target } = await baseWith(
          'CREATE INDEX users_email_idx ON users (email);'
        );
        await target.sql.query('DROP INDEX users_email_idx');

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(outcome.stderr).toBe('');
        expect(outcome.stdout).toBe(
          blockedBy(repo, ['users', '└─ ✗ users_email_idx   index missing on production'])
        );
      });

      test('blocks a target with a constraint the commit does not make, telling it', async () => {
        const { repo, shell, target } = await baseWith('');
        await target.sql.query('ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email)');

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(outcome.stderr).toBe('');
        expect(outcome.stdout).toBe(
          blockedBy(repo, ['users', '└─ ✗ users_email_key   unique constraint only on production'])
        );
      });

      // A deploy whose base makes a check of `users` over a limit of 3, and a target that holds it
      // with a limit of 4, so the one constant differs
      async function checkedAgainstAnotherLimit() {
        const deployed = await baseWith(
          'ALTER TABLE users ADD CONSTRAINT users_id_check CHECK (id > 3);'
        );
        await deployed.target.sql.query('ALTER TABLE users DROP CONSTRAINT users_id_check');
        await deployed.target.sql.query(
          'ALTER TABLE users ADD CONSTRAINT users_id_check CHECK (id > 4)'
        );
        return deployed;
      }

      test('blocks a target whose check holds another constant, naming it and the one expected', async () => {
        const { repo, shell } = await checkedAgainstAnotherLimit();

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(outcome.stderr).toBe('');
        expect(outcome.stdout).toBe(
          blockedBy(repo, [
            'users',
            '└─ ✗ users_id_check   check constraint differs: the constant 4 on production, 3 expected'
          ])
        );
      });

      test('writes each difference, with its kind and both sides, in the record’s drift', async () => {
        const { repo, shell } = await checkedAgainstAnotherLimit();

        const outcome = await gate(argsOf('--json'), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(JSON.parse(outcome.stdout).drift).toEqual([
          expect.objectContaining({
            type: 'constraint-changed',
            table: { namespace: 'public', name: 'users' },
            fields: ['definition'],
            differences: [{ part: 'check', kind: 'constant', before: '3', after: '4' }]
          })
        ]);
      });

      test('tells a check of another shape with an extension’s functions bare, whichever schema holds the extension', async () => {
        // pg_trgm sits in `ext` on the replay, which its migration puts it in, and in `public` on
        // the target, where the platform put it first; the check differs in its joiner
        const { repo, shell, target } = await deploy(
          {
            'migrations/001.sql': `${USERS}
              CREATE SCHEMA IF NOT EXISTS ext;
              CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA ext;
              SET search_path = "$user", public, ext;
              ALTER TABLE users ADD CONSTRAINT users_email_check
                CHECK (similarity(email, 'x') > 0.3 AND email <> '');`
          },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' },
          CONFIG,
          'CREATE EXTENSION pg_trgm SCHEMA public;'
        );
        await target.sql.query(`ALTER TABLE users DROP CONSTRAINT users_email_check;
          ALTER TABLE users ADD CONSTRAINT users_email_check
            CHECK (similarity(email, 'x') > 0.3 OR email <> '')`);

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(outcome.stdout).toContain(
          "users_email_check   check constraint differs: definition CHECK (((similarity(email, 'x'::text) > (0.3)::double precision) OR (email <> ''::text))) on production, CHECK (((similarity(email, 'x'::text) > (0.3)::double precision) AND (email <> ''::text))) expected"
        );
      });

      test('blocks a target whose enum type lacks a label the commit makes, telling it', async () => {
        const { repo, shell, target } = await baseWith(
          "CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy');"
        );
        // PostgreSQL cannot drop a label in place: the type is made again without one
        await target.sql.query('DROP TYPE mood');
        await target.sql.query("CREATE TYPE mood AS ENUM ('sad', 'ok')");

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(outcome.stderr).toBe('');
        expect(outcome.stdout).toBe(
          blockedBy(repo, ['type mood', '└─ ✗ happy   label missing on production'])
        );
      });

      // A deploy whose base makes `events` split by RANGE (created_at), and a target that holds it
      // split by LIST (region): a partitioned table's key cannot be changed in place, so the
      // target's table was made again
      async function splitByAnotherKey() {
        const deployed = await baseWith(
          'CREATE TABLE events (created_at date, region text) PARTITION BY RANGE (created_at);'
        );
        await deployed.target.sql.query('DROP TABLE events');
        await deployed.target.sql.query(
          'CREATE TABLE events (created_at date, region text) PARTITION BY LIST (region)'
        );
        return deployed;
      }

      test('blocks a target whose partitioned table is split by another key, telling both', async () => {
        const { repo, shell } = await splitByAnotherKey();

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(outcome.stderr).toBe('');
        expect(outcome.stdout).toBe(
          blockedBy(repo, [
            '✗ events   differs: split by LIST (region) on production, RANGE (created_at) expected'
          ])
        );
      });

      test('writes the key a target is split by, and the one expected, in the record’s drift', async () => {
        const { repo, shell } = await splitByAnotherKey();

        const outcome = await gate(argsOf('--json'), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(JSON.parse(outcome.stdout).drift).toEqual([
          {
            type: 'partition-key-changed',
            table: { namespace: 'public', name: 'events' },
            partition_key: { before: 'RANGE (created_at)', after: 'LIST (region)' },
            differences: [
              { part: 'key', kind: 'shape', before: 'RANGE (created_at)', after: 'LIST (region)' }
            ]
          }
        ]);
      });
    });

    describe('bfloo gate, the PostgreSQL it replayed on', () => {
      test('says the throwaway server’s own version in full in the footer and the record', async () => {
        const { repo, shell, throwaway } = await addingATable();
        const record = join(tempFolder(), 'record.json');

        const outcome = await run(['gate', ...argsOf('--record', record)], COMMANDS, {
          cwd: repo,
          shell
        });
        const version = await versionOf(throwaway.connection);

        expect(version).toMatch(new RegExp(`^${throwaway.connection.major}\\.\\d+$`));
        expect(render(outcome.stdout, 0)).toContain(`\n  Replayed on PostgreSQL ${version}.\n\n`);
        expect(JSON.parse(readFileSync(record, 'utf8')).engine_version).toBe(version);
      });

      test('replays on the major its target runs, which checkTarget gives it, and passes', async () => {
        const { repo, shell, target } = await addingATable();
        const record = join(tempFolder(), 'record.json');

        const outcome = await run(['gate', ...argsOf('--record', record)], COMMANDS, {
          cwd: repo,
          shell
        });

        // The target's major, not the default's: on any major but 16 a replay that took the
        // default would be refused as a throwaway of another major
        expect(outcome.exitCode).toBe(0);
        expect(render(outcome.stderr, 0)).toBe('');
        expect(render(outcome.stdout, 0)).toMatch(
          new RegExp(`\\n {2}Replayed on PostgreSQL ${target.connection.major}\\.\\d+\\.\\n`)
        );
        expect(JSON.parse(readFileSync(record, 'utf8')).engine_version).toMatch(
          new RegExp(`^${target.connection.major}\\.\\d+$`)
        );
      });

      test('says in one note line under the footer that the config names another major than the target runs, and replays on the target’s', async () => {
        const { repo, shell, target } = await addingATable();
        const other = otherMajor(target.connection.major);
        keyed(repo, other);

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toEndWith(
          linesOf(
            ...FOOTER_LINES,
            '',
            `  • bfloo/config.yaml says PostgreSQL ${other} for main; production runs ${target.connection.major}, which the gate replayed on. ${MANUAL_FOLDER}config.md`
          )
        );
      });

      test('starts the throwaway from the image the config gives its target’s database', async () => {
        // No address for the throwaway, so bfloo starts one with the fake docker, which records
        // the image it is asked to run and fails to start it
        const { repo, shell } = await addingATable();
        imaged(repo, 'supabase/postgres:17.12.0.002');
        const docker = fakeDocker('exit 1');
        const { BFLOO_REPLAY_DATABASE_URL: _given, ...others } = shell;

        const outcome = await gate(argsOf(), repo, {
          ...others,
          PATH: `${docker.folder}:${gitEnvironment().PATH}`
        });

        expect(outcome.exitCode).toBe(4);
        expect(docker.calls().join('\n')).toContain('supabase/postgres:17.12.0.002');
      });

      test('starts the image --engine-image names, before the config’s', async () => {
        const { repo, shell } = await addingATable();
        imaged(repo, 'supabase/postgres:17.12.0.002');
        const docker = fakeDocker('exit 1');
        const { BFLOO_REPLAY_DATABASE_URL: _given, ...others } = shell;

        await gate(argsOf('--engine-image', 'postgres:17-alpine'), repo, {
          ...others,
          PATH: `${docker.folder}:${gitEnvironment().PATH}`
        });

        expect(docker.calls().join('\n')).toContain('postgres:17-alpine');
        expect(docker.calls().join('\n')).not.toContain('supabase/postgres');
      });

      test('says in a note ending the footer that the config’s image was not used when a database is given', async () => {
        const { repo, shell } = await addingATable();
        imaged(repo, 'supabase/postgres:17.12.0.002');

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).not.toContain('on the image');
        expect(outcome.stdout).toEndWith(
          linesOf(
            ...FOOTER_LINES,
            '',
            `  • bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used. ${MANUAL_FOLDER}config.md`
          )
        );
      });

      test('says no such note when --engine-image was given', async () => {
        const { repo, shell } = await addingATable();
        imaged(repo, 'supabase/postgres:17.12.0.002');

        const outcome = await gate(argsOf('--engine-image', 'postgres:17-alpine'), repo, shell);

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).not.toContain('the image was not used');
        expect(outcome.stdout).toEndWith(linesOf(...FOOTER_LINES));
      });

      test('says nothing when the config names the major the target runs', async () => {
        const { repo, shell, target } = await addingATable();
        keyed(repo, target.connection.major);

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).not.toContain('bfloo/config.yaml says');
        expect(outcome.stdout).toEndWith(linesOf(...FOOTER_LINES));
      });

      test('says nothing, and keeps the record as it is, when the config has no key', async () => {
        const { repo, shell } = await addingATable();
        const record = join(tempFolder(), 'record.json');

        const outcome = await gate(argsOf('--record', record), repo, shell);

        expect(outcome.stdout).not.toContain('bfloo/config.yaml says');
        expect(Object.keys(JSON.parse(readFileSync(record, 'utf8'))).sort()).toEqual([
          'bfloo_version',
          'changes',
          'checked',
          'counts',
          'database',
          'deployed',
          'drift',
          'engine_version',
          'environment',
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
      });

      test('says in the record’s run that the major comes from the target’s database (as of 2026-11-30)', async () => {
        const { repo, shell } = await addingATable();

        const outcome = await gate(argsOf('--json'), repo, shell);

        expect(JSON.parse(outcome.stdout).run).toMatchObject({
          major_from: 'database',
          image: null,
          database: 'given'
        });
      });

      test('refuses --engine-version as an unknown option, as the database decides', async () => {
        const { repo, shell } = await addingATable();

        const outcome = await gate(argsOf('--engine-version', '17'), repo, shell);

        expect(outcome.exitCode).toBe(2);
        expect(outcome.stderr).toStartWith('✗ bfloo gate has no option --engine-version\n');
      });
    });

    describe('bfloo gate, an extension the platform keeps in a schema of its own', () => {
      // A deploy whose base turns `citext`, `uuid-ossp`, `pg_trgm` and `btree_gist` on and uses
      // their types, functions and operators in a table's columns, constraints (checks, a
      // foreign key between citext columns and an exclusion constraint) and indexes (a trigram
      // one, a partial one over a citext operator, one on a column of a domain over citext), and
      // three functions of its own, `norm` in a generated column, `fold` in a check and
      // `initials` in an index, on a target where the platform
      // installed the extensions in `extensions` first and put that schema on the database's
      // search_path, as Supabase does: the migration's CREATE EXTENSION does nothing there, and
      // installs them in `public` in the replay
      async function citextDeploy() {
        return await deploy(
          {
            'migrations/001.sql': `CREATE EXTENSION IF NOT EXISTS citext;
            CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
            CREATE EXTENSION IF NOT EXISTS pg_trgm;
            CREATE EXTENSION IF NOT EXISTS btree_gist;
            CREATE FUNCTION norm(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT lower($1)';
            CREATE FUNCTION fold(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT upper($1)';
            CREATE FUNCTION initials(text) RETURNS text LANGUAGE sql IMMUTABLE
              AS 'SELECT left($1, 1)';
            CREATE DOMAIN email_address AS citext;
            CREATE TABLE teams (handle citext PRIMARY KEY);
            CREATE TABLE users (
              id integer PRIMARY KEY,
              name text,
              email citext NOT NULL,
              tags citext[],
              uid uuid DEFAULT uuid_generate_v4(),
              slug text GENERATED ALWAYS AS (norm(name)) STORED,
              code citext,
              team citext REFERENCES teams (handle),
              grp text,
              during tsrange,
              contact email_address,
              CONSTRAINT users_code_filled CHECK (code <> ''::citext),
              CONSTRAINT users_name_alike CHECK (similarity(name, 'x') >= 0),
              CONSTRAINT users_name_folded CHECK (fold(name) <> ''),
              CONSTRAINT users_no_overlap EXCLUDE USING gist (grp WITH =, during WITH &&)
            );
            CREATE INDEX users_name_trgm ON users USING gin (name gin_trgm_ops);
            CREATE INDEX users_code_set ON users (id) WHERE code <> ''::citext;
            CREATE INDEX users_name_initials ON users (initials(name));
            CREATE INDEX users_contact ON users (contact);`
          },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' },
          CONFIG,
          `CREATE SCHEMA extensions; CREATE EXTENSION citext SCHEMA extensions;
          CREATE EXTENSION "uuid-ossp" SCHEMA extensions;
          CREATE EXTENSION pg_trgm SCHEMA extensions;
          CREATE EXTENSION btree_gist SCHEMA extensions;
          DO $$ BEGIN EXECUTE format(
            'ALTER DATABASE %I SET search_path = "$user", public, extensions', current_database()
          ); END $$;`
        );
      }

      test('passes when the type of a column sits in another schema on the target', async () => {
        const { repo, shell, target } = await citextDeploy();
        const where = await target.sql.query(`SELECT n.nspname FROM pg_extension e
          JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'citext'`);

        const outcome = await gate(argsOf(), repo, shell);

        expect(where.rows).toEqual([{ nspname: 'extensions' }]);
        expect(outcome).toMatchObject({ exitCode: 0, stderr: '' });
        expect(outcome.stdout).toContain('✓ no drift in what was checked');
      });

      test('still blocks a column whose type the target changed', async () => {
        const { repo, shell, target } = await citextDeploy();
        await target.sql.query('ALTER TABLE users ALTER COLUMN email TYPE text');

        const outcome = await gate(argsOf('--json'), repo, shell);
        const printed = JSON.parse(outcome.stdout);

        expect(outcome.exitCode).toBe(1);
        expect(printed.drift).toEqual([
          {
            type: 'column-changed',
            table: { namespace: 'public', name: 'users' },
            column: { name: 'email' },
            fields: { type: { before: 'public.citext', after: 'text' } },
            differences: [{ part: 'type', kind: 'type', before: 'public.citext', after: 'text' }],
            not_null: true
          }
        ]);
      });

      test('still blocks a function of the team’s own that the target moved to that schema', async () => {
        const { repo, shell, target } = await citextDeploy();
        await target.sql.query('ALTER FUNCTION public.norm(text) SET SCHEMA extensions');

        const outcome = await gate(argsOf('--json'), repo, shell);
        const printed = JSON.parse(outcome.stdout);

        expect(outcome.exitCode).toBe(1);
        expect(printed.drift).toEqual([
          {
            type: 'column-changed',
            table: { namespace: 'public', name: 'users' },
            column: { name: 'slug' },
            fields: { generated: { before: 'public.norm(name)', after: 'extensions.norm(name)' } },
            differences: [
              {
                part: 'generated',
                kind: 'calls',
                before: 'public.norm(text)',
                after: 'extensions.norm(text)'
              }
            ],
            generation: { kind: 'stored', expression: 'extensions.norm(name)', not_null: false }
          }
        ]);
      });

      test('still blocks a check over a function of the team’s own that the target moved', async () => {
        const { repo, shell, target } = await citextDeploy();
        await target.sql.query('ALTER FUNCTION public.fold(text) SET SCHEMA extensions');

        const outcome = await gate(argsOf('--json'), repo, shell);
        const printed = JSON.parse(outcome.stdout);
        // The record names the column the check covers, and carries no oid, no stored tree and no
        // oid of an index
        const checkWith = (definition: string) => ({
          name: 'users_name_folded',
          kind: 'check',
          definition,
          columns: ['name'],
          deferrable: false,
          deferred: false,
          validated: true,
          enforced: true,
          references: null,
          no_inherit: false
        });

        expect(outcome.exitCode).toBe(1);
        expect(printed.drift).toEqual([
          {
            type: 'constraint-changed',
            table: { namespace: 'public', name: 'users' },
            before: checkWith("CHECK ((public.fold(name) <> ''::text))"),
            after: checkWith("CHECK ((extensions.fold(name) <> ''::text))"),
            fields: ['definition'],
            differences: [
              {
                part: 'check',
                kind: 'calls',
                before: 'public.fold(text)',
                after: 'extensions.fold(text)'
              }
            ]
          }
        ]);
        // Not a key of an id or a stored tree anywhere in what the run printed
        expect(outcome.stdout).not.toMatch(/"(oid|check_stored|backing_index_oid|table_oid)"/);
      });

      test('still blocks an index over a function of the team’s own that the target moved', async () => {
        const { repo, shell, target } = await citextDeploy();
        await target.sql.query('ALTER FUNCTION public.initials(text) SET SCHEMA extensions');

        const outcome = await gate(argsOf('--json'), repo, shell);
        const printed = JSON.parse(outcome.stdout);

        // The record names the key as PostgreSQL prints it on the side it is read from, and carries
        // no oid and no stored tree
        const indexWith = (definition: string, key: string) => ({
          name: 'users_name_initials',
          definition,
          method: 'btree',
          unique: false,
          columns: [key],
          includes: [],
          nulls_not_distinct: false,
          valid: true,
          options: null
        });

        expect(outcome.exitCode).toBe(1);
        expect(printed.drift).toEqual([
          {
            type: 'index-changed',
            table: { namespace: 'public', name: 'users' },
            before: indexWith(
              'CREATE INDEX users_name_initials ON public.users USING btree (public.initials(name))',
              'public.initials(name)'
            ),
            after: indexWith(
              'CREATE INDEX users_name_initials ON public.users USING btree (extensions.initials(name))',
              'extensions.initials(name)'
            ),
            fields: ['definition'],
            differences: [
              {
                part: 'index',
                kind: 'calls',
                before: 'public.initials(text)',
                after: 'extensions.initials(text)'
              }
            ]
          }
        ]);
        // Not a key of an id or a stored tree anywhere in what the run printed
        expect(outcome.stdout).not.toMatch(
          /"(oid|expressions_stored|predicate_stored|key_names|include_names)"/
        );
      });
    });

    // Production once dropped an attribute of a composite type that the migrations never made
    // (as of 2026-12-11): a typed `ROW(…)` in its column default holds a place for it
    describe('bfloo gate, a row of a type that production dropped an attribute of', () => {
      // The base's first migration: the type `pair`, whole, and a table whose column defaults to a
      // row of it
      const PAIR_MIGRATION = `CREATE TYPE pair AS (a int, b text);
        CREATE TABLE t (id int, p pair DEFAULT ROW(1, 'x')::pair);`;

      // A deploy whose target made `pair` with the attribute `zz` and dropped it, and whose table
      // defaults to the row given, as production's history made them
      async function deployToADroppedAttribute(row: string) {
        const deployed = await deploy(
          { 'migrations/001.sql': PAIR_MIGRATION },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );
        await deployed.target.sql.query(`DROP TABLE t; DROP TYPE pair;
          CREATE TYPE pair AS (zz int, a int, b text); ALTER TYPE pair DROP ATTRIBUTE zz;
          CREATE TABLE t (id int, p pair DEFAULT ${row})`);
        return deployed;
      }

      test('passes a target whose row holds a place for the dropped attribute', async () => {
        const { repo, shell } = await deployToADroppedAttribute(`ROW(1, 'x')::pair`);

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome).toMatchObject({ exitCode: 0, stderr: '' });
        expect(outcome.stdout).toContain('✓ no drift in what was checked');
      });

      test('blocks the same target when its row holds another argument', async () => {
        const { repo, shell } = await deployToADroppedAttribute(`ROW(2, 'x')::pair`);

        const outcome = await gate(argsOf('--json'), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(JSON.parse(outcome.stdout).drift).toMatchObject([
          { type: 'column-changed', table: { name: 't' }, column: { name: 'p' } }
        ]);
      });
    });

    // PostgreSQL prints a `CASE` over several lines (`pg_get_expr`), and a row of the gate's tree
    // shows it on one, but for a line break inside a string, which is part of its value
    describe('bfloo gate, a generated column printed on several lines', () => {
      test('shows the expression on one line, the break in its string escaped', async () => {
        const { repo, shell, target } = await deploy(
          { 'migrations/001.sql': 'CREATE TABLE t (a int, g text);' },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );
        // Production made `g` a generated column, a `CASE` with a line break inside a string
        await target.sql.query(`DROP TABLE t; CREATE TABLE t (a int,
          g text GENERATED ALWAYS AS (CASE WHEN a > 0 THEN E'pos\\nitive' WHEN a < 0 THEN 'neg'
            ELSE 'nil' END) STORED)`);

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(outcome.stdout).toContain(
          "└─ ✗ g   differs: expression CASE WHEN (a > 0) THEN 'pos\\u000aitive'::text WHEN (a < 0) THEN 'neg'::text ELSE 'nil'::text END on production, none expected"
        );
      });
    });

    // A column that names no collation of its own follows its type's, so the drift of a column
    // says its type's change and a collation only where one is named or one type's differs
    describe('bfloo gate, the collation of a column', () => {
      // The gate's drift rows of a production that holds `production` where the replay of the
      // base's migration made `base`
      async function driftOf(base: string, production: string, ...more: string[]) {
        const { repo, shell, target } = await deploy(
          { 'migrations/001.sql': base },
          { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
        );
        await target.sql.query(production);
        return gate(argsOf(...more), repo, shell);
      }

      test('says a column moved from ltree to text by its type alone', async () => {
        const outcome = await driftOf(
          'CREATE EXTENSION ltree; CREATE TABLE t (path ltree);',
          'ALTER TABLE t ALTER path TYPE text USING path::text'
        );

        // The row ends with the type's clause: no collation clause follows it
        expect(outcome.stdout).toContain(
          '└─ ✗ path   differs: type text on production, public.ltree expected\n'
        );
      });

      test('says a collation the column names against the type’s own', async () => {
        const outcome = await driftOf(
          'CREATE TABLE t (a text);',
          'ALTER TABLE t ALTER a TYPE text COLLATE "C"'
        );

        expect(outcome.stdout).toContain(
          '└─ ✗ a   differs: collation "C" on production, none expected'
        );
      });

      test('says the collation a domain gives its column, as its type’s', async () => {
        const outcome = await driftOf(
          'CREATE DOMAIN d AS text; CREATE TABLE t (a d);',
          `DROP TABLE t; DROP DOMAIN d; CREATE DOMAIN d AS text COLLATE "C"; CREATE TABLE t (a d);`
        );

        expect(outcome.stdout).toContain(
          `└─ ✗ a   differs: collation "C" (its type's) on production, default (its type's) expected`
        );
      });

      test('gives the collation a domain gives its column in the record, the words as they are', async () => {
        const outcome = await driftOf(
          'CREATE DOMAIN d AS text; CREATE TABLE t (a d);',
          `DROP TABLE t; DROP DOMAIN d; CREATE DOMAIN d AS text COLLATE "C"; CREATE TABLE t (a d);`,
          '--json'
        );

        expect(JSON.parse(outcome.stdout).drift).toMatchObject([
          {
            type: 'column-changed',
            differences: [
              {
                part: 'collation',
                kind: 'collation',
                before: "default (its type's)",
                after: `"C" (its type's)`
              }
            ]
          }
        ]);
      });
    });

    // A production in an encoding but UTF8 stores a text constant as that encoding's bytes (as of
    // 2026-12-11): `é` is one byte in LATIN1 and two in UTF8, and the replay's database is in the
    // target's encoding, so the bytes are the same. Here the throwaway is given, in the target's
    // encoding; the one bfloo starts is made in it (`throwaway.docker.spec.ts`)
    describe('bfloo gate, a target that is not in UTF8', () => {
      // The base's first migration: a text default, a check, a `varchar` default and a `jsonb`
      // default, each holding a character a single-byte encoding stores in one byte
      const TEXTS = `CREATE TABLE t (
        id int PRIMARY KEY,
        note text DEFAULT 'héllo' CHECK (note <> 'é'),
        tag varchar(10) DEFAULT 'é',
        doc jsonb DEFAULT '{"k": "é"}'
      );`;

      // The head's migration, which only adds a table
      const ADDS = { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' };

      // A deploy of `TEXTS` to a target in the encoding given, to a throwaway in the encoding
      // given (the target's own when it is left out)
      function deployToEncoding(target: string, throwaway: string = target, head: Files = ADDS) {
        return deploy({ 'migrations/001.sql': TEXTS }, head, CONFIG, '', { target, throwaway });
      }

      // What the default of a column holds, as the server stores it: the text of its parse tree
      async function defaultsOf(database: { sql: Client }): Promise<string[]> {
        const { rows } = await database.sql.query<{ tree: string }>(
          "SELECT adbin::text AS tree FROM pg_attrdef WHERE adrelid = 't'::regclass ORDER BY adnum"
        );
        return rows.map(({ tree }) => tree);
      }

      test('stores `é` as one byte in a target in LATIN1 and as two in one in UTF8, so a replay in UTF8 would see drift', async () => {
        const latin1 = await deployToEncoding('LATIN1');
        const utf8 = await deployToEncoding('UTF8');

        const inLatin1 = await defaultsOf(latin1.target);
        const inUtf8 = await defaultsOf(utf8.target);

        // A server writes each byte as a C `char`: unsigned on ARM (233), signed on x86 (-23)
        expect(inLatin1.some((tree) => /:constvalue 5 \[ 20 0 0 0 (233|-23) \]/.test(tree))).toBe(
          true
        );
        expect(
          inUtf8.some((tree) => /:constvalue 6 \[ 24 0 0 0 (195|-61) (169|-87) \]/.test(tree))
        ).toBe(true);
      });

      test.each(['LATIN1', 'WIN1252'])(
        'passes a target in %s, as it is replayed in a database of the same encoding, which the footer says',
        async (encoding) => {
          const { repo, shell } = await deployToEncoding(encoding);

          const outcome = await gate(argsOf(), repo, shell);

          expect(outcome).toMatchObject({ exitCode: 0, stderr: '' });
          expect(outcome.stdout).toContain('✓ no drift in what was checked');
          expect(outcome.stdout).toContain(
            `  Replayed on PostgreSQL ${MASKED_VERSION}, in the encoding ${encoding}.\n`
          );
        }
      );

      test('blocks the same target in LATIN1 when a constant differs, as it does in UTF8', async () => {
        const { repo, shell, target } = await deployToEncoding('LATIN1');
        await target.sql.query("ALTER TABLE t ALTER COLUMN note SET DEFAULT 'èllo'");

        const outcome = await gate(argsOf('--json'), repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(JSON.parse(outcome.stdout).drift).toMatchObject([
          { type: 'column-changed', table: { name: 't' }, column: { name: 'note' } }
        ]);
      });

      test('fails the replay of a migration that holds a character LATIN1 can not, as it would fail production', async () => {
        const { repo, shell } = await deployToEncoding('LATIN1', 'LATIN1', {
          'migrations/002.sql': "INSERT INTO t (id, note) VALUES (1, '€');"
        });

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toContain('failed 002.sql: 22P05');
      });

      test('refuses a throwaway in UTF8 for a target in LATIN1, before any command runs', async () => {
        const { repo, shell, throwaway } = await deployToEncoding('LATIN1', 'UTF8');
        const ran = join(tempFolder(), 'ran');

        const outcome = await gate(argsWith(`echo ran > "${ran}"`), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toContain(
          '✗ bfloo gate could not be made: the throwaway database is in the encoding UTF8, and production is in LATIN1'
        );
        expect(outcome.stderr).toContain(
          `address   ${throwaway.connection.host}:${throwaway.connection.port}/${throwaway.connection.database}`
        );
        expect(outcome.stderr).toContain(
          'Next: give a database in the encoding LATIN1 in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
        );
        expect(existsSync(ran)).toBe(false);
      });

      test('refuses a throwaway in LATIN1 for a target in UTF8 the same way', async () => {
        const { repo, shell } = await deployToEncoding('UTF8', 'LATIN1');

        const outcome = await gate(argsOf('--json'), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(JSON.parse(outcome.stdout).problems[0]).toMatchObject({
          kind: 'no_database',
          message: expect.stringContaining(
            'the throwaway database is in the encoding LATIN1, and production is in UTF8'
          )
        });
      });

      test('says nothing of the encoding for a target in UTF8, whose footer is as it was', async () => {
        const { repo, shell } = await deployToEncoding('UTF8');

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain(`  Replayed on PostgreSQL ${MASKED_VERSION}.\n`);
      });
    });
  },
  { versions: 'every' }
);

// The rest of the command's tests, which depend on no version: once, on the primary major
describePostgres("the run's server", () => {
  describe('bfloo gate, a throwaway that is not to be used', () => {
    test('refuses the target as the throwaway when it is empty, writing nothing to it', async () => {
      const { repo, shell } = await addingATable();
      const empty = await freshDatabase();
      const same = {
        ...shell,
        BFLOO_REPLAY_DATABASE_URL: urlOf(empty.connection),
        PRODUCTION_DATABASE_URL: urlOf(empty.connection)
      };
      const before = await catalogOf(empty);

      const outcome = await refusedGate(argsOf(), repo, same);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toBe(
        linesOf(
          '✗ bfloo gate could not be made: the throwaway database is the target',
          '',
          '  variable   BFLOO_REPLAY_DATABASE_URL',
          '  target     main of production',
          '',
          '  Next: the replay runs migrations: set BFLOO_REPLAY_DATABASE_URL to a separate empty PostgreSQL database.'
        )
      );
      expect(outcome.wrote).toBe(false);
      expect(await catalogOf(empty)).toBe(before);

      expectNoAddress(outcome.stderr, empty.connection);
    });

    test('refuses the target as the throwaway as a no_database problem with --json', async () => {
      const { repo, shell, target } = await addingATable();
      const same = { ...shell, BFLOO_REPLAY_DATABASE_URL: shell.PRODUCTION_DATABASE_URL ?? '' };

      const outcome = await gate(argsOf('--json'), repo, same);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'no_database',
            message:
              'bfloo gate could not be made: the throwaway database is the target. variable: BFLOO_REPLAY_DATABASE_URL. target: main of production. The replay runs migrations: set BFLOO_REPLAY_DATABASE_URL to a separate empty PostgreSQL database.'
          }
        ]
      });

      expectNoAddress(outcome.stdout, target.connection);
    });

    test('says a throwaway that is not empty as a replay_failed problem, in text and in JSON', async () => {
      const { repo, shell } = await addingATable();
      const next = await freshDatabase();
      await next.sql.query('CREATE TABLE someone_elses (id integer)');
      const shellWith = { ...shell, BFLOO_REPLAY_DATABASE_URL: urlOf(next.connection) };

      const text = await refusedGate(argsOf(), repo, shellWith);
      const asJson = await gate(argsOf('--json'), repo, shellWith);

      expect(text.exitCode).toBe(4);
      expect(text.stderr).toStartWith(
        '✗ bfloo gate could not be made: the throwaway database is not empty\n'
      );
      expect(text.wrote).toBe(false);
      expect(JSON.parse(asJson.stdout)).toEqual({
        problems: [
          {
            kind: 'replay_failed',
            message: expect.stringContaining(
              'bfloo gate could not be made: the throwaway database is not empty. database: '
            )
          }
        ]
      });

      expectNoAddress(text.stderr + asJson.stdout, next.connection);
    });

    test('refuses a migrate command that made no tables, once it has read the target, writing no record', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await refusedGate(argsWith('true'), repo, shell);

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo gate could not be made: the migrate command made no tables',
          '',
          '  command       true',
          `  commits       main~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}`,
          '  ended         exit code 0 at both',
          '  environment   PATH and DATABASE_URL; pass more with --pass-env',
          '',
          '  Next: check that the command runs your migrations on the database in DATABASE_URL.',
          `  See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`
        ),
        wrote: false
      });
    });

    test('finishes the checklist after the two replays and the step that reads the target', async () => {
      const { repo, shell } = await addingATable();
      const shown = recordedProgress();

      await run(['gate', ...argsWith('true')], COMMANDS, {
        cwd: repo,
        shell,
        progress: shown.start
      });

      expect(shown.events).toEqual([
        'start transient checklist',
        'task Checking production…',
        'succeed Checked production',
        'task Using the database…',
        'succeed Used the database in BFLOO_REPLAY_DATABASE_URL',
        'task Running the migrations at main~1…',
        'succeed Ran the migrations at main~1',
        'task Running the migrations at main…',
        'succeed Ran the migrations at main',
        'task Reading production…',
        'succeed Read production',
        'finish'
      ]);
    });

    test('says a migrate command that made no tables as a replay_failed problem with --json, the variable it was given', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(
        argsWith('true', '--url-variable', 'MIGRATIONS_URL', '--json'),
        repo,
        shell
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'replay_failed',
            message: `bfloo gate could not be made: the migrate command made no tables. command: true. commits: main~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}. ended: exit code 0 at both. environment: PATH and MIGRATIONS_URL; pass more with --pass-env. Check that the command runs your migrations on the database in MIGRATIONS_URL. See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`
          }
        ]
      });
    });

    test('passes a first migration: nothing at the deployed commit, tables at the head', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/.keep': '' },
        { 'marker.txt': '', 'migrations/001.sql': USERS }
      );
      // The migrator runs only where the marker file is, which only the head holds
      const migrate = `if [ -f marker.txt ]; then ${MIGRATE}; fi`;

      const outcome = await gate(argsWith(migrate), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).toContain('table added');
    });

    test('says a migrate command that fails as a replay_failed problem, writing no record', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await refusedGate(argsWith('exit 3'), repo, shell);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).not.toBe('');
      expect(outcome.wrote).toBe(false);
    });

    test.each([
      { case: 'not an address', value: 'secret-pw not a url', said: 'BFLOO_REPLAY_DATABASE_URL' },
      {
        case: 'TLS that checks nothing on a remote server',
        value: 'postgresql://app:hunter2secret@db.example.com:5432/prod?sslmode=require',
        said: 'asks for TLS that checks nothing'
      }
    ])('says a throwaway address that is $case, without its value', async ({ value, said }) => {
      const { repo, shell } = await addingATable();

      const outcome = await refusedGate(argsOf(), repo, {
        ...shell,
        BFLOO_REPLAY_DATABASE_URL: value
      });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toContain(said);
      expect(outcome.stderr).not.toContain('hunter2secret');
      expect(outcome.stderr).not.toContain('secret-pw');
      expect(outcome.wrote).toBe(false);
    });
  });

  describe('bfloo gate, a repository with git submodules', () => {
    test('says it once above the version in the footer, and in the record, and still passes', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS },
        {
          'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);',
          '.gitmodules': '[submodule "lib"]\n\tpath = lib\n\turl = https://example.test/lib.git\n'
        }
      );
      const record = join(tempFolder(), 'record.json');

      const outcome = await gate(argsOf('--record', record), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain(
        `\n  ⚠ this repository has git submodules; the replay does not check them out, so migrations inside one are not run\n  Replayed on PostgreSQL ${MASKED_VERSION}.\n\n`
      );
      expect(outcome.stdout.split('git submodules')).toHaveLength(2);
      expect(JSON.parse(readFileSync(record, 'utf8')).submodules).toBe(true);
    });

    test('lists in the record’s run the git submodules whose commit moved between the base and the head', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' }
      );
      const record = join(tempFolder(), 'record.json');
      git(repo, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},vendor/lib`);
      git(repo, 'commit', '-q', '-m', 'adds a submodule');

      await gate(argsOf('--record', record), repo, shell);

      expect(JSON.parse(readFileSync(record, 'utf8')).run.submodules_moved).toEqual(['vendor/lib']);
    });

    test('records in the run whether a migration file changed between the deployed commit and the head (as of 2026-12-04)', async () => {
      const readme = await deploy(
        { 'migrations/001.sql': USERS, 'README.md': 'one' },
        { 'README.md': 'two' }
      );
      const migration = await deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'CREATE VIEW everyone AS SELECT id FROM users;' }
      );
      const readmeRecord = join(tempFolder(), 'record.json');
      const migrationRecord = join(tempFolder(), 'record.json');

      await gate(argsOf('--record', readmeRecord), readme.repo, readme.shell);
      await gate(argsOf('--record', migrationRecord), migration.repo, migration.shell);

      expect(JSON.parse(readFileSync(readmeRecord, 'utf8')).run.migration_files_changed).toBe(
        false
      );
      expect(JSON.parse(readFileSync(migrationRecord, 'utf8')).run.migration_files_changed).toBe(
        true
      );
    });

    test('says nothing of submodules for a repository with none, and records false', async () => {
      const { repo, shell } = await addingATable();
      const record = join(tempFolder(), 'record.json');

      const outcome = await gate(argsOf('--record', record), repo, shell);

      expect(outcome.stdout).not.toContain('submodules');
      expect(JSON.parse(readFileSync(record, 'utf8')).submodules).toBe(false);
    });
  });

  describe('bfloo gate, two runs on one throwaway address', () => {
    test('refuses the second while the first holds the database, and runs again once it ends', async () => {
      const { repo, shell, throwaway } = await addingATable();
      const held = await holdingThrowaway(throwaway.connection);

      const refused = await refusedGate(argsOf(), repo, shell);
      await held.release();
      const freed = await gate(argsOf(), repo, shell);

      expect(refused.exitCode).toBe(4);
      expect(refused.stdout).toBe('');
      expect(refused.stderr).toBe(
        linesOf(
          '✗ bfloo gate could not be made: another bfloo run is using the throwaway database',
          '',
          `  address   ${throwaway.connection.host}:${throwaway.connection.port}/${throwaway.connection.database}`,
          '',
          '  Next: give each run its own database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
        )
      );
      expect(refused.wrote).toBe(false);
      expect(freed.exitCode).toBe(0);
    });
  });

  describe('bfloo gate, its other problems', () => {
    test('says a head that names no commit, ending with 4 and writing nothing', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await refusedGate(
        ['--env', 'production', '--deployed', 'main~1', '--head', 'nowhere', '--migrate', MIGRATE],
        repo,
        shell
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).toStartWith(
        "✗ bfloo gate could not be made: 'nowhere' names no commit here\n\n  ref      nowhere\n  option   --head\n"
      );
      expect(outcome.wrote).toBe(false);
    });

    test('says a folder with a config outside a git repository is in none', async () => {
      const { shell } = await addingATable();
      const folder = tempFolder();
      writeFiles(folder, { 'bfloo/config.yaml': CONFIG });

      const outcome = await refusedGate(argsOf(), folder, shell);

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo gate could not be made: this folder is in no git repository',
          '',
          '  folder   .',
          '',
          '  Next: run it inside the repository of the migrations.'
        ),
        wrote: false
      });
    });

    test('says the target first when it is not set and there is no repository either', async () => {
      const { shell } = await addingATable();
      const { PRODUCTION_DATABASE_URL: _unset, ...without } = shell;
      const folder = tempFolder();
      writeFiles(folder, { 'bfloo/config.yaml': CONFIG });
      const shown = recordedProgress();

      const outcome = await run(['gate', ...argsOf()], COMMANDS, {
        cwd: folder,
        shell: without,
        progress: shown.start
      });

      expect(outcome.exitCode).toBe(4);
      expect(render(outcome.stderr, 0)).toContain('PRODUCTION_DATABASE_URL (not set)');
      expect(render(outcome.stderr, 0)).not.toContain('git repository');
      expect(shown.events).toEqual([]);
    });

    test('says a config with problems, ending with 4 and writing nothing', async () => {
      const { shell } = await addingATable();
      const folder = tempFolder();
      writeFiles(folder, { 'bfloo/config.yaml': 'databases: 3\n' });

      const outcome = await refusedGate(argsOf(), folder, shell);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stdout).toBe('');
      expect(outcome.stderr).not.toBe('');
      expect(outcome.wrote).toBe(false);
    });

    test('says a target that cannot be reached, writing no record', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await refusedGate(argsOf(), repo, {
        ...shell,
        PRODUCTION_DATABASE_URL: `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`
      });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.wrote).toBe(false);
    });

    test('says a record that cannot be written as a write_failed problem with --json', async () => {
      const { repo, shell } = await addingATable();
      const missing = join(tempFolder(), 'no-such-folder', 'record.json');

      const outcome = await gate(argsOf('--json', '--record', missing), repo, shell);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'write_failed',
            message: `bfloo gate could not write ${missing}. why: nothing is at that path. Check that the folder exists and can be written to, then run it again.`
          }
        ]
      });
    });
  });

  describe('bfloo gate, the options that reach the replay', () => {
    test('runs the install command before the migrate command in each checkout', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(
        argsWith(`test -f installed && ${MIGRATE}`, '--install', 'touch installed', '--json'),
        repo,
        shell
      );

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).outcome).toBe('passed');
    });

    test('gives the tool the variable --url-variable names', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(
        argsWith(`${MIGRATE} APP_DB`, '--url-variable', 'APP_DB', '--json'),
        repo,
        shell
      );

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).outcome).toBe('passed');
    });
  });

  describe('bfloo gate, its progress', () => {
    test('shows a checklist: production checked, the database used, the migrations at each commit, production read', async () => {
      const { repo, shell } = await addingATable();
      const shown = recordedProgress();

      await run(['gate', ...argsOf()], COMMANDS, { cwd: repo, shell, progress: shown.start });

      expect(shown.events).toEqual([
        'start transient checklist',
        'task Checking production…',
        'succeed Checked production',
        'task Using the database…',
        'succeed Used the database in BFLOO_REPLAY_DATABASE_URL',
        'task Running the migrations at main~1…',
        'succeed Ran the migrations at main~1',
        'task Running the migrations at main…',
        'succeed Ran the migrations at main',
        'task Reading production…',
        'succeed Read production',
        'finish'
      ]);
    });

    test('fails the step that stops, reads nothing after it, and finishes', async () => {
      const { repo, shell } = await addingATable();
      const shown = recordedProgress();

      const outcome = await run(['gate', ...argsOf('--install', 'exit 1')], COMMANDS, {
        cwd: repo,
        shell,
        progress: shown.start
      });

      expect(shown.events.slice(-3)).toEqual([
        'task Running the migrations at main~1…',
        'fail The migrations at main~1 failed',
        'finish'
      ]);
      // A blank line first, which sets the error apart from the checklist above it
      expect(render(outcome.stderr, 0)).toStartWith(
        '\n✗ bfloo gate could not be made: the install command failed at the deployed commit\n'
      );
    });

    test('names the head by the branch for a head left out, in the step and in the report', async () => {
      const { repo, shell } = await addingATable();
      const shown = recordedProgress();

      const outcome = await run(
        ['gate', '--env', 'production', '--deployed', 'main~1', '--migrate', MIGRATE],
        COMMANDS,
        { cwd: repo, shell, progress: shown.start }
      );

      expect(shown.events).toContain('succeed Ran the migrations at main');
      expect(render(outcome.stdout, 0)).toContain(`──▶ main ${shortOf(repo, 'main')}\n`);
    });

    test('fails the first step and finishes when the target cannot be reached, running nothing', async () => {
      const { repo, shell } = await addingATable();
      const shown = recordedProgress();

      await run(['gate', ...argsOf()], COMMANDS, {
        cwd: repo,
        shell: {
          ...shell,
          PRODUCTION_DATABASE_URL: `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`
        },
        progress: shown.start
      });

      expect(shown.events).toEqual([
        'start transient checklist',
        'task Checking production…',
        'fail Could not check production',
        'finish'
      ]);
    });

    test('fails a line of its own when the replay stops before the first run, and finishes', async () => {
      const { repo, shell } = await addingATable();
      const next = await freshDatabase();
      await next.sql.query('CREATE TABLE someone_elses (id integer)');
      const shown = recordedProgress();

      await run(['gate', ...argsOf()], COMMANDS, {
        cwd: repo,
        shell: { ...shell, BFLOO_REPLAY_DATABASE_URL: urlOf(next.connection) },
        progress: shown.start
      });

      expect(shown.events).toEqual([
        'start transient checklist',
        'task Checking production…',
        'succeed Checked production',
        'task Using the database…',
        'succeed Used the database in BFLOO_REPLAY_DATABASE_URL',
        'task Preparing the replay…',
        'fail Could not prepare the replay',
        'finish'
      ]);
    });

    test('starts none with --json, whose line is for a program', async () => {
      const { repo, shell } = await addingATable();
      const shown = recordedProgress();

      await run(['gate', ...argsOf('--json')], COMMANDS, {
        cwd: repo,
        shell,
        progress: shown.start
      });

      expect(shown.events).toEqual([]);
    });

    test('starts none when the target is refused before the replay', async () => {
      const { repo, shell } = await addingATable();
      const { PRODUCTION_DATABASE_URL: _unset, ...without } = shell;
      const shown = recordedProgress();

      await run(['gate', ...argsOf()], COMMANDS, {
        cwd: repo,
        shell: without,
        progress: shown.start
      });

      expect(shown.events).toEqual([]);
    });
  });

  describe('bfloo gate, the accepted dangers it reads', () => {
    // A migration that only adds a table, so a gate passes unless the file stops it
    const POSTS = 'CREATE TABLE posts (id integer PRIMARY KEY);';

    // What a gate of a deploy ends with when the file at the head is bad, and where the migrator
    // ran: the file as `bfloo/accepted-dangers.yaml` in the project's folder
    async function withFile(text: string | undefined, more: Files = {}) {
      const deployed = await deploy(
        { 'migrations/001.sql': USERS },
        {
          'migrations/002.sql': POSTS,
          ...(text === undefined ? {} : { 'bfloo/accepted-dangers.yaml': text }),
          ...more
        }
      );
      const where = join(tempFolder(), 'where');
      return { ...deployed, where, shell: { ...deployed.shell, WHERE: where } };
    }

    test('ends with 4 before the throwaway database is used or any migration runs, listing every problem', async () => {
      const { repo, shell, where, throwaway } = await withFile(BAD_TEXT);

      const outcome = await refusedGate(argsOf(), repo, shell);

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
        wrote: false
      });
      expect(existsSync(where)).toBe(false);

      const tables = await throwaway.sql.query(
        "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public'"
      );

      expect(tables.rowCount).toBe(0);
    });

    test('says them as problems of the kind invalid_acceptances with --json, at the same exit code', async () => {
      const { repo, shell } = await withFile(BAD_TEXT);

      const outcome = await gate(argsOf('--json'), repo, shell);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout).problems).toEqual([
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
      ]);
    });

    test('checks the target first: a target that cannot be reached is what is said, not the file', async () => {
      const { repo, shell } = await withFile(BAD_TEXT);

      const outcome = await gate(argsOf('--json'), repo, {
        ...shell,
        PRODUCTION_DATABASE_URL: `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`
      });

      expect(JSON.parse(outcome.stdout).problems.map(({ kind }: { kind: string }) => kind)).toEqual(
        ['target_failed']
      );
    });

    test('finishes its checklist after the target’s step, before the file’s problems are said', async () => {
      const { repo, shell } = await withFile(BAD_TEXT);
      const shown = recordedProgress();

      const outcome = await run(['gate', ...argsOf()], COMMANDS, {
        cwd: repo,
        shell,
        progress: shown.start
      });

      expect(shown.events).toEqual([
        'start transient checklist',
        'task Checking production…',
        'succeed Checked production',
        'finish'
      ]);
      expect(outcome.exitCode).toBe(4);
    });

    test.each([
      ['a sound file', SOUND_TEXT],
      ['a file that accepts nothing', 'dangers: []\n'],
      ['no file', undefined]
    ])('passes with %s', async (_, text) => {
      const { repo, shell } = await withFile(text);

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(0);
    });

    test('does not read a bad file that is in the working folder but not committed at the head', async () => {
      const { repo, shell } = await withFile(undefined);
      writeFiles(repo, { 'bfloo/accepted-dangers.yaml': BAD_TEXT });

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(0);
    });

    test('reads the file at the commit being deployed: a bad one at the deployed commit alone is not read', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS, 'bfloo/accepted-dangers.yaml': BAD_TEXT },
        { 'migrations/002.sql': POSTS, 'bfloo/accepted-dangers.yaml': 'dangers: []\n' }
      );

      expect((await gate(argsOf(), repo, shell)).exitCode).toBe(0);
    });

    test('reads the file of the project the config is in, when it is in a subfolder', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS, 'apps/api/bfloo/config.yaml': CONFIG },
        {
          'migrations/002.sql': POSTS,
          'bfloo/accepted-dangers.yaml': BAD_TEXT,
          'apps/api/bfloo/accepted-dangers.yaml': 'dangers: []\n'
        }
      );

      expect((await gate(argsOf(), join(repo, 'apps/api'), shell)).exitCode).toBe(0);

      const fromRoot = await gate(argsOf(), repo, shell);

      expect(fromRoot.exitCode).toBe(4);
      expect(fromRoot.stderr).toStartWith('✗ bfloo/accepted-dangers.yaml has 2 problems\n');
    });

    test('reads the file of the project the config is in, not of a nearer folder with a bfloo folder', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS },
        {
          'migrations/002.sql': POSTS,
          'bfloo/accepted-dangers.yaml': 'dangers: []\n',
          'web/bfloo/accepted-dangers.yaml': BAD_TEXT
        }
      );

      expect((await gate(argsOf(), join(repo, 'web'), shell)).exitCode).toBe(0);
    });

    test('shows the file from where gate runs, for a project in a subfolder', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS, 'apps/api/bfloo/config.yaml': CONFIG },
        { 'migrations/002.sql': POSTS, 'apps/api/bfloo/accepted-dangers.yaml': BAD_TEXT }
      );

      const outcome = await gate(argsOf(), join(repo, 'apps/api'), shell);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toStartWith('✗ bfloo/accepted-dangers.yaml has 2 problems\n');
    });

    test('checks the database an entry names against the config’s, with the nearest', async () => {
      const wrong = await withFile(`${SOUND_TEXT}    database: analitics\n`);
      const right = await withFile(`${SOUND_TEXT}    database: analytics\n`);

      const refused = await gate(argsOf(), wrong.repo, wrong.shell);

      expect(refused.exitCode).toBe(4);
      expect(refused.stderr).toContain(
        "'analitics' isn't one of the databases in bfloo/config.yaml: did you mean analytics?"
      );
      expect((await gate(argsOf(), right.repo, right.shell)).exitCode).toBe(0);
    });
  });

  describe('bfloo gate, the dangers the file accepts', () => {
    // An entry that accepts the drop of `users.email`, on line 2 of the file, with more under it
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

    // A deploy that drops `users.email` with the file as the head commit holds it
    function droppingWith(file: string) {
      return deploy(
        { 'migrations/001.sql': USERS },
        {
          'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;',
          'bfloo/accepted-dangers.yaml': file
        }
      );
    }

    test('lets the danger through, yellow, naming the file and the line of the entry', async () => {
      const { repo, shell } = await droppingWith(entryFor('email'));

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stderr).toBe('');
      expect(outcome.stdout).toStartWith('bfloo gate · passed · 1 danger accepted\n');
      expect(outcome.stdout).toContain('  1 change   ✗ 1 danger (1 accepted)');
      expect(outcome.stdout).toContain(
        '  └─ ✗ email   dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:2)  column-dropped\n'
      );
      expect(outcome.stdout).not.toContain('Next:');
    });

    test('says in the record which entry accepted the danger, and the database', async () => {
      const { repo, shell } = await droppingWith(entryFor('email', ['    database: main']));

      const outcome = await gate(argsOf('--json'), repo, shell);
      const printed = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(0);
      expect(printed.outcome).toBe('passed');
      expect(printed.database).toBe('main');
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
      expect(printed.counts.accepted).toBe(1);
    });

    // A deploy that drops `users.email` where the commit deployed already holds the entry for it
    function droppingAgain() {
      return deploy(
        { 'migrations/001.sql': USERS, 'bfloo/accepted-dangers.yaml': entryFor('email') },
        { 'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;' }
      );
    }

    test('lets an entry the deployed commit already holds through, yellow, as accepted earlier with a note', async () => {
      const { repo, shell } = await droppingAgain();

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toStartWith('bfloo gate · passed · 1 danger accepted earlier\n');
      expect(outcome.stdout).toContain(
        '  └─ ✗ email   dropped: its data is lost (accepted earlier, bfloo/accepted-dangers.yaml:2)  column-dropped\n' +
          '               the entry was already deployed: check that its reason still holds\n'
      );
    });

    test('says in the record that the deployed commit’s entry is not new', async () => {
      const { repo, shell } = await droppingAgain();

      const outcome = await gate(argsOf('--json'), repo, shell);
      const printed = JSON.parse(outcome.stdout);

      expect(printed.outcome).toBe('passed');
      expect(printed.findings[0].accepted).toEqual({
        by: 'file',
        match: 'exact',
        entry: {
          path: 'bfloo/accepted-dangers.yaml',
          line: 2,
          reason: 'Unused since March.',
          new: false
        }
      });
    });

    test('says an earlier entry, a new one and the flag together in the verdict', async () => {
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
        '    reason: Added with this change.',
        ''
      ].join('\n');
      const { repo, shell } = await deploy(
        {
          'migrations/001.sql': `${USERS}\nALTER TABLE users ADD COLUMN nick text;\nALTER TABLE users ADD COLUMN age integer;`,
          'bfloo/accepted-dangers.yaml': entryFor('email')
        },
        {
          'migrations/002.sql':
            'ALTER TABLE users DROP COLUMN email;\nALTER TABLE users DROP COLUMN nick;\nALTER TABLE users DROP COLUMN age;',
          'bfloo/accepted-dangers.yaml': both
        }
      );

      const outcome = await gate(argsOf('--accept-danger'), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toStartWith(
        'bfloo gate · passed · 3 dangers accepted, 1 of them earlier\n'
      );
      expect(outcome.stdout).toContain('(accepted earlier, bfloo/accepted-dangers.yaml:2)');
      expect(outcome.stdout).toContain('(accepted, bfloo/accepted-dangers.yaml:7)');
      expect(outcome.stdout).toContain('(accepted, --accept-danger)');
      expect(outcome.stdout.match(/the entry was already deployed/g)).toHaveLength(1);
    });

    test('says the file for the danger it accepts and the flag for the rest, as each row and the verdict', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': `${USERS}\nALTER TABLE users ADD COLUMN nick text;` },
        {
          'migrations/002.sql':
            'ALTER TABLE users DROP COLUMN email;\nALTER TABLE users DROP COLUMN nick;',
          'bfloo/accepted-dangers.yaml': entryFor('email')
        }
      );

      const outcome = await gate(argsOf('--accept-danger'), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toStartWith('bfloo gate · passed · 2 dangers accepted\n');
      expect(outcome.stdout).toContain('(accepted, bfloo/accepted-dangers.yaml:2)');
      expect(outcome.stdout).toContain('(accepted, --accept-danger)');
    });

    test('names the file for a danger it accepts even when --accept-danger is given', async () => {
      const { repo, shell } = await droppingWith(entryFor('email'));

      const outcome = await gate(argsOf('--accept-danger', '--json'), repo, shell);

      expect(JSON.parse(outcome.stdout).findings).toMatchObject([{ accepted: { by: 'file' } }]);
    });

    test('blocks on drift whatever the file accepts', async () => {
      const { repo, shell, target } = await droppingWith(entryFor('email'));
      await target.sql.query('ALTER TABLE users ADD COLUMN nick text');

      const outcome = await gate(argsOf('--json'), repo, shell);
      const printed = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(1);
      expect(printed.outcome).toBe('blocked');
      expect(printed.drift).toMatchObject([{ type: 'column-added' }]);
      expect(printed.findings).toMatchObject([{ accepted: { by: 'file' } }]);
    });

    test('blocks a danger an entry for another database leaves, with the entry to paste', async () => {
      const { repo, shell } = await droppingWith(entryFor('email', ['    database: analytics']));

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stdout).toStartWith('bfloo gate · blocked · 1 danger is not accepted\n');
      expect(outcome.stdout).toContain('    database: main\n');
      expect(outcome.stdout).toContain(
        '  └─ ✗ email   dropped: its data is lost  column-dropped\n' +
          '               bfloo/accepted-dangers.yaml:2 accepts this for the database analytics; this run checks main\n'
      );
      expect(outcome.stdout).not.toContain('did you mean');
    });

    test('leaves the database out of the entry to paste when the config has only one', async () => {
      const oneDatabase = CONFIG.replace('  analytics: { schemas: [public] }\n', '').replace(
        '      analytics: { url: { env: ANALYTICS_DATABASE_URL } }\n',
        ''
      );
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;' },
        oneDatabase
      );

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stdout).toContain('\n  - code: column-dropped\n');
      expect(outcome.stdout).toContain(`    reason: <why it is safe>\n${RULE}\n\n`);
      expect(outcome.stdout).not.toContain('database:');
    });

    test('blocks a danger an entry nearly names by a name, with the note that the commit deployed has the other name', async () => {
      const { repo, shell } = await droppingWith(entryFor('emial'));

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stdout).toContain(
        '  └─ ✗ email   dropped: its data is lost  column-dropped\n' +
          `               bfloo/accepted-dangers.yaml:2 accepts it as emial; the commit deployed, main~1 ${shortOf(repo, 'main~1')}, has it as email: accept it under that name for this deploy\n`
      );
      expect(outcome.stdout).toContain(
        '  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml in a pull request.'
      );
    });

    test('says the file is new in the next step only when the head commit holds none', async () => {
      const none = await deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;' }
      );
      const held = await droppingWith(entryFor('emial'));

      expect((await gate(argsOf(), none.repo, none.shell)).stdout).toContain(
        `create bfloo/accepted-dangers.yaml with these lines in a pull request.\n\n${RULE}\ndangers:\n  - code: column-dropped\n`
      );
      expect((await gate(argsOf(), held.repo, held.shell)).stdout).not.toContain('create bfloo');
    });

    test('hints that the file has changes not committed, just above the next step, the head checked out', async () => {
      const { repo, shell } = await droppingWith(entryFor('emial'));
      writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), entryFor('email'));

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stdout).toContain(
        `\n  • bfloo/accepted-dangers.yaml has changes that are not committed: the gate reads the commit (main ${shortOf(repo, 'main')})\n\n  • A danger blocks even when its count is 0: rows can change before the migration runs\n  Next: fix the danger`
      );
    });

    test('hints at a file deleted from the working folder', async () => {
      const deleted = await droppingWith(entryFor('emial'));
      rmSync(join(deleted.repo, 'bfloo/accepted-dangers.yaml'));

      const outcome = await gate(argsOf(), deleted.repo, deleted.shell);

      expect(outcome.stdout).toContain(
        'bfloo/accepted-dangers.yaml has changes that are not committed: the gate reads the commit'
      );
    });

    test('hints at a file the head commit lacks that is in the working folder, untracked', async () => {
      const untracked = await deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'ALTER TABLE users DROP COLUMN email;' }
      );
      writeFiles(untracked.repo, { 'bfloo/accepted-dangers.yaml': entryFor('email') });

      const outcome = await gate(argsOf(), untracked.repo, untracked.shell);

      expect(outcome.stdout).toContain(
        'bfloo/accepted-dangers.yaml has changes that are not committed: the gate reads the commit'
      );
    });

    test('hints at nothing when the file is as the commit holds it', async () => {
      const { repo, shell } = await droppingWith(entryFor('emial'));

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.stdout).not.toContain('not committed');
    });

    test('hints at nothing when the head is a commit other than the one checked out', async () => {
      const { repo, shell } = await droppingWith(entryFor('emial'));
      commitFiles(repo, { 'README.md': 'later\n' });
      writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), entryFor('email'));
      const args = [
        '--env',
        'production',
        '--deployed',
        'main~2',
        '--head',
        'main~1',
        '--migrate',
        MIGRATE
      ];

      const outcome = await gate(args, repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stdout).not.toContain('not committed');
    });

    test('hints at nothing with --json, and the record does not hold the hint', async () => {
      const { repo, shell } = await droppingWith(entryFor('emial'));
      writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), entryFor('email'));

      const outcome = await gate(argsOf('--json'), repo, shell);

      expect(outcome.stdout).not.toContain('not committed');
      expect(JSON.parse(outcome.stdout).outcome).toBe('blocked');
    });
  });

  describe('bfloo gate, a deploy that spans several pull requests', () => {
    // A file of accepted dangers with one entry on line 2: a drop of a column of `users`
    const dropOf = (column: string) =>
      [
        'dangers:',
        '  - code: column-dropped',
        '    schema: public',
        '    table: users',
        `    column: ${column}`,
        '    reason: Unused since March.',
        ''
      ].join('\n');

    // A file with one entry for the type change of `users.amount` to numeric(12,2), from `from`
    // (bfloo cannot tell what that change does, so its code is the unknown one)
    const widenFrom = (from: string) =>
      [
        'dangers:',
        '  - code: type-changed-unknown',
        '    schema: public',
        '    table: users',
        '    column: amount',
        `    from: ${from}`,
        '    to: numeric(12,2)',
        '    reason: Every amount fits two decimals.',
        ''
      ].join('\n');

    // A deploy of two pull requests merged one after the other since the deployed commit, which
    // is `main~2`; the target holds what the base makes
    async function acrossTwoPulls(base: Files, first: Files, second: Files) {
      const made = await deploy(base, first);
      commitFiles(made.repo, second);
      return made;
    }

    // The arguments of a gate from the deployed commit `main~2` to `main`, with more after them
    function argsAcross(...more: string[]): string[] {
      return [
        '--env',
        'production',
        '--deployed',
        'main~2',
        '--head',
        'main',
        '--migrate',
        MIGRATE,
        ...more
      ];
    }

    // Case A: one pull request renames `nick` to `nickname`, the next drops `nickname` with an
    // entry for `nickname`
    const NICK = {
      'migrations/001.sql': 'CREATE TABLE users (id integer PRIMARY KEY, nick text);'
    };
    const RENAME = { 'migrations/002.sql': 'ALTER TABLE users RENAME COLUMN nick TO nickname;' };
    const dropping = (file: string) => ({
      'migrations/003.sql': 'ALTER TABLE users DROP COLUMN nickname;',
      'bfloo/accepted-dangers.yaml': file
    });

    // Case B: one pull request changes `amount` from integer to bigint, the next from bigint to
    // numeric(12,2) with an entry that says `from: bigint`
    const AMOUNT = {
      'migrations/001.sql': 'CREATE TABLE users (id integer PRIMARY KEY, amount integer);'
    };
    const TO_BIGINT = {
      'migrations/002.sql': 'ALTER TABLE users ALTER COLUMN amount TYPE bigint;'
    };
    const widening = (file: string) => ({
      'migrations/003.sql': 'ALTER TABLE users ALTER COLUMN amount TYPE numeric(12,2);',
      'bfloo/accepted-dangers.yaml': file
    });

    test('blocks a column renamed and then dropped, naming the entry’s name and the deployed commit’s', async () => {
      const { repo, shell } = await acrossTwoPulls(NICK, RENAME, dropping(dropOf('nickname')));

      const outcome = await gate(argsAcross(), repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stdout).toStartWith('bfloo gate · blocked · 1 danger is not accepted\n');
      expect(outcome.stdout).toContain(
        '  └─ ✗ nick   dropped: its data is lost  column-dropped\n' +
          `              bfloo/accepted-dangers.yaml:2 accepts it as nickname; the commit deployed, main~2 ${shortOf(repo, 'main~2')}, has it as nick: accept it under that name for this deploy\n`
      );
      expect(outcome.stdout).toContain('    column: nick\n');
      expect(outcome.stdout).not.toContain('did you mean');
    });

    test('passes it when an entry names the column as the deployed commit has it, beside the other', async () => {
      const both = `${dropOf('nickname')}${dropOf('nick').replace('dangers:\n', '')}`;
      const { repo, shell } = await acrossTwoPulls(NICK, RENAME, dropping(both));

      const outcome = await gate(argsAcross(), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain(
        '(accepted, bfloo/accepted-dangers.yaml:7)  column-dropped\n'
      );
    });

    test('blocks a type changed twice when the entry names another final type, as a near miss on to', async () => {
      const file = widenFrom('bigint').replace('numeric(12,2)', 'numeric(10,2)');
      const { repo, shell } = await acrossTwoPulls(AMOUNT, TO_BIGINT, widening(file));

      const outcome = await gate(argsAcross(), repo, shell);

      expect(outcome.exitCode).toBe(1);
      expect(outcome.stdout).toContain(
        "bfloo/accepted-dangers.yaml:2 names 'numeric(10,2)': did you mean numeric(12,2)?\n"
      );
    });

    test('passes a type changed twice by an entry for the second change, by its final type, in the row and the record', async () => {
      const { repo, shell } = await acrossTwoPulls(
        AMOUNT,
        TO_BIGINT,
        widening(widenFrom('bigint'))
      );
      const record = join(tempFolder(), 'record.json');

      const outcome = await gate(argsAcross('--record', record), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toStartWith('bfloo gate · passed · 1 danger accepted\n');
      expect(outcome.stdout).toContain(
        '(accepted by its final type, bfloo/accepted-dangers.yaml:2; the entry says from bigint)  type-changed-unknown\n'
      );
      expect(JSON.parse(readFileSync(record, 'utf8'))).toMatchObject({
        outcome: 'passed',
        format_version: 1,
        counts: { danger: 1, accepted: 1 },
        findings: [
          {
            code: 'type-changed-unknown',
            accepted: {
              by: 'file',
              match: 'final_type',
              entry: {
                path: 'bfloo/accepted-dangers.yaml',
                line: 2,
                reason: 'Every amount fits two decimals.',
                new: true,
                from: 'bigint'
              }
            }
          }
        ]
      });
    });

    test('says exact when the entry names the type the deployed commit has, `from` included', async () => {
      const { repo, shell } = await acrossTwoPulls(
        AMOUNT,
        TO_BIGINT,
        widening(widenFrom('integer'))
      );

      const outcome = await gate(argsAcross('--json'), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).findings[0].accepted).toMatchObject({
        by: 'file',
        match: 'exact'
      });
      expect(JSON.parse(outcome.stdout).findings[0].accepted.entry).not.toHaveProperty('from');
    });

    test('still matches exactly in a review of the second pull request alone', async () => {
      const { repo, shell } = await acrossTwoPulls(
        AMOUNT,
        TO_BIGINT,
        widening(widenFrom('bigint'))
      );
      const next = await withEmptyThrowaway(shell);

      const outcome = await run(
        ['review', '--base', 'main~1', '--head', 'main', '--migrate', MIGRATE, '--json'],
        COMMANDS,
        { cwd: repo, shell: next.shell }
      );

      const printed = JSON.parse(render(outcome.stdout, 0));

      expect(outcome.exitCode).toBe(0);
      expect(printed.findings[0].accepted).toMatchObject({
        by: 'file',
        match: 'exact',
        entry: { line: 2, new: true }
      });
      expect(printed.findings[0].accepted.entry).not.toHaveProperty('from');
    });

    test('blocks a review of the second pull request when its entry says another from, though the gate accepts', async () => {
      const { repo, shell } = await acrossTwoPulls(
        AMOUNT,
        TO_BIGINT,
        widening(widenFrom('integer'))
      );
      const next = await withEmptyThrowaway(shell);

      const outcome = await run(
        ['review', '--base', 'main~1', '--head', 'main', '--migrate', MIGRATE],
        COMMANDS,
        { cwd: repo, shell: next.shell }
      );

      expect(outcome.exitCode).toBe(1);
      expect(render(outcome.stdout, 0)).toContain("names 'integer': did you mean bigint?");
    });
  });

  describe('bfloo gate, the schemas it compares', () => {
    // The config with the target's database given this list of schemas
    const listing = (schemas: string) =>
      CONFIG.replace('  main: { schemas: [public] }', `  main: { schemas: [${schemas}] }`);

    // A deploy that only adds a table, in a project with this config
    const addingATableIn = (config: string) =>
      deploy(
        { 'migrations/001.sql': USERS },
        { 'migrations/002.sql': 'CREATE TABLE posts (id integer PRIMARY KEY);' },
        config
      );

    test('reports no drift for a platform’s own tables, which the config does not list', async () => {
      const { repo, shell, target } = await addingATableIn(listing('public'));
      await target.sql.query(`CREATE SCHEMA auth; CREATE SCHEMA vault;
        CREATE TABLE auth.users (id uuid PRIMARY KEY);
        CREATE TABLE vault.secrets (id uuid PRIMARY KEY)`);

      const outcome = await gate(argsOf('--json'), repo, shell);
      const record = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(0);
      expect(record.drift).toEqual([]);
      expect(record.outcome).toBe('passed');
      expect(record.schemas).toEqual({
        compared: ['public'],
        not_compared: ['auth', 'vault'],
        not_found: []
      });
    });

    test('reports as drift the tables production holds in a listed schema the migrations never make', async () => {
      const { repo, shell, target } = await addingATableIn(listing('public, app'));
      await target.sql.query('CREATE SCHEMA app; CREATE TABLE app.extra (id integer)');

      const outcome = await gate(argsOf('--json'), repo, shell);
      const record = JSON.parse(outcome.stdout);

      expect(outcome.exitCode).toBe(1);
      expect(record.outcome).toBe('blocked');
      expect(record.drift).toMatchObject([
        { type: 'table-added', table: { namespace: 'app', name: 'extra' } }
      ]);
      expect(record.schemas).toEqual({
        compared: ['public', 'app'],
        not_compared: [],
        not_found: []
      });
    });

    // A deploy of a first migration, none at the deployed commit and this one at the head, in a
    // project that lists `app` (or these schemas), which the throwaway and the target both hold
    // before anything runs
    const firstMigration = async (sql: string, listed = 'app') => {
      const made = await deploy(
        { 'migrations/.gitkeep': '' },
        { 'migrations/001.sql': sql },
        listing(listed)
      );
      await made.throwaway.sql.query('CREATE SCHEMA app');
      await made.target.sql.query('CREATE SCHEMA app');
      return made;
    };

    test('passes a first migration that makes only an enum type in a listed schema, listing the type as added', async () => {
      const { repo, shell } = await firstMigration(
        "CREATE TYPE app.status AS ENUM ('open', 'done');"
      );

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo gate · passed · nothing blocks this deploy',
          '',
          `  production matches main~1 ${shortOf(repo, 'main~1')}  ✓ no drift in what was checked`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          '',
          '  Schemas',
          '    ✓ compared (1)       app   (bfloo/config.yaml)',
          '    – not compared (1)   public',
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          '  + type app.status   added with open, done',
          '',
          `  Replayed on PostgreSQL ${MASKED_VERSION}.`,
          '',
          '  Checked: tables, columns, constraints, indexes and enum types.',
          `  ${NOT_CHECKED_LINE}`
        ),
        stderr: ''
      });
    });

    test('passes a first migration that makes only a listed schema, with no change listed', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/.gitkeep': '' },
        { 'migrations/001.sql': 'CREATE SCHEMA app;' },
        listing('app')
      );

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: linesOf(
          'bfloo gate · passed · nothing blocks this deploy',
          '',
          `  production matches main~1 ${shortOf(repo, 'main~1')}  ✓ no drift in what was checked`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          '',
          '  Schemas',
          '    ✓ compared (1)       app   (bfloo/config.yaml)',
          '    – not compared (1)   public',
          '',
          '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
          '',
          `  Replayed on PostgreSQL ${MASKED_VERSION}.`,
          '',
          '  Checked: tables, columns, constraints, indexes and enum types.',
          `  ${NOT_CHECKED_LINE}`
        ),
        stderr: ''
      });
    });

    test('refuses a first migration that makes only a schema the config does not list, naming it, once the target is read', async () => {
      const { repo, shell } = await firstMigration('CREATE SCHEMA drizzle;');

      const outcome = await refusedGate(argsOf(), repo, shell);

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          '✗ bfloo gate could not be made: the migrate command made no tables',
          '',
          `  command       ${MIGRATE}`,
          `  commits       main~1 ${shortOf(repo, 'main~1')} and main ${shortOf(repo, 'main')}`,
          '  ended         exit code 0 at both',
          '  made          schema drizzle, which the config does not list',
          '  environment   PATH and DATABASE_URL; pass more with --pass-env',
          '',
          '  Next: the command ran, but made nothing in the schemas the config lists (app). Check that it found your migrations. If they make things in drizzle, list it under schemas in bfloo/config.yaml.',
          `  See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`
        ),
        wrote: false
      });
    });

    test('names every schema the config lists in that refusal, one only the target holds included', async () => {
      const { repo, shell, target } = await deploy(
        { 'migrations/.gitkeep': '' },
        { 'migrations/001.sql': 'CREATE SCHEMA drizzle;' },
        listing('app')
      );
      await target.sql.query('CREATE SCHEMA app');

      const outcome = await refusedGate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain(
        '  Next: the command ran, but made nothing in the schemas the config lists (app). Check that it found your migrations.'
      );
    });

    test('passes a first migration that makes only the tool’s own table, when the config lists its schema', async () => {
      const { repo, shell } = await firstMigration(
        'CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations (id int);',
        'app, drizzle'
      );

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain('0 changes');
      expect(outcome.stdout).toContain(
        "Not compared: drizzle.__drizzle_migrations (Drizzle's own table)"
      );
    });

    test('does not count a listed schema the throwaway held before the replay, with today’s words', async () => {
      const { repo, shell } = await firstMigration('CREATE SCHEMA IF NOT EXISTS app;');

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).not.toContain('  made ');
      expect(outcome.stderr).toContain(
        '  Next: check that the command runs your migrations on the database in DATABASE_URL.\n'
      );
    });

    // A deploy that adds `profiles`, whose key refers to `auth.users`, which the throwaway holds
    // before the replay, as a platform's image does
    const referringToAuth = async () => {
      const made = await deploy(
        { 'migrations/001.sql': USERS },
        {
          'migrations/002.sql':
            'CREATE TABLE profiles (id uuid PRIMARY KEY REFERENCES auth.users (id));'
        },
        listing('public')
      );
      await made.throwaway.sql.query(
        'CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY)'
      );
      return made;
    };

    test('shows the Schemas block under the two direction lines, the others in their own row', async () => {
      const { repo, shell } = await referringToAuth();

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toContain(
        linesOf(
          `  production matches main~1 ${shortOf(repo, 'main~1')}  ✓ no drift in what was checked`,
          `  main~1 ${shortOf(repo, 'main~1')} ──▶ main ${shortOf(repo, 'main')}`,
          '',
          '  Schemas',
          '    ✓ compared (1)       public   (bfloo/config.yaml)',
          '    – not compared (1)   auth',
          '',
          '  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
        )
      );
    });

    test('records the references of the replayed head, each with `added` null', async () => {
      const { repo, shell } = await referringToAuth();

      const outcome = await gate(argsOf('--json'), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).references).toEqual([
        {
          target: { schema: 'auth', name: ['users', 'id'] },
          from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
          kind: 'foreign_key',
          added: null
        }
      ]);
    });

    test('marks a listed schema no database has and says it under the block, leaving the verdict', async () => {
      const { repo, shell } = await addingATableIn(listing('public, pubic'));

      const outcome = await gate(argsOf(), repo, shell);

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
    });

    test('takes the list of its target’s database, whatever another database lists', async () => {
      const config = CONFIG.replace(
        '  analytics: { schemas: [public] }',
        '  analytics: { schemas: [other] }'
      );
      const { repo, shell } = await addingATableIn(config);

      const outcome = await gate(argsOf('--json'), repo, shell);

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).schemas.compared).toEqual(['public']);
    });

    test('refuses a run in which none of the schemas listed exists, after the target is read, exit code 4', async () => {
      const { repo, shell } = await addingATableIn(listing('pubic, ap'));

      const outcome = await refusedGate(argsOf(), repo, shell);

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: linesOf(
          "✗ bfloo gate could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'ap'",
          '',
          '  migrations   ran at both commits',
          '',
          '  Next: check the names of the schemas in bfloo/config.yaml, then run it again.',
          `  See every config option: ${MANUAL_FOLDER}config.md`
        ),
        wrote: false
      });
    });

    test('says that refusal as a config problem with --json, with the same exit code', async () => {
      const { repo, shell } = await addingATableIn(listing('pubic'));

      const outcome = await gate(argsOf('--json'), repo, shell);

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'config',
            message: `bfloo gate could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic'. migrations: ran at both commits. Check the names of the schemas in bfloo/config.yaml, then run it again. See every config option: ${MANUAL_FOLDER}config.md`
          }
        ]
      });
    });

    test('refuses a migrate command that made no tables as that, never as drift from a listed schema only the target has', async () => {
      const { repo, shell, target } = await addingATableIn(listing('app'));
      await target.sql.query('CREATE SCHEMA app; CREATE TABLE app.extra (id integer)');

      const text = await refusedGate(argsWith('true'), repo, shell);
      const asJson = await gate(argsWith('true', '--json'), repo, shell);

      expect(text.exitCode).toBe(4);
      expect(text.stdout).toBe('');
      expect(text.stderr).toContain(
        '✗ bfloo gate could not be made: the migrate command made no tables'
      );
      expect(text.wrote).toBe(false);
      expect(asJson.exitCode).toBe(4);
      expect(JSON.parse(asJson.stdout).problems[0].kind).toBe('replay_failed');
    });

    test('names the tables a throwaway database holds in the schemas compared, and not those of its other schemas', async () => {
      const { repo, shell, throwaway } = await addingATableIn(listing('public'));
      await throwaway.sql.query(
        'CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY)'
      );

      // The first run goes through, as the platform's table is not counted, and leaves the
      // tables of its replay on the throwaway database
      const first = await gate(argsOf('--json'), repo, shell);
      const second = await gate(argsOf(), repo, shell);

      expect(first.exitCode).toBe(0);
      expect(second.exitCode).toBe(4);
      expect(second.stderr).toContain(
        '  holds      3 tables in the schemas compared: public.posts, public.schema_migrations, public.users\n'
      );
      expect(second.stderr).not.toContain('auth.users');
    });
  });

  describe('bfloo gate, the rows it counts', () => {
    // The NOT NULL a head's migration puts on a column that holds NULLs on the target
    const NOT_NULL = 'ALTER TABLE users ALTER COLUMN nick SET NOT NULL;';

    test('counts the rows that hold NULL where the change makes a column NOT NULL, with the query to copy', async () => {
      const { repo, shell } = await deployingToFiveUsers(NOT_NULL);

      const outcome = await gate(argsOf('--json'), repo, shell);

      expect(JSON.parse(outcome.stdout).findings).toMatchObject([
        {
          code: 'not-null-added',
          rows: {
            counted: 'null',
            count: 3,
            table_rows: 5,
            values: null,
            name_in_target: null,
            query: 'SELECT * FROM public.users WHERE nick IS NOT DISTINCT FROM NULL LIMIT 100;',
            not_counted: null
          }
        }
      ]);
    });

    test('counts a column the change renames under the name the target has, saying so', async () => {
      const { repo, shell } = await deployingToFiveUsers(
        'ALTER TABLE users RENAME COLUMN nick TO handle; ALTER TABLE users ALTER COLUMN handle SET NOT NULL;'
      );

      const outcome = await gate(argsOf('--json'), repo, shell);

      // The rename's own finding, a warning, is no count; the NOT NULL after it is
      expect(
        JSON.parse(outcome.stdout).findings.map((found: { code: string }) => found.code)
      ).toEqual(['column-renamed', 'not-null-added']);
      expect(countedOf(outcome)).toMatchObject([
        null,
        {
          counted: 'null',
          count: 3,
          table_rows: 5,
          name_in_target: 'public.users.nick',
          query: 'SELECT * FROM public.users WHERE nick IS NOT DISTINCT FROM NULL LIMIT 100;'
        }
      ]);
    });

    test('counts a table the change renames under the name the target has, saying so', async () => {
      const { repo, shell } = await deployingToFiveUsers(
        'ALTER TABLE users RENAME TO people; ALTER TABLE people ALTER COLUMN nick SET NOT NULL;'
      );

      const outcome = await gate(argsOf('--json'), repo, shell);

      // The rename's own finding, a warning, is no count; the NOT NULL after it is
      expect(
        JSON.parse(outcome.stdout).findings.map((found: { code: string }) => found.code)
      ).toEqual(['table-renamed', 'not-null-added']);
      expect(countedOf(outcome)).toMatchObject([
        null,
        {
          counted: 'null',
          count: 3,
          table_rows: 5,
          name_in_target: 'public.users.nick',
          query: 'SELECT * FROM public.users WHERE nick IS NOT DISTINCT FROM NULL LIMIT 100;'
        }
      ]);
    });

    test('counts every row of a table that a NOT NULL column is added to, as none would hold a value', async () => {
      const { repo, shell } = await deployingToFiveUsers(
        'ALTER TABLE users ADD COLUMN age integer NOT NULL;'
      );

      const outcome = await gate(argsOf('--json'), repo, shell);

      expect(countedOf(outcome)).toEqual([
        {
          counted: 'all',
          count: 5,
          changed: null,
          sequence_value: null,
          table_rows: 5,
          values: null,
          name_in_target: null,
          query: 'SELECT * FROM public.users LIMIT 100;',
          not_counted: null
        }
      ]);
    });

    test('counts none, and gives no query, for an empty table that a NOT NULL column is added to', async () => {
      const { repo, shell } = await deploy(
        { 'migrations/001.sql': NICKED },
        { 'migrations/002.sql': 'ALTER TABLE users ADD COLUMN age integer NOT NULL;' }
      );

      const outcome = await gate(argsOf('--json'), repo, shell);

      expect(countedOf(outcome)).toEqual([
        {
          counted: 'all',
          count: 0,
          changed: null,
          sequence_value: null,
          table_rows: 0,
          values: null,
          name_in_target: null,
          query: null,
          not_counted: null
        }
      ]);
    });

    test('counts the values a new unique index would fail on, as a line and the rows of the record, its exit code unchanged', async () => {
      const { repo, shell, target } = await deployingToFiveUsers(
        'CREATE UNIQUE INDEX users_nick_key ON users (nick);'
      );
      await target.sql.query("INSERT INTO users (id, email, nick) VALUES (6, 'f@x.test', 'bee')");

      const [second, third] = [await withEmptyThrowaway(shell), await withEmptyThrowaway(shell)];

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, second.shell);
      const uncounted = await gate(argsOf('--json', '--no-rows'), repo, third.shell);

      expect(countedOf(json)).toEqual([
        {
          counted: 'duplicate',
          count: 2,
          changed: null,
          sequence_value: null,
          table_rows: 6,
          values: 1,
          name_in_target: null,
          query:
            'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY nick::text COLLATE pg_catalog."default") AS bfloo_shared FROM ONLY public.users WHERE nick IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY nick::text COLLATE pg_catalog."default" LIMIT 100;\nCOMMIT;',
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ users_nick_key +1 value is held by 2 of 6 rows: the migration fails unless it changes them first/
      );
      expect([json.exitCode, text.exitCode]).toEqual([uncounted.exitCode, uncounted.exitCode]);
    });

    test('counts the values a new unique index over an expression would fail on, the query to copy pinning its path', async () => {
      const { repo, shell, target } = await deployingToFiveUsers(
        'CREATE UNIQUE INDEX users_email_key ON users (lower(email));'
      );
      await target.sql.query("INSERT INTO users (id, email, nick) VALUES (6, 'A@X.test', 'f')");

      const [second, third] = [await withEmptyThrowaway(shell), await withEmptyThrowaway(shell)];

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, second.shell);
      const uncounted = await gate(argsOf('--json', '--no-rows'), repo, third.shell);

      expect(countedOf(json)).toEqual([
        {
          counted: 'duplicate',
          count: 2,
          changed: null,
          sequence_value: null,
          table_rows: 6,
          values: 1,
          name_in_target: null,
          query:
            'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY (lower(email))::text COLLATE pg_catalog."default") AS bfloo_shared FROM ONLY public.users WHERE ((lower(email))::text COLLATE pg_catalog."default") IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY (lower(email))::text COLLATE pg_catalog."default" LIMIT 100;\nCOMMIT;',
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ users_email_key +1 value is held by 2 of 6 rows: the migration fails unless it changes them first/
      );
      expect([json.exitCode, text.exitCode]).toEqual([uncounted.exitCode, uncounted.exitCode]);
    });

    test('counts the rows a new check refuses, as a line and a record, the exit code unchanged', async () => {
      const { repo, shell, target } = await deployingToFiveUsers(
        'ALTER TABLE users ADD CONSTRAINT users_id_small CHECK (id < 5);'
      );
      await target.sql.query("INSERT INTO users (id, email, nick) VALUES (6, 'f@x.test', 'bee')");

      const [second, third] = [await withEmptyThrowaway(shell), await withEmptyThrowaway(shell)];

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, second.shell);
      const uncounted = await gate(argsOf('--json', '--no-rows'), repo, third.shell);

      expect(countedOf(json)).toEqual([
        {
          counted: 'failing_check',
          count: 2,
          changed: null,
          sequence_value: null,
          table_rows: 6,
          values: null,
          name_in_target: null,
          query:
            'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM public.users AS users WHERE (id < 5) IS FALSE LIMIT 100;\nCOMMIT;',
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ users\.users_id_small +2 of 6 rows break the check: the migration fails unless they change first/
      );
      expect([json.exitCode, text.exitCode]).toEqual([uncounted.exitCode, uncounted.exitCode]);
    });

    test('counts the rows a replaced check refuses, as a line and a record, the exit code unchanged', async () => {
      const deployed = await deploy(
        {
          'migrations/001.sql': `${NICKED} ALTER TABLE users ADD CONSTRAINT users_id_small CHECK (id < 100);`
        },
        {
          'migrations/002.sql':
            'ALTER TABLE users DROP CONSTRAINT users_id_small; ALTER TABLE users ADD CONSTRAINT users_id_small CHECK (id < 5);'
        }
      );
      const { repo, shell, target } = deployed;
      await target.sql.query(FIVE_USERS);

      const [second, third] = [await withEmptyThrowaway(shell), await withEmptyThrowaway(shell)];

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, second.shell);
      const uncounted = await gate(argsOf('--json', '--no-rows'), repo, third.shell);

      expect(JSON.parse(json.stdout).findings.map(({ code }: { code: string }) => code)).toEqual([
        'constraint-replaced'
      ]);
      expect(countedOf(json)).toEqual([
        {
          counted: 'failing_check',
          count: 1,
          changed: null,
          sequence_value: null,
          table_rows: 5,
          values: null,
          name_in_target: null,
          query:
            'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM public.users AS users WHERE (id < 5) IS FALSE LIMIT 100;\nCOMMIT;',
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ users\.users_id_small \(changed rule\) +1 of 5 rows breaks the check: the migration fails unless it changes first/
      );
      expect([json.exitCode, text.exitCode]).toEqual([uncounted.exitCode, uncounted.exitCode]);
    });

    test('counts the rows a new foreign key refuses, as a line and a record, the exit code unchanged', async () => {
      const deployed = await deploy(
        { 'migrations/001.sql': `${NICKED} CREATE TABLE teams (id integer PRIMARY KEY);` },
        {
          'migrations/002.sql':
            'ALTER TABLE users ADD CONSTRAINT users_id_fkey FOREIGN KEY (id) REFERENCES teams (id);'
        }
      );
      const { repo, shell, target } = deployed;
      await target.sql.query(FIVE_USERS);
      await target.sql.query('INSERT INTO teams VALUES (1), (2), (3)');

      const [second, third] = [await withEmptyThrowaway(shell), await withEmptyThrowaway(shell)];

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, second.shell);
      const uncounted = await gate(argsOf('--json', '--no-rows'), repo, third.shell);

      expect(countedOf(json)).toEqual([
        {
          counted: 'orphan',
          count: 2,
          changed: null,
          sequence_value: null,
          table_rows: 5,
          values: null,
          name_in_target: null,
          query:
            'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT f.* FROM ONLY public.users AS f WHERE f.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ONLY public.teams AS r WHERE r.id::integer OPERATOR(pg_catalog.=) f.id::integer) LIMIT 100;\nCOMMIT;',
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ users\.users_id_fkey +2 of 5 rows point at no row of public\.teams: the migration fails unless they change first/
      );
      expect([json.exitCode, text.exitCode]).toEqual([uncounted.exitCode, uncounted.exitCode]);
    });

    test('counts the rows that have a key for a table the change adds, saying that it is new', async () => {
      const { repo, shell } = await deployingToFiveUsers(
        'CREATE TABLE teams (id integer PRIMARY KEY); ALTER TABLE users ADD CONSTRAINT users_id_fkey FOREIGN KEY (id) REFERENCES teams (id);'
      );

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.stdout).toMatch(
        /✗ users\.users_id_fkey +5 of 5 rows have a key, and public\.teams is new: the migration fails unless it fills public\.teams first/
      );
    });

    test('counts none of the findings that no count settles, giving them no rows', async () => {
      const { repo, shell } = await deployingToFiveUsers(
        'ALTER TABLE users RENAME COLUMN email TO mail; ALTER TABLE users ALTER COLUMN nick SET NOT NULL;'
      );

      const outcome = await gate(argsOf('--json'), repo, shell);
      const findings: { code: string; rows: unknown }[] = JSON.parse(outcome.stdout).findings;

      expect(findings.map((found) => [found.code, found.rows === null])).toEqual(
        expect.arrayContaining([
          ['column-renamed', true],
          ['not-null-added', false]
        ])
      );
    });

    test('counts the rows that hold a value in a column the change drops, with the query to copy, and the exit code is as without the count', async () => {
      const { repo, shell } = await deployingToFiveUsers('ALTER TABLE users DROP COLUMN nick;');
      const [second, third] = [await withEmptyThrowaway(shell), await withEmptyThrowaway(shell)];

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, second.shell);
      const uncounted = await gate(argsOf('--json', '--no-rows'), repo, third.shell);

      expect(countedOf(json)).toEqual([
        {
          counted: 'value',
          count: 2,
          changed: null,
          sequence_value: null,
          table_rows: 5,
          values: null,
          name_in_target: null,
          query: 'SELECT * FROM ONLY public.users WHERE nick IS DISTINCT FROM NULL LIMIT 100;',
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ users\.nick +2 of 5 rows hold a value: dropping the column loses them/
      );
      expect([json.exitCode, text.exitCode]).toEqual([uncounted.exitCode, uncounted.exitCode]);
    });

    test('counts the old column of one the change drops and adds again, saying so', async () => {
      const { repo, shell } = await deployingToFiveUsers(
        'ALTER TABLE users DROP COLUMN nick; ALTER TABLE users ADD COLUMN nick text;'
      );

      const outcome = await gate(argsOf(), repo, shell);

      expect(outcome.stdout).toMatch(
        /✗ users\.nick +2 of 5 rows hold a value: dropping and adding the column again loses them/
      );
    });

    test('counts every row of a table the change drops, with the query of its own rows', async () => {
      const { repo, shell } = await deployingToFiveUsers('DROP TABLE users;');

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);

      expect(countedOf(json)).toEqual([
        {
          counted: 'all',
          count: 5,
          changed: null,
          sequence_value: null,
          table_rows: 5,
          values: null,
          name_in_target: null,
          query: 'SELECT * FROM ONLY public.users LIMIT 100;',
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(/✗ users +5 rows: dropping the table loses them/);
    });

    test('counts a partitioned table the change drops as the sum of its partitions, in one line, its partitions told in its finding', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql': [
            'CREATE TABLE events (id integer, kind text) PARTITION BY RANGE (id);',
            'CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100);',
            'CREATE TABLE events_b PARTITION OF events FOR VALUES FROM (100) TO (200);'
          ].join('\n')
        },
        { 'migrations/002.sql': 'DROP TABLE events;' }
      );
      await target.sql.query("INSERT INTO events VALUES (1, 'x'), (2, NULL), (101, 'y')");
      const [second, third] = [await withEmptyThrowaway(shell), await withEmptyThrowaway(shell)];

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, second.shell);
      const uncounted = await gate(argsOf('--json', '--no-rows'), repo, third.shell);
      const findings: { code: string; table: { name: string } }[] = JSON.parse(
        json.stdout
      ).findings;

      expect(findings.map((found) => [found.code, found.table.name])).toEqual([
        ['table-dropped', 'events']
      ]);
      expect(countedOf(json)).toMatchObject([
        {
          counted: 'all',
          count: 3,
          table_rows: 3,
          query: 'SELECT * FROM public.events LIMIT 100;'
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ events +3 rows in 2 partitions: dropping the table loses them/
      );
      expect(text.stdout).not.toMatch(/✗ events_[ab] /);
      expect([json.exitCode, text.exitCode]).toEqual([uncounted.exitCode, uncounted.exitCode]);
    });

    test('counts a partition dropped alone, its partitioned table kept, in a line of its own', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql': [
            'CREATE TABLE events (id integer, kind text) PARTITION BY RANGE (id);',
            'CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100);',
            'CREATE TABLE events_b PARTITION OF events FOR VALUES FROM (100) TO (200);'
          ].join('\n')
        },
        { 'migrations/002.sql': 'DROP TABLE events_b;' }
      );
      await target.sql.query("INSERT INTO events VALUES (1, 'x'), (2, NULL), (101, 'y')");

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);

      expect(countedOf(json)).toMatchObject([{ counted: 'all', count: 1, table_rows: 1 }]);
      expect(text.stdout).toMatch(/✗ events_b +1 row: dropping the table loses it/);
    });

    test('counts a column dropped from a partitioned table as the sum over its partitions, in one line', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql': [
            'CREATE TABLE events (id integer, kind text) PARTITION BY RANGE (id);',
            'CREATE TABLE events_a PARTITION OF events FOR VALUES FROM (0) TO (100);',
            'CREATE TABLE events_b PARTITION OF events FOR VALUES FROM (100) TO (200);'
          ].join('\n')
        },
        { 'migrations/002.sql': 'ALTER TABLE events DROP COLUMN kind;' }
      );
      await target.sql.query("INSERT INTO events VALUES (1, 'x'), (2, NULL), (101, 'y')");

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);
      const findings: { code: string; table: { name: string } }[] = JSON.parse(
        json.stdout
      ).findings;

      expect(findings.map((found) => [found.code, found.table.name])).toEqual([
        ['column-dropped', 'events']
      ]);
      expect(countedOf(json)).toMatchObject([
        {
          counted: 'value',
          count: 2,
          table_rows: 3,
          query: 'SELECT * FROM public.events WHERE kind IS DISTINCT FROM NULL LIMIT 100;'
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ events\.kind +2 of 3 rows in 2 partitions hold a value: dropping the column loses them/
      );
    });

    test('counts the rows that hold an enum label the change removes, in the record, the text and the verdict', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql': [
            "CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy');",
            'CREATE TABLE people (id integer, m mood);'
          ].join('\n')
        },
        {
          // PostgreSQL cannot drop a label in place: the column goes through text while the type is
          // made again without one
          'migrations/002.sql': [
            'ALTER TABLE people ALTER COLUMN m TYPE text;',
            'DROP TYPE mood;',
            "CREATE TYPE mood AS ENUM ('sad', 'ok');",
            'ALTER TABLE people ALTER COLUMN m TYPE mood USING m::mood;'
          ].join('\n')
        }
      );
      await target.sql.query("INSERT INTO people VALUES (1, 'happy'), (2, 'sad'), (3, 'happy')");

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);
      const accepted = await gate(
        argsOf('--accept-danger'),
        repo,
        (await withEmptyThrowaway(shell)).shell
      );

      expect(countedOf(json)).toMatchObject([
        {
          counted: 'label',
          count: 2,
          table_rows: 3,
          values: null,
          name_in_target: null,
          query: "SELECT * FROM ONLY public.people WHERE m::pg_catalog.text = E'happy' LIMIT 100;",
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ mood\.happy +2 of 3 rows hold it \(people\.m 2\): the migration fails unless they change first/
      );
      expect(accepted.stdout).toStartWith(
        'bfloo gate · passed · 1 danger accepted · the migration fails unless it changes rows in production first (1 count)'
      );
    });

    test('counts the values a narrower type would not fit, and those it rounds, in the record and the text', async () => {
      const { repo, shell, target } = await deploy(
        { 'migrations/001.sql': 'CREATE TABLE orders (id integer, amount numeric(14,2));' },
        { 'migrations/002.sql': 'ALTER TABLE orders ALTER COLUMN amount TYPE integer;' }
      );
      await target.sql.query(
        'INSERT INTO orders VALUES (1, 1.50), (2, 3000000000.00), (3, 7.00), (4, 2147483647.49)'
      );

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);

      expect(countedOf(json)).toMatchObject([
        {
          counted: 'not_fitting',
          count: 1,
          changed: 2,
          sequence_value: null,
          table_rows: 4,
          values: null,
          name_in_target: null,
          query: expect.stringContaining(
            'WHERE round(amount) NOT BETWEEN -2147483648 AND 2147483647 LIMIT 100;'
          ),
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ orders\.amount +1 of 4 rows holds a value integer cannot hold: the migration fails unless it changes first; 2 more hold a fraction, which it rounds/
      );
      expect(json.exitCode).toBe(text.exitCode);
    });

    test('names the key a narrower type tries again on the rounded values, in the text only', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql':
            'CREATE TABLE rates (id integer, value numeric(10,2), CONSTRAINT rates_value_key UNIQUE (value));'
        },
        { 'migrations/002.sql': 'ALTER TABLE rates ALTER COLUMN value TYPE integer;' }
      );
      await target.sql.query('INSERT INTO rates VALUES (1, 1.20), (2, 1.40)');

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);

      expect(text.stdout).toMatch(
        /✗ rates\.value +2 of 2 rows hold a fraction: the migration rounds them, and can fail on rates_value_key, which it checks again after/
      );
      expect(JSON.stringify(countedOf(json))).not.toContain('rates_value_key');
      expect(countedOf(json)).toMatchObject([{ counted: 'not_fitting', count: 0, changed: 2 }]);
      expect(json.exitCode).toBe(text.exitCode);
    });

    test('warns of a check that computes in a narrower integer, though no row fails, never as a failure', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql':
            'CREATE TABLE jobs (id integer, size bigint, CONSTRAINT jobs_size_check CHECK (size * 2 > 0));'
        },
        { 'migrations/002.sql': 'ALTER TABLE jobs ALTER COLUMN size TYPE integer;' }
      );
      await target.sql.query('INSERT INTO jobs VALUES (1, 5)');

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);

      expect(text.stdout).toMatch(
        /⚠ jobs\.size +no row holds a value integer cannot hold \(1 row\), but jobs_size_check then computes in integer, which can overflow/
      );
      expect(JSON.stringify(countedOf(json))).not.toContain('jobs_size_check');
      expect(countedOf(json)).toMatchObject([{ counted: 'not_fitting', count: 0, changed: 0 }]);
      expect(json.exitCode).toBe(text.exitCode);
    });

    test('fails the migration on an identity column whose sequence is past the new type, though every row fits (as of 2026-12-20)', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql':
            'CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY, note text);'
        },
        { 'migrations/002.sql': 'ALTER TABLE users ALTER COLUMN id TYPE integer;' }
      );
      await target.sql.query("INSERT INTO users (note) VALUES ('a'), ('b')");
      await target.sql.query("SELECT setval('users_id_seq', 3000000000)");

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);
      const accepted = await gate(
        argsOf('--accept-danger'),
        repo,
        (await withEmptyThrowaway(shell)).shell
      );

      expect(countedOf(json)).toMatchObject([
        {
          counted: 'not_fitting',
          count: 0,
          changed: 0,
          sequence_value: '3000000000',
          table_rows: 2,
          not_counted: null
        }
      ]);
      expect(text.stdout).toMatch(
        /✗ users\.id +no row holds a value integer cannot hold \(2 rows\), but its sequence is at 3,000,000,000: the migration fails unless the sequence is set lower first/
      );
      expect(accepted.stdout).toStartWith(
        'bfloo gate · passed · 1 danger accepted · the migration fails unless it changes a sequence in production first (1 count)'
      );
      expect(accepted.stdout).toContain(
        'Next: if your migration sets the sequence lower first, there is nothing to do. If not, set the sequence lower, or make the migration do it. The gate counts before the migration runs, and does not block on rows in this version.'
      );
      expect(json.exitCode).toBe(text.exitCode);
    });

    test('names rows and a sequence when a row and the sequence both fail the migration (as of 2026-12-23)', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql':
            'CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY, note text);'
        },
        { 'migrations/002.sql': 'ALTER TABLE users ALTER COLUMN id TYPE integer;' }
      );
      await target.sql.query(
        "INSERT INTO users (id, note) OVERRIDING SYSTEM VALUE VALUES (3000000000, 'a')"
      );
      await target.sql.query("SELECT setval('users_id_seq', 3000000000)");

      const accepted = await gate(argsOf('--accept-danger'), repo, shell);

      expect(accepted.stdout).toStartWith(
        'bfloo gate · passed · 1 danger accepted · the migration fails unless it changes rows and a sequence in production first (1 count)'
      );
    });

    test('notes that a blocked danger counted at 0 still blocks, and does not when the sequence fails (as of 2026-12-23)', async () => {
      const files = { 'migrations/002.sql': 'ALTER TABLE users ALTER COLUMN id TYPE integer;' };
      const clean = await deploy(
        {
          'migrations/001.sql':
            'CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY, note text);'
        },
        files
      );
      const sequenced = await deploy(
        {
          'migrations/001.sql':
            'CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY, note text);'
        },
        files
      );
      await clean.target.sql.query("INSERT INTO users (note) VALUES ('a')");
      await sequenced.target.sql.query("SELECT setval('users_id_seq', 3000000000)");

      const zero = await gate(argsOf(), clean.repo, clean.shell);
      const fails = await gate(argsOf(), sequenced.repo, sequenced.shell);

      expect(zero.exitCode).toBe(1);
      expect(zero.stdout).toContain(
        '\n  • A danger blocks even when its count is 0: rows can change before the migration runs\n  Next: fix the danger'
      );
      expect(fails.stdout).not.toContain('A danger blocks even when its count is 0');
      expect(fails.stdout).toContain('Accepting lets the gate pass');
    });

    test.each([
      ['a MAXVALUE', 'MAXVALUE 5000000000'],
      ['a MINVALUE', 'MINVALUE -5000000000 START WITH 1'],
      ['a START', 'START WITH 3000000000']
    ])(
      'fails the replay on an identity column with %s outside the new type, so no count misses it',
      async (_what, options) => {
        const { repo, shell } = await deploy(
          {
            'migrations/001.sql': `CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY (${options}), note text);`
          },
          { 'migrations/002.sql': 'ALTER TABLE users ALTER COLUMN id TYPE integer;' }
        );

        const outcome = await gate(argsOf(), repo, shell);

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toContain('failed 002.sql: 22023');
      }
    );

    test('says nothing of an identity column whose sequence fits the new type', async () => {
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql':
            'CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY, note text);'
        },
        { 'migrations/002.sql': 'ALTER TABLE users ALTER COLUMN id TYPE integer;' }
      );
      await target.sql.query("INSERT INTO users (note) VALUES ('a')");

      const json = await gate(argsOf('--json'), repo, shell);
      const text = await gate(argsOf(), repo, (await withEmptyThrowaway(shell)).shell);

      expect(countedOf(json)).toMatchObject([
        { counted: 'not_fitting', count: 0, sequence_value: null }
      ]);
      expect(text.stdout).not.toContain('its sequence');
      expect(text.stdout).not.toContain('the migration fails unless it changes');
    });

    test('gives every question drift, counting nothing, when the target has drifted', async () => {
      const { repo, shell, target } = await deployingToFiveUsers(NOT_NULL);
      await target.sql.query('ALTER TABLE users ADD COLUMN extra text');
      const record = join(tempFolder(), 'record.json');
      const shown = recordedProgress();

      const outcome = await run(['gate', ...argsOf('--record', record)], COMMANDS, {
        cwd: repo,
        shell,
        progress: shown.start
      });

      expect(outcome.exitCode).toBe(1);
      expect(countedOf(writtenIn(record))).toEqual([
        {
          counted: 'null',
          count: null,
          changed: null,
          sequence_value: null,
          table_rows: null,
          values: null,
          name_in_target: null,
          query: null,
          not_counted: 'drift'
        }
      ]);
      // No count is made, so none is on the checklist
      expect(shown.events.slice(-2)).toEqual(['succeed Read production', 'finish']);
    });

    test('shows the count on its checklist after reading the target', async () => {
      const { repo, shell } = await deployingToFiveUsers(NOT_NULL);
      const shown = recordedProgress();

      await run(['gate', ...argsOf()], COMMANDS, { cwd: repo, shell, progress: shown.start });

      expect(shown.events.slice(-4)).toEqual([
        'succeed Read production',
        'task Counting rows in production…',
        'succeed Counted rows in production',
        'finish'
      ]);
    });

    test('counts nothing with --no-rows, giving every finding no rows, and shows no count on its checklist', async () => {
      const { repo, shell } = await deployingToFiveUsers(NOT_NULL);
      const shown = recordedProgress();

      const outcome = await run(['gate', ...argsOf('--no-rows')], COMMANDS, {
        cwd: repo,
        shell,
        progress: shown.start
      });
      const next = await withEmptyThrowaway(shell);
      const json = await gate(argsOf('--no-rows', '--json'), repo, next.shell);

      expect(shown.events.slice(-2)).toEqual(['succeed Read production', 'finish']);
      expect(outcome.exitCode).toBe(1);
      expect(countedOf(json)).toEqual([null]);
    });

    test.each([
      ['blocks a danger', [], 1],
      ['passes a danger accepted by the flag', ['--accept-danger'], 0]
    ] as const)('ends as it does without counting when it %s', async (_title, flags, exitCode) => {
      const { repo, shell } = await deployingToFiveUsers(NOT_NULL);
      const next = await withEmptyThrowaway(shell);

      const counting = await gate(argsOf('--json', ...flags), repo, shell);
      const uncounting = await gate(argsOf('--json', '--no-rows', ...flags), repo, next.shell);

      expect(counting.exitCode).toBe(exitCode);
      expect(uncounting.exitCode).toBe(exitCode);
      expect(JSON.parse(counting.stdout).outcome).toBe(JSON.parse(uncounting.stdout).outcome);
    });

    test('counts with a role that has read rights alone', async () => {
      const { repo, shell, target } = await deployingToFiveUsers(NOT_NULL);
      const login = await readOnlyRole(target.connection, target.sql);

      const outcome = await gate(argsOf('--json'), repo, {
        ...shell,
        PRODUCTION_DATABASE_URL: urlOf(target.connection, login)
      });

      expect(outcome.stderr).toBe('');
      expect(countedOf(outcome)).toMatchObject([{ count: 3, table_rows: 5, not_counted: null }]);
    });

    test('says no_read_right for a role that may not read the table, and fails the count on its checklist', async () => {
      const { repo, shell, target } = await deployingToFiveUsers(NOT_NULL);
      const login = await testRole(target.connection, target.sql, 'blind');
      const as = { ...shell, PRODUCTION_DATABASE_URL: urlOf(target.connection, login) };
      const record = join(tempFolder(), 'record.json');
      const shown = recordedProgress();

      const outcome = await run(['gate', ...argsOf('--record', record)], COMMANDS, {
        cwd: repo,
        shell: as,
        progress: shown.start
      });

      expect(outcome.exitCode).toBe(1);
      expect(countedOf(writtenIn(record))).toMatchObject([
        { count: null, table_rows: null, query: null, not_counted: 'no_read_right' }
      ]);
      expect(shown.events.slice(-4)).toEqual([
        'succeed Read production',
        'task Counting rows in production…',
        'fail Could not count rows in production',
        'finish'
      ]);
    });

    test('names the leaf a count was not made for in the text, and gives the reason alone in the record, for a table with a foreign partition', async () => {
      // A partitioned table with a local partition and a foreign one, on a server nothing can reach
      const { repo, shell, target } = await deploy(
        {
          'migrations/001.sql': [
            'CREATE EXTENSION postgres_fdw;',
            "CREATE SERVER far FOREIGN DATA WRAPPER postgres_fdw OPTIONS (host '127.0.0.1', port '1', dbname 'none');",
            "CREATE USER MAPPING FOR CURRENT_USER SERVER far OPTIONS (user 'nobody');",
            'CREATE TABLE fp (id integer, v text) PARTITION BY RANGE (id);',
            'CREATE TABLE fp1 PARTITION OF fp FOR VALUES FROM (0) TO (100);',
            'CREATE FOREIGN TABLE fp2 PARTITION OF fp FOR VALUES FROM (100) TO (200) SERVER far;'
          ].join('\n')
        },
        { 'migrations/002.sql': 'ALTER TABLE fp ALTER COLUMN v SET NOT NULL;' }
      );
      await target.sql.query('INSERT INTO fp VALUES (1, NULL)');

      // A role granted the parent only, which may not read the local partition on its own
      const login = await testRole(target.connection, target.sql, 'parent_only');
      await target.sql.query(`GRANT SELECT ON fp TO "${login.user}"`);
      const as = { ...shell, PRODUCTION_DATABASE_URL: urlOf(target.connection, login) };
      const next = await withEmptyThrowaway(as);

      const text = await gate(argsOf(), repo, as);
      const json = await gate(argsOf('--json'), repo, next.shell);

      expect(text.stdout).toContain("not counted: public.fp1: the gate's role may not read fp.v");
      expect(countedOf(json)).toContainEqual({
        counted: 'null',
        count: null,
        changed: null,
        sequence_value: null,
        table_rows: null,
        values: null,
        name_in_target: null,
        query: null,
        not_counted: 'no_read_right'
      });
    });

    test('refuses a --rows-time-limit that is no whole number of seconds, ending with 2', async () => {
      const outcome = await gate(argsOf('--json', '--rows-time-limit', '0'), tempFolder(), {});

      expect(outcome.exitCode).toBe(2);
      expect(
        JSON.parse(outcome.stdout).problems.map((problem: { message: string }) => problem.message)
      ).toEqual(["--rows-time-limit must be a whole number of seconds from 1 to 3600, not '0'."]);
    });

    test('refuses a --rows-time-limit given with --no-rows, ending with 2', async () => {
      const outcome = await gate(
        argsOf('--json', '--no-rows', '--rows-time-limit', '30'),
        tempFolder(),
        {}
      );

      expect(outcome.exitCode).toBe(2);
      expect(
        JSON.parse(outcome.stdout).problems.map((problem: { message: string }) => problem.message)
      ).toEqual(['--rows-time-limit has nothing to limit with --no-rows, which counts no rows.']);
    });
  });

  describe('bfloo gate, what it prints', () => {
    test('shows the address of neither database, nor a password, whatever happens', async () => {
      const { repo, shell, throwaway, target } = await droppingAColumn();
      const printing = await gate(argsOf('--json'), repo, shell);
      const next = await withEmptyThrowaway(shell);
      const failing = await gate(argsWith('echo "$DATABASE_URL"; exit 3'), repo, next.shell);

      expectNoAddress(
        [printing.stdout, printing.stderr, failing.stdout, failing.stderr].join('\n'),
        throwaway.connection,
        next.connection,
        target.connection
      );

      expect(failing.exitCode).toBe(4);
      expect(failing.stderr).toContain('***');
    });
  });
});
