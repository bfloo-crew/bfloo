// `bfloo gate` with no throwaway database address, against real docker, a real git repository with
// a `bfloo/config.yaml`, a target database and a small migrator standing in for the team's tool: it
// starts a throwaway PostgreSQL, passes a deploy that adds a table, removes the container, keeps
// the address it made out of everything printed or written, starts it from the image asked for,
// starts none when an address is given, shows its progress as a checklist (the target checked, the
// start, the migrations at each commit, the target read), checks the target before it starts a
// container or runs a migration, and with no docker the problem names both ways out, in text and
// as JSON

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { closedPort } from '@bfloo/database/test/postgres.fixtures';
import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment,
  runProcess,
  tempFolder
} from '@bfloo/test-harness';

import { render } from '../../output/terminal.ts';
import { DEFAULT_POSTGRES_MAJOR, POSTGRES_IMAGES } from '../../pipeline/constants.ts';
import { run } from '../../program/run.ts';
import {
  dockerShell,
  ownLabel,
  PINNED_IMAGE,
  PINNED_IMAGES,
  throwawayContainers
} from '../../test/docker.fixtures.ts';
import { type RecordedProgress, recordedProgress } from '../../test/progress.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// The time a test that starts a container may take
const START = 90_000;

// What `bfloo gate` says on stderr when there is no address and no docker to start a database
const NO_DOCKER_TEXT = [
  '✗ bfloo gate could not be made: the throwaway PostgreSQL could not be started',
  '',
  '  why     there is no docker on the PATH',
  `  image   ${POSTGRES_IMAGES[DEFAULT_POSTGRES_MAJOR]}`,
  '',
  '  Next: start Docker, or set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database.',
  ''
].join('\n');

// The test migrator's file, by its absolute path
const MIGRATOR_FILE = join(import.meta.dirname, '../../test/migrator.fixtures.ts');

// A migrate command that runs the migrator, then writes down what a person could see of the
// database while it runs: the containers this process labelled ($SEEN, with the label $OWNER), the
// image of the first one ($INSPECTED), and the address the tool was given ($ADDRESS)
const MIGRATE = [
  `"${process.execPath}" "${MIGRATOR_FILE}"`,
  'docker ps --all --quiet --filter label=bfloo.throwaway=$OWNER > "$SEEN"',
  'docker inspect --format \'{{.Config.Image}}\' $(cat "$SEEN") > "$INSPECTED" || true',
  'printf %s "$DATABASE_URL" > "$ADDRESS"'
].join(' && ');

// The project's config: production reaches its one database by a variable
const CONFIG = [
  'databases:',
  '  main: { schemas: [public] }',
  'environments:',
  '  production:',
  '    connections:',
  '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
  ''
].join('\n');

// The first migration: users with an id
const USERS = 'CREATE TABLE users (id integer PRIMARY KEY);';

// The address of a test's database, as a person's CI would set it
function urlOf({ user, password, host, port, database }: DatabaseConnection): string {
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

// Writes files into a folder
function writeFiles(folder: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}

// A deploy that adds a table: a repository whose `main~1` holds the config and the first migration
// (the deployed commit) and `main` the second, and a target that holds what the first makes. The
// migrations and the target's encoding can be given in `deployed` (as of 2026-12-11): the first
// migration, the second and the encoding the target's database is made in, the server's own,
// UTF8, when it is left out
async function addingATable(
  extraShell: Record<string, string> = {},
  deployed: { first?: string; second?: string; encoding?: string } = {}
) {
  // 1. The repository
  const first = deployed.first ?? USERS;
  const repo = createRepo();
  const commit = (files: Record<string, string>) => {
    writeFiles(repo, files);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'commit');
  };
  commit({ 'bfloo/config.yaml': CONFIG, 'migrations/001.sql': first });
  commit({
    'migrations/002.sql': deployed.second ?? 'CREATE TABLE posts (id integer PRIMARY KEY);'
  });

  // 2. The target, with the deployed commit's migrations run on it as the team's tool would
  const target = await freshDatabase(
    deployed.encoding === undefined ? {} : { encoding: deployed.encoding }
  );
  const folder = tempFolder();
  writeFiles(folder, { 'migrations/001.sql': first });
  await runProcess([process.execPath, MIGRATOR_FILE], {
    cwd: folder,
    env: { DATABASE_URL: urlOf(target.connection) },
    timeout: 30_000
  });

  // 3. What a run is given: docker's environment, the target's address and the file the migrate
  // command writes the address it was given to
  const written = tempFolder();
  const address = join(written, 'address');
  const files = { seen: join(written, 'seen'), inspected: join(written, 'inspected') };
  const shell = {
    ...dockerShell(),
    ...extraShell,
    ADDRESS: address,
    SEEN: files.seen,
    INSPECTED: files.inspected,
    OWNER: ownLabel(),
    PRODUCTION_DATABASE_URL: urlOf(target.connection)
  };
  return { repo, shell, address, files, target };
}

