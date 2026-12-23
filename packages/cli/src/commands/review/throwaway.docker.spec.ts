// `bfloo review` with no database address, against real docker, real git repositories and a small
// migrator standing in for the team's tool: it starts a throwaway PostgreSQL from the image given,
// reviews a pull request that adds a table on it, and removes it, also when the migrate command
// fails; the address and password it made appear in nothing printed or written; an address in the
// variable starts no container; the record's `run` says the image it started with the digest docker
// gives it, or a database given (as of 2026-11-30); its progress shows the start, then the replay
// (none with --json);
// and with no docker (also when the variable is set but empty), the problem names both ways out,
// in text and as JSON

import { describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  createRepo,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment,
  tempFolder
} from '@bfloo/test-harness';

import { render } from '../../output/terminal.ts';
import { DEFAULT_POSTGRES_MAJOR, POSTGRES_IMAGES } from '../../pipeline/constants.ts';
import { run } from '../../program/run.ts';
import { SOUND } from '../../test/config.fixtures.ts';
import {
  dockerShell,
  ownLabel,
  PINNED_IMAGE,
  throwawayContainers
} from '../../test/docker.fixtures.ts';
import { type RecordedProgress, recordedProgress } from '../../test/progress.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// The time a test that starts a container may take
const START = 90_000;

// What `bfloo review` says on stderr when there is no address and no docker to start a database
const NO_DOCKER_TEXT = [
  '✗ bfloo review could not be made: the throwaway PostgreSQL could not be started',
  '',
  '  why     there is no docker on the PATH',
  `  image   ${POSTGRES_IMAGES[DEFAULT_POSTGRES_MAJOR]}`,
  '',
  '  Next: start Docker, or set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database.',
  ''
].join('\n');

// The test migrator, run with the bun that runs the tests, by absolute paths
const MIGRATOR = `"${process.execPath}" "${join(import.meta.dirname, '../../test/migrator.fixtures.ts')}"`;

// A migrate command that runs the migrator, then writes down what a person could see of the
// database while it runs: the containers this process labelled ($SEEN, with the label $OWNER),
// the image and command of the first one ($INSPECTED), and the address the tool was given
// ($ADDRESS)
const MIGRATE = [
  MIGRATOR,
  'docker ps --all --quiet --filter label=bfloo.throwaway=$OWNER > "$SEEN"',
  'docker inspect --format \'{{.Config.Image}} {{.Path}} {{json .Args}} {{json .Config.Cmd}}\' $(cat "$SEEN") > "$INSPECTED" || true',
  'printf %s "$DATABASE_URL" > "$ADDRESS"'
].join(' && ');

// A repository with a first migration committed on `main~1` and a pull request that adds a table
// on `main`
function addingATable(): string {
  const repo = createRepo();
  const commit = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'commit');
  };
  // The project's config, which a review needs (as of 2026-11-28)
  commit('bfloo/config.yaml', SOUND);
  commit('migrations/001.sql', 'CREATE TABLE users (id integer PRIMARY KEY);');
  commit('migrations/002.sql', 'CREATE TABLE posts (id integer PRIMARY KEY);');
  return repo;
}

// The shell of a test, and the files its migrate command writes to
function shellWith(extra: Record<string, string> = {}) {
  const folder = tempFolder();
  const files = {
    SEEN: join(folder, 'seen'),
    INSPECTED: join(folder, 'inspected'),
    ADDRESS: join(folder, 'address'),
    OWNER: ownLabel()
  };
  return { files, shell: { ...dockerShell(), ...files, ...extra } };
}

