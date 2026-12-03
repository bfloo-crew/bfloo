// `startThrowaway` against the real docker: a PostgreSQL that answers on localhost and is removed,
// the password given through the environment and never in the command, the image reaching docker,
// the containers of runs that ended swept and those of live ones left, and the problems when
// Docker is missing or the image can't be started, `replayShown` refusing a started throwaway
// whose major is not the one expected, with the image named and the container removed (a fake
// reader says the version), and `replayOrRefuse` doing the same for a real PostgreSQL 18 image
// given with `--engine-image` while 16 is expected, before any migration runs, and `replayShown`
// keeping the plain words of a started throwaway whose read gets no answer in time (no lock is
// taken on it, so no pool to blame), and the digest of the started container's image (`digest`,
// and `imageDigestOf` with a fake docker; as of 2026-11-30). Each test removes the containers it
// started.
// A second part runs with a fake docker program and no daemon, for the failures a real docker
// does not give on demand: a start that prints nothing or times out, a port never named, a server
// that never answers, a list that fails, and the cleanup after each. A start that timed out is
// tested with a shortened limit, and the 5-minute sentence it builds from the limit is not
// checked in minutes

import { SQL } from 'bun';
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readServer } from '@bfloo/database/connection/session';
import { describePostgres, tempFolder } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { runDocker } from '../lib/docker.ts';
import { render } from '../output/terminal.ts';
import type { Outcome } from '../output/types.ts';
import {
  dockerShell,
  fakeDocker,
  PINNED_IMAGE,
  PINNED_IMAGES,
  removeContainers,
  throwawayContainers
} from '../test/docker.fixtures.ts';
import { DEFAULT_POSTGRES_MAJOR, POSTGRES_IMAGES } from './constants.ts';
import { replayOrRefuse } from './judge.ts';
import { replayShown } from './replaying.ts';
import { imageDigestOf, type StartedThrowaway, startThrowaway } from './throwaway.ts';
import type { RunProblem } from './types.ts';

// The time a test that starts a container may take, which Docker's start and PostgreSQL's setup
// fill
const START = 90_000;

// A container that only sleeps, labelled as bfloo labels its own with the process id given, for a
// test to find or leave: its id
async function sleepingContainer(process: number): Promise<string> {
  const run = await runDocker(
    [
      'run',
      '--detach',
      '--rm',
      '--label',
      `bfloo.throwaway=${process}`,
      '--entrypoint',
      'sleep',
      PINNED_IMAGE,
      '300'
    ],
    { env: dockerShell(), timeLimit: 120_000 }
  );
  return run.stdout.trim();
}

// What docker inspect says of a container's command: its entrypoint path, its arguments and the
// command it was given, as text
async function commandOf(id: string): Promise<string> {
  const run = await runDocker(
    ['inspect', '--format', '{{.Path}} {{json .Args}} {{json .Config.Cmd}}', id],
    { env: dockerShell(), timeLimit: 30_000 }
  );
  return run.stdout;
}

// Starts a throwaway database that is expected to start
async function startedOn(shell: Record<string, string>, image: string): Promise<StartedThrowaway> {
  const started = await startThrowaway(shell, image);
  if ('problem' in started) {
    throw new Error(textOf(started.problem));
  }
  return started;
}

// Connects to an address with Bun's own client, which reads `sslmode` from it as a migrate tool
// does, and runs one query: `answered`, or the error's message
async function connectionTo(address: string): Promise<string> {
  const client = new SQL(address, { max: 1, connectionTimeout: 15 });
  try {
    await client`select 1`;
    return 'answered';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    await client.close();
  }
}

// A problem as plain text, a line for each part: what failed, each field as `label: value`, the
// lines of the tool's output after `output:`, and the next step
function textOf(problem: RunProblem): string {
  return [
    plain(problem.what),
    ...(problem.fields ?? []).map(({ label, value }) => `${label}: ${plain(value)}`),
    ...(problem.output === undefined || problem.output.lines.length === 0
      ? []
      : [`${problem.output.heading}: ${problem.output.lines.join(' / ')}`]),
    `next: ${plain(problem.next)}`
  ].join('\n');
}