// The variables of the shell that the test migrator reads, which the gate's small environment
// does not hold, so each call names them with `--pass-env` (as of 2026-11-23)
const MIGRATOR_VARIABLES = 'ADDRESS,SEEN,INSPECTED,OWNER';

// `bfloo gate` of production from `main~1` to `main` with the arguments given, in a folder, with
// the shell given, as a person reads its outcome; with a progress when one is to be recorded
async function gate(
  args: string[],
  cwd: string,
  shell: Record<string, string>,
  progress?: RecordedProgress['start']
) {
  const outcome = await run(
    [
      'gate',
      '--env',
      'production',
      '--deployed',
      'main~1',
      '--head',
      'main',
      '--pass-env',
      MIGRATOR_VARIABLES,
      ...args
    ],
    COMMANDS,
    { cwd, shell, progress }
  );
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

// What a file holds
function textOf(path: string): string {
  return readFileSync(path, 'utf8');
}

// A PATH with git alone, the program the gate needs besides docker
function pathWithGitOnly(): Record<string, string> {
  const folder = tempFolder();
  symlinkSync(Bun.which('git') ?? 'git', join(folder, 'git'));
  return { PATH: folder, GIT_CONFIG_GLOBAL: gitEnvironment().GIT_CONFIG_GLOBAL ?? '' };
}

describePostgres('bfloo gate with no throwaway database address', () => {
  test(
    'passes a deploy that adds a table on a database it starts, and leaves no container',
    async () => {
      const { repo, shell, address } = await addingATable();
      const record = join(tempFolder(), 'record.json');

      const outcome = await gate(
        ['--migrate', MIGRATE, '--engine-image', PINNED_IMAGE, '--record', record],
        repo,
        shell
      );
      const given = textOf(address);
      const password = new URL(given).password;

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toStartWith('bfloo gate · passed · nothing blocks this deploy\n');
      expect(await throwawayContainers()).toEqual([]);
      expect(password).toMatch(/^[0-9a-f]{48}$/);

      const printedAndWritten = [outcome.stdout, outcome.stderr, textOf(record)];

      expect(printedAndWritten.filter((shown) => shown.includes(password))).toEqual([]);
      expect(printedAndWritten.filter((shown) => shown.includes(given))).toEqual([]);
    },
    START
  );

  test(
    'starts the container from the image asked for',
    async () => {
      const { repo, shell, files } = await addingATable();

      await gate(['--migrate', MIGRATE, '--engine-image', PINNED_IMAGE], repo, shell);

      expect(textOf(files.inspected).trim()).toBe(PINNED_IMAGE);
    },
    START
  );

  test('starts no container when the address is in the variable', async () => {
    const { connection } = await freshDatabase();
    const { repo, shell, files } = await addingATable({
      BFLOO_REPLAY_DATABASE_URL: urlOf(connection)
    });

    const outcome = await gate(['--migrate', MIGRATE], repo, shell);

    expect(outcome.exitCode).toBe(0);
    expect(textOf(files.seen)).toBe('');
  });

  describe('its progress', () => {
    // The task a start shows after the target is checked, which may be pulling the image
    const STARTING =
      'task Starting a throwaway PostgreSQL with Docker (the first time, this may be pulling the image)…';

    test(
      'shows the target checked, the start, the migrations at each commit, and the target read, as a checklist',
      async () => {
        const { repo, shell } = await addingATable();
        const shown = recordedProgress();

        await gate(
          ['--migrate', MIGRATE, '--engine-image', PINNED_IMAGE],
          repo,
          shell,
          shown.start
        );

        expect(shown.events).toEqual([
          'start transient checklist',
          'task Checking production…',
          'succeed Checked production',
          STARTING,
          'succeed Started a throwaway PostgreSQL',
          'task Running the migrations at main~1…',
          'succeed Ran the migrations at main~1',
          'task Running the migrations at main…',
          'succeed Ran the migrations at main',
          'task Reading production…',
          'succeed Read production',
          'finish'
        ]);
      },
      START
    );

    test(
      'shows none with --json',
      async () => {
        const { repo, shell } = await addingATable();
        const shown = recordedProgress();

        await gate(
          ['--migrate', MIGRATE, '--engine-image', PINNED_IMAGE, '--json'],
          repo,
          shell,
          shown.start
        );

        expect(shown.events).toEqual([]);
      },
      START
    );

    test('fails the start task and ends when there is no docker', async () => {
      const { repo, shell } = await addingATable();
      const shown = recordedProgress();

      await gate(['--migrate', MIGRATE], repo, { ...shell, ...pathWithGitOnly() }, shown.start);

      expect(shown.events).toEqual([
        'start transient checklist',
        'task Checking production…',
        'succeed Checked production',
        STARTING,
        'fail Could not start a throwaway PostgreSQL',
        'finish'
      ]);
    });
  });

  describe('checking the target first', () => {
    test(
      'ends with 4 on an unreachable target before a container is started or a migration runs',
      async () => {
        const { repo, shell, files } = await addingATable();
        const ran = join(tempFolder(), 'ran');
        const shown = recordedProgress();
        const unreachable = `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`;

        const outcome = await gate(
          ['--migrate', `echo ran > "${ran}"`, '--engine-image', PINNED_IMAGE],
          repo,
          { ...shell, PRODUCTION_DATABASE_URL: unreachable },
          shown.start
        );

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toContain('127.0.0.1');
        expect(outcome.stderr).not.toContain('hunter2secret');
        // No migrate command ran, and the checklist never reached the step that starts a database
        expect(existsSync(ran)).toBe(false);
        expect(existsSync(files.seen)).toBe(false);
        expect(shown.events).toEqual([
          'start transient checklist',
          'task Checking production…',
          'fail Could not check production',
          'finish'
        ]);
        expect(await throwawayContainers()).toEqual([]);
      },
      START
    );

    test(
      'ends with 4 on a throwaway of another major than the target’s, naming the target’s environment',
      async () => {
        const { repo, shell } = await addingATable();
        const ran = join(tempFolder(), 'ran');

        const outcome = await gate(
          ['--migrate', `echo ran > "${ran}"`, '--engine-image', PINNED_IMAGES[18]],
          repo,
          shell
        );

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stderr).toContain(
          'the throwaway database is PostgreSQL 18, and production runs PostgreSQL 16'
        );
        // No migrate command ran, and the container the refusal followed is gone
        expect(existsSync(ran)).toBe(false);
        expect(await throwawayContainers()).toEqual([]);
      },
      START
    );

    test('says the unreachable target, not the missing docker, when both are wrong', async () => {
      const { repo, shell } = await addingATable();
      const unreachable = `postgresql://app:hunter2secret@127.0.0.1:${await closedPort()}/prod`;

      const outcome = await gate(['--migrate', MIGRATE], repo, {
        ...shell,
        ...pathWithGitOnly(),
        PRODUCTION_DATABASE_URL: unreachable
      });

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toContain('127.0.0.1');
      expect(outcome.stderr).not.toContain('docker');
    });
  });

  describe('with no docker on the PATH', () => {
    test('says the same when the variable is set but empty', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(['--migrate', MIGRATE], repo, {
        ...shell,
        ...pathWithGitOnly(),
        BFLOO_REPLAY_DATABASE_URL: ''
      });

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: NO_DOCKER_TEXT
      });
    });

    test('says both ways out as text, with exit code 4', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(['--migrate', MIGRATE], repo, { ...shell, ...pathWithGitOnly() });

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: NO_DOCKER_TEXT
      });
    });

    test('says it as a no_database problem with --json', async () => {
      const { repo, shell } = await addingATable();

      const outcome = await gate(['--migrate', MIGRATE, '--json'], repo, {
        ...shell,
        ...pathWithGitOnly()
      });

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'no_database',
            message: `bfloo gate could not be made: the throwaway PostgreSQL could not be started. why: there is no docker on the PATH. image: ${POSTGRES_IMAGES[DEFAULT_POSTGRES_MAJOR]}. Start Docker, or set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database.`
          }
        ]
      });
    });
  });
});

