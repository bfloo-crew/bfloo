// The throwaway PostgreSQL `bfloo review` and `bfloo gate` start with Docker when no address is
// given: the containers an earlier run left removed, a new one started on a port of localhost
// alone, waited for until it answers, and removed when the run ends by itself (an interrupted run
// leaves it for the next run's sweep, as of 2026-12-04)

import { randomBytes } from 'node:crypto';
import { pid } from 'node:process';

import { readServer } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { asCommand, asVariable, say, type Words } from '@bfloo/words';

import { type DockerRun, runDocker } from '../lib/docker.ts';
import { isRunning } from '../lib/process.ts';
import { MS_PER_MINUTE } from '../replay/constants.ts';
import { CONNECTION_LIMITS } from '../variables/constants.ts';
import {
  CONTAINER_PORT,
  DATABASE_VARIABLE,
  DOCKER_LINES_SHOWN,
  DOCKER_OUTPUT_HEADING,
  PASSWORD_BYTES,
  PORT_RETRY,
  PORT_TIME_LIMIT,
  QUICK_TIME_LIMIT,
  READY_RETRY,
  READY_TIME_LIMIT,
  START_TIME_LIMIT,
  STARTED_ADDRESS_QUERY,
  THROWAWAY_LABEL
} from './constants.ts';
import { type Labelled, labelledIn, leftoversOf, portOf, runArguments } from './containers.ts';
import type { RunProblem } from './types.ts';

/** A throwaway database bfloo started, which the replay is given and which must be removed. */
export interface StartedThrowaway {
  /** The database's address as text, which the team's tool is given. It holds the password. */
  url: string;
  /** How to reach it. */
  settings: Settings;
  /**
   * The repository digest of the container's image, the `sha256:…` of a pinned name
   * (`postgres:16-alpine@sha256:…`), as Docker lists it once the container is up; `null` when
   * Docker lists none, as for an image built locally, or does not say (as of 2026-11-30).
   */
  digest: string | null;
  /** Removes the container, whatever state it is in; says nothing and never fails. */
  remove: () => Promise<void>;
}

// The environment docker runs in
type Shell = Readonly<Record<string, string | undefined>>;

// How long a pause lasts, in milliseconds
function pause(milliseconds: number): Promise<void> {
  return new Promise((done) => setTimeout(done, milliseconds));
}

/**
 * Builds the address of a database bfloo started, which the team's migrate command is given: the
 * container's own user and database on `127.0.0.1`, ending with `?sslmode=disable` because the
 * container does no TLS (`STARTED_ADDRESS_QUERY`).
 *
 * @param password - The generated password, hex digits that need no percent-encoding.
 * @param port - The port Docker published on localhost.
 * @returns The address, which holds the password.
 */
export function startedAddress(password: string, port: number): string {
  return `postgresql://postgres:${password}@127.0.0.1:${String(port)}/postgres${STARTED_ADDRESS_QUERY}`;
}

// The two ways out of having no usable Docker: start it, or give an address
const START_DOCKER = say`start Docker, or set ${asVariable(DATABASE_VARIABLE)} to an empty PostgreSQL database.`;

// The ways out of an image that could not be pulled or a container that did not start
const CHECK_IMAGE = say`check the image's name and the network, or set ${asVariable(DATABASE_VARIABLE)} to an empty PostgreSQL database.`;

// The problem of a throwaway that could not be started: what failed, why, the image, and what
// Docker said when it said anything, its last lines
function startProblem(why: Words, image: string, next: Words, said = ''): { problem: RunProblem } {
  const lines = said.trim() === '' ? [] : said.trimEnd().split('\n');
  return {
    problem: {
      what: say`the throwaway PostgreSQL could not be started`,
      fields: [
        { label: 'why', value: why },
        { label: 'image', value: [image] }
      ],
      output: { heading: DOCKER_OUTPUT_HEADING, lines, keep: DOCKER_LINES_SHOWN },
      next
    }
  };
}

// Why Docker could not be used at all, in words: not installed, or its daemon not running;
// `undefined` when a docker run happened, whatever it answered
function unusable(run: DockerRun): Words | undefined {
  if (run.found === 'no_docker') {
    return say`there is no ${asCommand('docker')} on the PATH`;
  }
  return run.found === 'no_daemon' ? say`the Docker daemon isn't running` : undefined;
}

// Docker run with its quick time limit, in the environment given
function quick(args: readonly string[], shell: Shell): Promise<DockerRun> {
  return runDocker(args, { env: shell, timeLimit: QUICK_TIME_LIMIT });
}