// The summary of every problem of a throwaway that could not be started
const NOT_STARTED = 'the throwaway PostgreSQL could not be started';

// The next step of a problem whose way out is Docker or an address, as `textOf` shows it
const START_DOCKER =
  'next: start Docker, or set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database.';

// The next step of an image that could not be pulled or a container that did not start
const CHECK_IMAGE =
  "next: check the image's name and the network, or set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database.";

// The problem a start that is expected to fail gives, as plain text; the limits shortened where
// a spec waits for one
async function problemOf(
  shell: Record<string, string>,
  image: string,
  limits?: { start: number; port: number; ready: number }
): Promise<string> {
  const started = await startThrowaway(shell, image, limits);
  if ('problem' in started) {
    return textOf(started.problem);
  }
  await started.remove();
  throw new Error('The database started.');
}

// The id of a process that ended: one that is no longer running
function endedProcess(): number {
  return spawnSync(process.execPath, ['-e', '']).pid;
}

describePostgres('replayShown, a started throwaway whose read gets no answer in time', () => {
  test(
    'keeps the words of a database that can not be read, as it holds no lock for a pooler to hold a connection of',
    async () => {
      const replayed = await replayShown(
        {
          repo: '/',
          base: 'a',
          head: 'b',
          schemas: ['public'],
          command: 'true',
          shell: dockerShell(),
          environment: {},
          timeLimit: 5000
        },
        { start: true },
        { image: PINNED_IMAGE, expected: { major: 16, because: { found: 'default' } } },
        undefined,
        { base: 'main', startWord: 'base', head: 'feature' },
        () =>
          Promise.resolve({
            problem: { what: ["127.0.0.1:6432 didn't answer in time"], timedOut: true }
          })
      );
      const left = await throwawayContainers();

      expect('problem' in replayed && replayed.kind).toBe('replay_failed');
      expect('problem' in replayed && replayed.problem.fields).toEqual([
        { label: 'why', value: ["127.0.0.1:6432 didn't answer in time"] }
      ]);
      expect('problem' in replayed && plain(replayed.problem.next)).toBe(
        'check the address in BFLOO_REPLAY_DATABASE_URL, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.'
      );
      expect(left).toEqual([]);
    },
    START
  );
});

describePostgres('replayShown, a started throwaway on another major than expected', () => {
  test(
    'names the image it started and removes the container, with no command run',
    async () => {
      const replayed = await replayShown(
        {
          repo: '/',
          base: 'a',
          head: 'b',
          schemas: ['public'],
          command: 'true',
          shell: dockerShell(),
          environment: {},
          timeLimit: 5000
        },
        { start: true },
        { image: PINNED_IMAGE, expected: { major: 16, because: { found: 'default' } } },
        undefined,
        { base: 'main', startWord: 'base', head: 'feature' },
        () =>
          Promise.resolve({
            server: {
              versionNumber: 180_001,
              version: '18.1',
              role: 'postgres',
              database: 'postgres',
              superuser: true,
              tls: null
            }
          })
      );
      const left = await throwawayContainers();

      expect('problem' in replayed && replayed.kind).toBe('no_database');
      expect('problem' in replayed && replayed.problem.fields).toEqual([
        { label: 'image', value: [PINNED_IMAGE] }
      ]);
      expect(left).toEqual([]);
    },
    START
  );

  test(
    'tells the config to be changed when the image came from its image key',
    async () => {
      const replayed = await replayShown(
        {
          repo: '/',
          base: 'a',
          head: 'b',
          schemas: ['public'],
          command: 'true',
          shell: dockerShell(),
          environment: {},
          timeLimit: 5000
        },
        { start: true },
        {
          image: PINNED_IMAGE,
          from: 'config',
          expected: { major: 16, because: { found: 'default' } }
        },
        undefined,
        { base: 'main', startWord: 'base', head: 'feature' },
        () =>
          Promise.resolve({
            server: {
              versionNumber: 170_001,
              version: '17.1',
              role: 'postgres',
              database: 'postgres',
              superuser: true,
              tls: null
            }
          })
      );
      const left = await throwawayContainers();

      expect('problem' in replayed && replayed.kind).toBe('no_database');
      expect('problem' in replayed && plain(replayed.problem.next)).toContain(
        'write version: 17 beside image in bfloo/config.yaml'
      );
      expect('problem' in replayed && replayed.problem.see?.see).toBe('See every config option:');
      expect(left).toEqual([]);
    },
    START
  );
});