// The first migration of a target that holds a text of every kind a constant is stored as: a
// `text` default and check, a `varchar` default and a `jsonb` default, each with a character a
// single-byte encoding stores in one byte
const TEXTS = `CREATE TABLE t (
  id int PRIMARY KEY,
  note text DEFAULT 'héllo' CHECK (note <> 'é'),
  tag varchar(10) DEFAULT 'é',
  doc jsonb DEFAULT '{"k": "é"}'
);`;

// What a footer says of a replay in the encoding given, whatever the version
function replayedIn(encoding: string): RegExp {
  return new RegExp(`\\n  Replayed on PostgreSQL \\d+\\.\\d+, in the encoding ${encoding}\\.\\n`);
}

// A target in another encoding than its image's own database is replayed in a database bfloo
// makes for it (as of 2026-12-11); one in the same is replayed in the image's own. This lane runs
// on the primary major alone: the database is made on the image of each major in
// `throwaway.docker.spec.ts` of the pipeline, and the gate's end to end on every major is in
// `command.integration.spec.ts`, with a throwaway given in the target's encoding. SQL_ASCII
// stores the bytes the client sends, so its case shows the database made and the footer's words,
// not that the constants were compared in bytes of another encoding
describePostgres(
  'bfloo gate with no throwaway database address, a target in another encoding',
  () => {
    test.each(['LATIN1', 'WIN1252', 'SQL_ASCII'])(
      'passes a target in %s in a database made for it, named by the address the migrate command gets, and says so',
      async (encoding) => {
        const { repo, shell, address } = await addingATable({}, { first: TEXTS, encoding });

        const outcome = await gate(['--migrate', MIGRATE], repo, shell);

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain('✓ no drift in what was checked');
        expect(outcome.stdout).toMatch(replayedIn(encoding));
        expect(textOf(address)).toMatch(/\/bfloo_replay\?sslmode=disable$/);
        expect(await throwawayContainers()).toEqual([]);
      },
      START
    );

    test(
      'blocks a target in LATIN1 whose constant differs, as it does in UTF8',
      async () => {
        const { repo, shell, target } = await addingATable(
          {},
          { first: TEXTS, encoding: 'LATIN1' }
        );
        await target.sql.query("ALTER TABLE t ALTER COLUMN note SET DEFAULT 'èllo'");

        const outcome = await gate(['--migrate', MIGRATE, '--json'], repo, shell);

        expect(outcome.exitCode).toBe(1);
        expect(JSON.parse(outcome.stdout).drift).toMatchObject([
          { type: 'column-changed', table: { name: 't' }, column: { name: 'note' } }
        ]);
      },
      START
    );

    test(
      'fails the replay of a migration with a character LATIN1 can not hold, as it would fail production',
      async () => {
        const { repo, shell } = await addingATable(
          {},
          {
            first: TEXTS,
            second: "INSERT INTO t (id, note) VALUES (1, '€');",
            encoding: 'LATIN1'
          }
        );

        // The migrator alone: `MIGRATE` goes on after a failed tool (its `|| true`), which hides it
        const outcome = await gate(
          ['--migrate', `"${process.execPath}" "${MIGRATOR_FILE}"`],
          repo,
          shell
        );

        expect(outcome.exitCode).toBe(4);
        expect(outcome.stdout).toBe('');
        expect(outcome.stderr).toContain('failed 002.sql: 22P05');
        expect(await throwawayContainers()).toEqual([]);
      },
      START
    );

    test(
      'makes no database for a target in UTF8: the migrate command gets the image’s, and the footer says nothing',
      async () => {
        const { repo, shell, address } = await addingATable({}, { first: TEXTS });

        const outcome = await gate(['--migrate', MIGRATE], repo, shell);

        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toMatch(/\n {2}Replayed on PostgreSQL \d+\.\d+\.\n/);
        expect(textOf(address)).toMatch(/\/postgres\?sslmode=disable$/);
      },
      START
    );
  }
);