// Removes containers with the data volume docker made for them. A failure is left to the next run's
// sweep: another run may be removing the same container, which docker refuses twice
async function removeContainers(ids: readonly string[], shell: Shell): Promise<void> {
  if (ids.length > 0) {
    await quick(['rm', '--force', '--volumes', ...ids], shell);
  }
}

// Lists the containers carrying the throwaway label, with the label's value (those of one process
// when a value is given); none when docker can't list them, and why when it can't be used at all
async function labelledOn(shell: Shell, value?: string): Promise<Labelled[] | { unusable: Words }> {
  // 1. The list, of one process's containers when a value is given
  const filter = value === undefined ? THROWAWAY_LABEL : `${THROWAWAY_LABEL}=${value}`;
  const listed = await quick(
    [
      'ps',
      '--all',
      '--filter',
      `label=${filter}`,
      '--format',
      `{{.ID}}\t{{.Label "${THROWAWAY_LABEL}"}}`
    ],
    shell
  );

  // 2. Docker unusable is told; any other failure leaves the list unknown
  const why = unusable(listed);
  if (why !== undefined) {
    return { unusable: why };
  }
  return listed.found === 'ran' && listed.exit === 0 ? labelledIn(listed.stdout) : [];
}

// Waits for Docker to name the port it published PostgreSQL's on, which it can do a moment after
// `docker run` returns; `undefined` when it names none in time
async function publishedPort(
  id: string,
  shell: Shell,
  timeLimit: number
): Promise<number | undefined> {
  // 1. Asked again and again until the limit
  const deadline = performance.now() + timeLimit;
  while (performance.now() < deadline) {
    // 2. What docker names now; a port is the answer
    const named = await quick(['port', id, `${CONTAINER_PORT}/tcp`], shell);
    const port = named.found === 'ran' ? portOf(named.stdout) : undefined;
    if (port !== undefined) {
      return port;
    }

    // 3. A moment's pause before the next ask
    await pause(PORT_RETRY);
  }
  return undefined;
}

// Waits until the server answers a query over TCP, as the replay will reach it: Docker's port
// answers before PostgreSQL does, and the image's first server, for its setup, listens on a local
// socket only, so only a real connection says it is ready. `true` when it answered in time
async function isReady(settings: Settings, timeLimit: number): Promise<boolean> {
  // 1. Tried again and again until the limit
  const deadline = performance.now() + timeLimit;
  while (performance.now() < deadline) {
    // 2. A server that answers is ready
    if ('server' in (await readServer(settings))) {
      return true;
    }

    // 3. A moment's pause before the next try
    await pause(READY_RETRY);
  }
  return false;
}

// The end of the log of a container, which says why it won't answer; empty when it has none
async function logOf(id: string, shell: Shell): Promise<string> {
  const logs = await quick(['logs', '--tail', '10', id], shell);
  return logs.found === 'ran' ? `${logs.stdout}${logs.stderr}`.trim() : '';
}

// What a repository digest is: `sha256:` and 64 lowercase hexadecimal digits
const IMAGE_DIGEST = /^sha256:[0-9a-f]{64}$/;

// What follows the last `@` of a repo digest entry (`postgres@sha256:…`), or the entry whole when
// it has none; `undefined` when the entry is no text
function digestPartOf(entry: unknown): string | undefined {
  return typeof entry === 'string' ? entry.slice(entry.lastIndexOf('@') + 1) : undefined;
}

/**
 * Asks Docker for the repository digest of the image a container runs: the `sha256:…` a person
 * reads in a pinned name (`postgres:16-alpine@sha256:…`) and on a registry, which the record
 * keeps (as of 2026-11-30). Docker is asked twice: which image the container runs (its local
 * id, which stays the same if a tag moves), then that image's repo digests, of which the first
 * is taken.
 *
 * @param id - The container's id.
 * @param shell - The process's environment, which docker runs with.
 * @returns The digest (`sha256:` and 64 lowercase hexadecimal digits); `null` when docker is not
 * there, fails, lists no repo digest (an image built locally has none) or says something that is
 * no digest.
 */
export async function imageDigestOf(id: string, shell: Shell): Promise<string | null> {
  // 1. The local id of the image the container was started from
  const container = await quick(['inspect', '--format', '{{.Image}}', id], shell);
  if (container.found !== 'ran' || container.exit !== 0) return null;
  const imageId = container.stdout.trim();
  if (imageId === '') return null;

  // 2. The image's repo digests, as JSON
  const image = await quick(
    ['image', 'inspect', '--format', '{{json .RepoDigests}}', imageId],
    shell
  );
  if (image.found !== 'ran' || image.exit !== 0) return null;

  // 3. The first entry's digest, when the answer is a list and the digest is well formed
  let listed: unknown;
  try {
    listed = JSON.parse(image.stdout);
  } catch {
    return null;
  }
  const first = Array.isArray(listed) ? digestPartOf(listed[0]) : undefined;
  return first !== undefined && IMAGE_DIGEST.test(first) ? first : null;
}