// What a review's replay ends with when `--engine-image` is the pinned PostgreSQL 18 while 16 is
// expected, and a migrate command that would leave a file at `marker` if it ran; a replay that was
// not refused is a bug of the spec
async function refusedOnEighteen(marker: string): Promise<Outcome> {
  const result = await replayOrRefuse({
    options: {
      start: 'main',
      startOption: 'base',
      migrate: `touch ${marker}`,
      timeLimit: 60_000,
      engineImage: PINNED_IMAGES[18]
    },
    expected: { major: 16, because: { found: 'default' } },
    schemas: ['public'],
    repo: '/',
    startCommit: 'a'.repeat(40),
    headCommit: 'b'.repeat(40),
    headName: 'feature',
    shell: dockerShell(),
    environment: {},
    throwaway: { start: true },
    shown: undefined,
    format: 'text',
    command: 'review'
  });
  if (!('outcome' in result)) throw new Error('the replay should have been refused');
  return result.outcome;
}

describePostgres('replayOrRefuse, --engine-image on another major than expected', () => {
  test(
    'starts the PostgreSQL 18 image it is given while 16 is expected, and refuses it before any migration runs',
    async () => {
      const marker = join(tempFolder(), 'migrated');
      const outcome = await refusedOnEighteen(marker);
      const left = await throwawayContainers();
      const text = render(outcome.stderr, 0);

      expect(outcome.exitCode).toBe(4);
      expect(text).toContain(
        'the throwaway database is PostgreSQL 18, and bfloo replays on PostgreSQL 16 unless told otherwise'
      );
      expect(text).toContain(`image   ${PINNED_IMAGES[18]}`);
      expect(text).toContain('Next: say --engine-version 18 to replay on it, use a PostgreSQL 16');
      expect(existsSync(marker)).toBe(false);
      expect(left).toEqual([]);
    },
    START
  );
});