// `bfloo review` of `main~1` and `main` with the arguments given, in a folder, with the shell
// given, as a person reads its outcome; with a progress when one is to be recorded
async function review(
  args: string[],
  cwd: string,
  shell: Record<string, string>,
  progress?: RecordedProgress['start']
) {
  const outcome = await run(['review', '--base', 'main~1', '--head', 'main', ...args], COMMANDS, {
    cwd,
    shell,
    progress
  });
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

// The password in an address
function passwordIn(address: string): string {
  return new URL(address).password;
}

// A PATH with git alone, the program the review needs besides docker
function pathWithGitOnly(): Record<string, string> {
  const folder = tempFolder();
  symlinkSync(Bun.which('git') ?? 'git', join(folder, 'git'));
  return { ...gitEnvironment(), PATH: folder };
}

describePostgres('bfloo review with no database address', () => {
  test(
    'reviews a pull request that adds a table on a database it starts, and leaves no container',
    async () => {
      const { files, shell } = shellWith();
      const folder = tempFolder();
      const comment = join(folder, 'comment.md');
      const record = join(folder, 'record.json');

      const outcome = await review(
        [
          '--migrate',
          MIGRATE,
          '--engine-image',
          PINNED_IMAGE,
          '--comment',
          comment,
          '--record',
          record
        ],
        addingATable(),
        shell
      );
      const address = textOf(files.ADDRESS);
      const password = passwordIn(address);

      expect(outcome.exitCode).toBe(0);
      expect(outcome.stdout).toStartWith('bfloo review · passed · ');
      expect(textOf(record)).toContain('posts');
      expect(await throwawayContainers()).toEqual([]);
      expect(textOf(files.SEEN).trim()).toMatch(/^[0-9a-f]+$/);
      expect(password).toMatch(/^[0-9a-f]{48}$/);

      const printedAndWritten = [outcome.stdout, outcome.stderr, textOf(comment), textOf(record)];

      expect(printedAndWritten.filter((shown) => shown.includes(password))).toEqual([]);
      expect(printedAndWritten.filter((shown) => shown.includes(address))).toEqual([]);
    },
    START
  );

  test(
    'writes in the record the image it started, who chose it and the digest docker gives it (as of 2026-11-30)',
    async () => {
      const { shell } = shellWith();

      const outcome = await review(
        ['--migrate', MIGRATE, '--engine-image', PINNED_IMAGE, '--json'],
        addingATable(),
        shell
      );
      // The repository digest, which is the one after the `@` of the pinned name
      const pinnedDigest = PINNED_IMAGE.slice(PINNED_IMAGE.lastIndexOf('@') + 1);

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).run).toEqual({
        major_from: 'default',
        image: { name: PINNED_IMAGE, digest: pinnedDigest, from: 'option' },
        database: 'started',
        submodules_moved: [],
        migration_files_changed: true,
        migrations_removed: [],
        migrations_edited: [],
        base_taken_as_empty: false
      });
      expect(pinnedDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    },
    START
  );

  test(
    'says the pinned image of the default major when nothing chose one, with its digest',
    async () => {
      const { shell } = shellWith();

      const outcome = await review(['--migrate', MIGRATE, '--json'], addingATable(), shell);

      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout).run).toEqual({
        major_from: 'default',
        image: {
          name: POSTGRES_IMAGES[DEFAULT_POSTGRES_MAJOR],
          digest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
          from: 'pinned'
        },
        database: 'started',
        submodules_moved: [],
        migration_files_changed: true,
        migrations_removed: [],
        migrations_edited: [],
        base_taken_as_empty: false
      });
    },
    START
  );

  test(
    'gives docker the image asked for and the password in no argument of the container',
    async () => {
      const { files, shell } = shellWith();

      await review(['--migrate', MIGRATE, '--engine-image', PINNED_IMAGE], addingATable(), shell);
      const inspected = textOf(files.INSPECTED);
      const password = passwordIn(textOf(files.ADDRESS));

      expect(inspected).toStartWith(`${PINNED_IMAGE} `);
      expect(inspected).not.toContain(password);
    },
    START
  );

  test(
    'removes the container when the migrate command fails, and says the replay stopped',
    async () => {
      const { shell } = shellWith();

      const outcome = await review(
        ['--migrate', 'exit 3', '--engine-image', PINNED_IMAGE, '--json'],
        addingATable(),
        shell
      );

      expect(outcome.exitCode).toBe(4);
      expect(JSON.parse(outcome.stdout).problems).toEqual([
        { kind: 'replay_failed', message: expect.stringContaining('exit') }
      ]);
      expect(await throwawayContainers()).toEqual([]);
    },
    START
  );

  describe('its progress', () => {
    // The task a start shows first, which may be pulling the image
    const STARTING =
      'task Starting a throwaway PostgreSQL with Docker (the first time, this may be pulling the image)…';

    test(
      'shows the start, then the migrations at each commit, as steps of a checklist',
      async () => {
        const { shell } = shellWith();
        const shown = recordedProgress();

        await review(
          ['--migrate', MIGRATE, '--engine-image', PINNED_IMAGE],
          addingATable(),
          shell,
          shown.start
        );

        expect(shown.events).toEqual([
          'start transient checklist',
          STARTING,
          'succeed Started a throwaway PostgreSQL',
          'task Running the migrations at main~1…',
          'succeed Ran the migrations at main~1',
          'task Running the migrations at main…',
          'succeed Ran the migrations at main',
          'finish'
        ]);
      },
      START
    );

    test(
      'shows none with --json',
      async () => {
        const { shell } = shellWith();
        const shown = recordedProgress();

        await review(
          ['--migrate', MIGRATE, '--engine-image', PINNED_IMAGE, '--json'],
          addingATable(),
          shell,
          shown.start
        );

        expect(shown.events).toEqual([]);
      },
      START
    );

    test('fails the start task and ends when there is no docker', async () => {
      const shown = recordedProgress();

      await review(['--migrate', MIGRATE], addingATable(), pathWithGitOnly(), shown.start);

      expect(shown.events).toEqual([
        'start transient checklist',
        STARTING,
        'fail Could not start a throwaway PostgreSQL',
        'finish'
      ]);
    });
  });

  test('starts no container when the address is in the variable', async () => {
    const { connection } = await freshDatabase();
    const { files, shell } = shellWith({
      BFLOO_REPLAY_DATABASE_URL: `postgresql://${connection.user}:${encodeURIComponent(connection.password)}@${connection.host}:${connection.port}/${connection.database}`
    });

    const outcome = await review(['--migrate', MIGRATE, '--json'], addingATable(), shell);

    expect(outcome.exitCode).toBe(0);
    expect(JSON.parse(outcome.stdout).run).toEqual({
      major_from: 'database',
      image: null,
      database: 'given',
      submodules_moved: [],
      migration_files_changed: true,
      migrations_removed: [],
      migrations_edited: [],
      base_taken_as_empty: false
    });
    expect(textOf(files.SEEN)).toBe('');
  });

  describe('with no docker on the PATH', () => {
    test('says the same when the variable is set but empty', async () => {
      const outcome = await review(['--migrate', MIGRATE], addingATable(), {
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
      const outcome = await review(['--migrate', MIGRATE], addingATable(), pathWithGitOnly());

      expect(outcome).toEqual({
        exitCode: 4,
        stdout: '',
        stderr: NO_DOCKER_TEXT
      });
    });

    test('says it as a no_database problem with --json', async () => {
      const outcome = await review(
        ['--migrate', MIGRATE, '--json'],
        addingATable(),
        pathWithGitOnly()
      );

      expect(outcome.exitCode).toBe(4);
      expect(outcome.stderr).toBe('');
      expect(JSON.parse(outcome.stdout)).toEqual({
        problems: [
          {
            kind: 'no_database',
            message: `bfloo review could not be made: the throwaway PostgreSQL could not be started. why: there is no docker on the PATH. image: ${POSTGRES_IMAGES[DEFAULT_POSTGRES_MAJOR]}. Start Docker, or set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database.`
          }
        ]
      });
    });
  });
});