/**
 * Starts a throwaway PostgreSQL with Docker. First the containers an earlier run left are removed
 * (those labelled {@link THROWAWAY_LABEL} with the id of a bfloo process that no longer runs, so
 * an interrupted run's container goes at the next run). Then one container is started from the
 * image, labelled with this process's id, with a random password given to docker through its
 * environment (never on its command line), and PostgreSQL's port published on a port Docker picks
 * on `127.0.0.1` alone. It waits for the server to answer, for a minute at most; `docker run` may
 * take several minutes while it pulls the image the first time. Once the server answers, it asks
 * Docker for the repository digest of the container's image (`digest`, as of 2026-11-30). Nothing it prints
 * holds the address or the password.
 *
 * @param shell - The process's environment, which docker runs with.
 * @param image - The image to start, such as `postgres:16`.
 * @param limits - The milliseconds each wait may take, which a spec shortens; left out, each is
 * its constant ({@link START_TIME_LIMIT}, {@link PORT_TIME_LIMIT}, {@link READY_TIME_LIMIT}).
 * @param limits.start - The most `docker run` may take.
 * @param limits.port - The most Docker may take to name the port it picked.
 * @param limits.ready - The most the server may take to answer.
 * @returns The database, with its image's digest and the way to remove it; or, when there is none,
 * a problem with the image and what Docker said (`RunProblem`): no Docker, a stopped daemon, an
 * image that can't be pulled or a server that doesn't answer (its container removed).
 */
export async function startThrowaway(
  shell: Shell,
  image: string,
  limits: { start: number; port: number; ready: number } = {
    start: START_TIME_LIMIT,
    port: PORT_TIME_LIMIT,
    ready: READY_TIME_LIMIT
  }
): Promise<StartedThrowaway | { problem: RunProblem }> {
  // 1. The leftovers of earlier runs removed; docker unusable is said now, before anything slow
  const leftovers = await labelledOn(shell);
  if ('unusable' in leftovers) {
    return startProblem(leftovers.unusable, image, START_DOCKER);
  }
  await removeContainers(leftoversOf(leftovers, isRunning), shell);

  // 2. The container, labelled with this process; the password reaches docker in its environment
  const password = randomBytes(PASSWORD_BYTES).toString('hex');
  const started = await runDocker(runArguments(image, pid, THROWAWAY_LABEL), {
    env: { ...shell, POSTGRES_PASSWORD: password },
    timeLimit: limits.start
  });
  const why = unusable(started);
  if (why !== undefined) {
    return startProblem(why, image, START_DOCKER);
  }

  // 3. A start that fell short: pulling the image or starting the container failed. A container
  // docker may have made before the limit is removed by its label
  if (started.found !== 'ran' || started.exit !== 0 || started.stdout.trim() === '') {
    const mine = await labelledOn(shell, String(pid));
    await removeContainers('unusable' in mine ? [] : mine.map(({ id }) => id), shell);
    return startProblem(
      say`pulling the image or starting the container failed${started.found === 'timed_out' ? ` or took more than ${String(limits.start / MS_PER_MINUTE)} minutes` : ''}`,
      image,
      CHECK_IMAGE,
      started.stderr
    );
  }
  const id = started.stdout.trim().split('\n').pop() ?? '';
  const remove = () => removeContainers([id], shell).catch(() => {});

  // 4. The port Docker picked, and the settings that reach it: no TLS, as it is localhost
  const port = await publishedPort(id, shell, limits.port);
  if (port === undefined) {
    await remove();
    return startProblem(
      say`Docker started the container but named no port on localhost for it`,
      image,
      START_DOCKER
    );
  }
  const settings: Settings = {
    host: '127.0.0.1',
    port,
    database: 'postgres',
    user: 'postgres',
    password,
    tls: { mode: 'disable', chosen: true },
    channelBinding: 'prefer',
    ignored: [],
    limits: CONNECTION_LIMITS
  };

  // 5. The server waited for; one that doesn't answer is said with the end of its log, and the
  // container removed
  if (!(await isReady(settings, limits.ready))) {
    const log = await logOf(id, shell);
    await remove();
    return startProblem(
      say`the server did not answer within ${String(limits.ready / 1000)} seconds after its container started`,
      image,
      START_DOCKER,
      log
    );
  }

  // 6. The repository digest of the image the container runs, which the record keeps
  return {
    url: startedAddress(password, port),
    settings,
    digest: await imageDigestOf(id, shell),
    remove
  };
}