describePostgres('startThrowaway', () => {
  test(
    'starts a PostgreSQL that answers on localhost, labelled with this process, and removes it',
    async () => {
      const started = await startedOn(dockerShell(), PINNED_IMAGE);
      const answered = await readServer(started.settings);
      const running = await throwawayContainers();
      await started.remove();
      const left = await throwawayContainers();

      expect(started.url).toMatch(
        /^postgresql:\/\/postgres:[0-9a-f]{48}@127\.0\.0\.1:\d+\/postgres\?sslmode=disable$/
      );
      expect(started.settings.host).toBe('127.0.0.1');
      expect(started.settings.tls).toEqual({ mode: 'disable', chosen: true });
      expect('server' in answered).toBe(true);
      expect(running).toEqual([{ id: expect.any(String), process: String(process.pid) }]);
      expect(left).toEqual([]);
    },
    START
  );

  test(
    'answers a client given its address, and refuses one that asks for sslmode=require, as the container does no TLS',
    async () => {
      const started = await startedOn(dockerShell(), PINNED_IMAGE);
      const asRequired = started.url.replace('sslmode=disable', 'sslmode=require');

      // The address as it is handed to a tool, and the same address asking for TLS
      const given = await connectionTo(started.url);
      const required = await connectionTo(asRequired);
      await started.remove();

      expect(asRequired).not.toBe(started.url);
      expect(given).toBe('answered');
      expect(required).not.toBe('answered');
    },
    START
  );

  test(
    'starts a PostgreSQL 16 that answers from the default major’s image',
    async () => {
      const started = await startedOn(dockerShell(), POSTGRES_IMAGES[DEFAULT_POSTGRES_MAJOR]);
      const answered = await readServer(started.settings);
      await started.remove();

      expect('server' in answered && answered.server.version).toMatch(/^16\./);
    },
    START
  );

  test(
    'gives docker the password through its environment, never in the container command',
    async () => {
      const started = await startedOn(dockerShell(), PINNED_IMAGE);
      const [container] = await throwawayContainers();
      const command = await commandOf(container?.id ?? '');
      await started.remove();

      expect(command).not.toContain(started.settings.password ?? 'no password');
      expect(started.settings.password).toMatch(/^[0-9a-f]{48}$/);
    },
    START
  );

  test(
    'starts the container from the image it is given',
    async () => {
      const started = await startedOn(dockerShell(), PINNED_IMAGE);
      const [container] = await throwawayContainers();
      const inspected = await runDocker(
        ['inspect', '--format', '{{.Config.Image}}', container?.id ?? ''],
        { env: dockerShell(), timeLimit: 30_000 }
      );
      await started.remove();

      expect(inspected.stdout.trim()).toBe(PINNED_IMAGE);
    },
    START
  );

  test(
    'reports the repository digest of the image it started, the one in its pinned name (as of 2026-11-30)',
    async () => {
      const started = await startedOn(dockerShell(), PINNED_IMAGE);
      await started.remove();

      // The digest after the `@` of the pinned name, which a registry names the image by
      expect(started.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(started.digest).toBe(PINNED_IMAGE.slice(PINNED_IMAGE.lastIndexOf('@') + 1));
    },
    START
  );

  test(
    'publishes the port on 127.0.0.1 alone, as docker bound it, and leaves no volume',
    async () => {
      const started = await startedOn(dockerShell(), PINNED_IMAGE);
      const [container] = await throwawayContainers();
      const inspected = await runDocker(
        [
          'inspect',
          '--format',
          '{{json .NetworkSettings.Ports}} {{json .Mounts}}',
          container?.id ?? ''
        ],
        { env: dockerShell(), timeLimit: 30_000 }
      );
      const hosts = [...inspected.stdout.matchAll(/"HostIp":"([^"]*)"/g)].map(([, host]) => host);
      const volume = /"Name":"([0-9a-f]+)"/.exec(inspected.stdout)?.[1] ?? '';
      const before = await runDocker(['volume', 'inspect', volume], {
        env: dockerShell(),
        timeLimit: 30_000
      });
      await started.remove();
      const after = await runDocker(['volume', 'inspect', volume], {
        env: dockerShell(),
        timeLimit: 30_000
      });

      expect(hosts).toEqual(['127.0.0.1']);
      expect(volume).not.toBe('');
      expect(before.exit).toBe(0);
      expect(after.exit).not.toBe(0);
    },
    START
  );

  test(
    "removes the container of a process that ended, and leaves a live process's, also one of a user it can't signal",
    async () => {
      // The containers of an ended process, a live one (the parent) and pid 1, which exists and
      // answers EPERM to a user that is not root
      const ended = await sleepingContainer(endedProcess());
      const live = await sleepingContainer(process.ppid);
      const foreign = await sleepingContainer(1);
      const madeHere = <T extends { id: string }>(listed: T[]): T[] =>
        listed.filter(({ id }) => [ended, live, foreign].some((full) => full.startsWith(id)));

      const started = await startedOn(dockerShell(), PINNED_IMAGE);
      const during = [
        ...madeHere(await throwawayContainers(null)),
        ...(await throwawayContainers())
      ]
        .map(({ process: owner }) => owner)
        .sort();
      await started.remove();
      const after = madeHere(await throwawayContainers(null)).map(({ id }) => id);
      await removeContainers([live, foreign]);

      expect(ended).not.toBe('');
      expect(during).toEqual([String(process.pid), String(process.ppid), '1'].sort());
      expect(
        [ended, live, foreign].filter((full) => after.some((id) => full.startsWith(id)))
      ).toEqual([live, foreign]);
    },
    START
  );

  test('says both ways out when there is no docker', async () => {
    // An empty folder as the whole PATH: no docker to find, wherever it is installed
    const problem = await problemOf({ PATH: tempFolder() }, PINNED_IMAGE);

    expect(problem).toBe(
      `${NOT_STARTED}\nwhy: there is no docker on the PATH\nimage: ${PINNED_IMAGE}\n${START_DOCKER}`
    );
  });

  test("says both ways out when docker's daemon is not running", async () => {
    const problem = await problemOf(
      { ...dockerShell(), DOCKER_HOST: 'tcp://127.0.0.1:1' },
      PINNED_IMAGE
    );

    expect(problem).toBe(
      `${NOT_STARTED}\nwhy: the Docker daemon isn't running\nimage: ${PINNED_IMAGE}\n${START_DOCKER}`
    );
  });

  test(
    "says which image could not be started, with the end of docker's own output, and leaves no container",
    async () => {
      const problem = await problemOf(dockerShell(), 'localhost:1/bfloo-no-such-image:0');

      expect(problem).toStartWith(
        `${NOT_STARTED}\nwhy: pulling the image or starting the container failed\nimage: localhost:1/bfloo-no-such-image:0\nThe end of what Docker said: `
      );
      expect(problem).toEndWith(`\n${CHECK_IMAGE}`);
      expect(await throwawayContainers()).toEqual([]);
    },
    START
  );
});

// The limits a fake-docker test uses: short, so a start that never ends or a port never named
// takes a moment
const SHORT = { start: 400, port: 300, ready: 500 };

// The line a fake docker answers `ps` with when asked for this process's own label: a container
// `leftover1` carrying it
const LISTS_MINE = `case "$*" in *label=bfloo.throwaway=*) printf 'leftover1\\t${process.pid}\\n';; esac`;

describe('startThrowaway, with a fake docker and no daemon', () => {
  test("says the daemon isn't running when docker says it failed to connect to its API", async () => {
    const docker = fakeDocker(
      'echo "failed to connect to the docker API at unix:///x; check if the path is correct and if the daemon is running" >&2; exit 1'
    );

    const problem = await problemOf(docker.shell, 'some:image', SHORT);

    expect(problem).toBe(
      `${NOT_STARTED}\nwhy: the Docker daemon isn't running\nimage: some:image\n${START_DOCKER}`
    );
  });

  test("says a start that printed nothing couldn't start, after asking for this process's containers", async () => {
    const docker = fakeDocker('case "$1" in run) exit 0;; esac');

    const problem = await problemOf(docker.shell, 'some:image', SHORT);

    expect(problem).toStartWith(
      `${NOT_STARTED}\nwhy: pulling the image or starting the container failed\nimage: some:image`
    );
    expect(problem).not.toContain('or took more than');
    expect(
      docker.calls().filter((call) => call.includes(`label=bfloo.throwaway=${process.pid}`))
    ).toHaveLength(1);
  });

  test('says a start that took too long did, and removes what it made', async () => {
    const docker = fakeDocker(`case "$1" in run) exec /bin/sleep 30;; ps) ${LISTS_MINE};; esac`);

    const problem = await problemOf(docker.shell, 'some:image', SHORT);

    expect(problem).toContain(' or took more than ');
    expect(docker.calls()).toContain('rm --force --volumes leftover1');
  });

  test("removes the container a failed start left, found by this process's label", async () => {
    const docker = fakeDocker(
      `case "$1" in run) echo "no space" >&2; exit 125;; ps) ${LISTS_MINE};; esac`
    );

    const problem = await problemOf(docker.shell, 'some:image', SHORT);

    expect(problem).toContain('\nThe end of what Docker said: no space\n');
    expect(docker.calls()).toContain('rm --force --volumes leftover1');
  });

  test('goes on to the start when the list of containers fails', async () => {
    const docker = fakeDocker('case "$1" in ps) exit 1;; run) echo cid1;; port) exit 0;; esac');

    const problem = await problemOf(docker.shell, 'some:image', SHORT);

    expect(problem).toBe(
      `${NOT_STARTED}\nwhy: Docker started the container but named no port on localhost for it\nimage: some:image\n${START_DOCKER}`
    );
    expect(docker.calls().filter((call) => call.startsWith('run '))).toHaveLength(1);
  });

  test('says no port was named, and removes the container', async () => {
    const docker = fakeDocker('case "$1" in run) echo cid1;; esac');

    const problem = await problemOf(docker.shell, 'some:image', SHORT);

    expect(problem).toBe(
      `${NOT_STARTED}\nwhy: Docker started the container but named no port on localhost for it\nimage: some:image\n${START_DOCKER}`
    );
    expect(docker.calls()).toContain('rm --force --volumes cid1');
  });

  test('says a server that never answers did not, with the end of its log, and removes it', async () => {
    const docker = fakeDocker(
      `case "$1" in run) echo cid1;; port) echo '127.0.0.1:1';; logs) echo 'the log line';; esac`
    );

    const problem = await problemOf(docker.shell, 'some:image', SHORT);

    expect(problem).toBe(
      `${NOT_STARTED}\nwhy: the server did not answer within 0.5 seconds after its container started\nimage: some:image\nThe end of what Docker said: the log line\n${START_DOCKER}`
    );
    expect(docker.calls()).toContain('rm --force --volumes cid1');
  });

  test('gives docker the password through its environment and in no argument', async () => {
    const docker = fakeDocker(
      `case "$1" in run) printf %s "$POSTGRES_PASSWORD" > "\${0%/*}/password"; echo cid1;; esac`
    );

    await problemOf(docker.shell, 'some:image', SHORT);
    const password = readFileSync(join(docker.folder, 'password'), 'utf8');
    const run = docker.calls().find((call) => call.startsWith('run ')) ?? '';

    expect(password).toMatch(/^[0-9a-f]{48}$/);
    expect(run).toContain('--env POSTGRES_PASSWORD ');
    expect(docker.calls().filter((call) => call.includes(password))).toEqual([]);
  });
});

describe('imageDigestOf, with a fake docker and no daemon (as of 2026-11-30)', () => {
  // A digest of 64 hexadecimal digits
  const DIGEST = `sha256:${'ab12'.repeat(16)}`;

  // A fake docker that names the container's image `img1` and answers the image's inspect with
  // the given text
  const imageSaying = (said: string) =>
    fakeDocker(`case "$1" in inspect) echo img1;; image) echo '${said}';; esac`);

  test("says the first repo digest docker lists for the container's image", async () => {
    const other = `sha256:${'cd34'.repeat(16)}`;
    const docker = imageSaying(`["postgres@${DIGEST}","mirror/postgres@${other}"]`);

    const digest = await imageDigestOf('cid1', docker.shell);

    expect(digest).toBe(DIGEST);
    expect(docker.calls()).toEqual([
      'inspect --format {{.Image}} cid1',
      'image inspect --format {{json .RepoDigests}} img1'
    ]);
  });

  test.each([
    { answer: 'nothing', said: '' },
    { answer: 'an empty list, as an image built locally has', said: '[]' },
    { answer: 'null', said: 'null' },
    { answer: 'text that is no JSON', said: 'sha256:abc' },
    { answer: 'an object', said: `{"a":"postgres@${DIGEST}"}` },
    { answer: 'a list of numbers', said: '[1]' },
    { answer: 'a digest cut short', said: '["postgres@sha256:abc"]' },
    { answer: 'a digest with a digit too many', said: `["postgres@${DIGEST}0"]` },
    { answer: 'a digest in capitals', said: `["postgres@${DIGEST.toUpperCase()}"]` },
    { answer: 'a template that found no value', said: '<no value>' }
  ])('says null for an answer of $answer, which lists no digest', async ({ said }) => {
    const docker = imageSaying(said);

    expect(await imageDigestOf('cid1', docker.shell)).toBeNull();
  });

  test('says null when docker fails, or says a digest and fails', async () => {
    const noContainer = fakeDocker(
      'case "$1" in inspect) echo "no such container" >&2; exit 1;; esac'
    );
    const noImage = fakeDocker(
      'case "$1" in inspect) echo img1;; image) echo "no such image" >&2; exit 1;; esac'
    );
    const failingAfter = fakeDocker(
      `case "$1" in inspect) echo img1;; image) echo '["p@${DIGEST}"]'; exit 1;; esac`
    );
    const noImageId = fakeDocker('case "$1" in inspect) echo;; esac');

    expect(await imageDigestOf('cid1', noContainer.shell)).toBeNull();
    expect(await imageDigestOf('cid1', noImage.shell)).toBeNull();
    expect(await imageDigestOf('cid1', failingAfter.shell)).toBeNull();
    expect(await imageDigestOf('cid1', noImageId.shell)).toBeNull();
  });

  test('says null when there is no docker', async () => {
    expect(await imageDigestOf('cid1', { PATH: tempFolder() })).toBeNull();
  });
});
