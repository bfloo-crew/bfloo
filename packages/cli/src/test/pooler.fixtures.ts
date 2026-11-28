// Test only: a PostgreSQL and a PgBouncer in front of it, started with Docker on a network of their
// own, for the specs that run the throwaway database's lock through a transaction pooler
// (pipeline/pooler-lock.docker.spec.ts, commands/review/pooler.docker.spec.ts,
// test/pooler.docker.spec.ts, test/pooler-image.unit.spec.ts)

import { onTestFinished } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';

import { type DatabaseConnection, type PostgresMajor, PRIMARY_MAJOR } from '@bfloo/test-harness';

import { runDocker } from '../lib/docker.ts';
import { REPLAY_LOCK_KEY } from '../pipeline/constants.ts';
import { portOf } from '../pipeline/containers.ts';
import { dockerShell, PINNED_IMAGES } from './docker.fixtures.ts';

// The harness's Dockerfile, which pins PgBouncer's image
const DOCKERFILE = join(import.meta.dirname, '../../../test-harness/pgbouncer.Dockerfile');

// What the Dockerfile's one `FROM` line reads as: the image, a tag and a digest
const FROM_LINE = /^FROM\s+(edoburu\/pgbouncer:[\w.-]+@sha256:[0-9a-f]{64})\s*$/m;

/**
 * Reads the image the harness's Dockerfile pins for PgBouncer, so its tag is written in one place.
 *
 * @param text - The Dockerfile's text.
 * @returns The image, such as `edoburu/pgbouncer:v1.26.1-p0@sha256:…`.
 * @throws {Error} When the Dockerfile has no `FROM edoburu/pgbouncer:<tag>@sha256:<digest>` line.
 */
export function pgbouncerImageFrom(text: string): string {
  // The image of the FROM line, which the pattern holds to the name, a tag and a digest
  const image = FROM_LINE.exec(text)?.[1];
  if (image === undefined) {
    throw new Error(
      'pgbouncer.Dockerfile has no line FROM edoburu/pgbouncer:<tag>@sha256:<64 hexadecimal digits>.'
    );
  }
  return image;
}

/** PgBouncer's image, pinned by digest in the harness's pgbouncer.Dockerfile. */
export const PGBOUNCER_IMAGE: string = pgbouncerImageFrom(readFileSync(DOCKERFILE, 'utf8'));

/**
 * The label key every container and network of a pooler carries, its value naming the test run:
 * this machine and this process (`<host>/<pid>`), as the test script names its own runs. The
 * first start of a process removes what a run of this machine that has since ended left behind
 * ({@link sweepPoolerLeftovers}).
 */
export const POOLER_RUN_LABEL = 'bfloo-test.pooler-run';

// The label key of one start: its value is made for it, so a removal takes that start's containers
// and network and no other's
const POOLER_START_LABEL = 'bfloo-test.pooler-start';

/** The run these specs are in, as the value of {@link POOLER_RUN_LABEL}: `<host>/<pid>`. */
export const POOLER_RUN = `${hostname()}/${process.pid}`;

// The port PostgreSQL and PgBouncer listen on inside their containers
const INSIDE_PORT = 5432;

// The time a docker command may take besides a pull, which the server's start fills
const DOCKER_LIMIT = 60_000;

// The time one start may spend on pulling its images, tries included, in milliseconds: well inside
// the 180 seconds a test that starts a pooler is given, so a slow registry ends in a pull's own
// error, never in the test's timeout with a pull still running
const PULL_BUDGET = 120_000;

// How many times a pull is tried: a registry refuses a pull now and then
const PULL_TRIES = 3;

// The time a query on a server may take, in milliseconds, so a server that took the connection and
// stalls ends in an error in good time
const QUERY_LIMIT = 60_000;

// The time one try of the readiness query may take, in milliseconds
const READY_QUERY_LIMIT = 3000;

/** The images a pooler runs, in place of the pinned ones. */
export interface PoolerImages {
  /** PostgreSQL's; left out, the harness's pinned image of the major. */
  postgres?: string;
  /** PgBouncer's; left out, {@link PGBOUNCER_IMAGE}. */
  pgbouncer?: string;
}

/** How a pooler is started. */
export interface PoolerOptions {
  /** The pooling mode PgBouncer runs in. */
  mode: 'transaction' | 'statement';
  /**
   * The most server connections PgBouncer opens to one database and role
   * (`default_pool_size`).
   */
  poolSize: number;
  /**
   * More of PgBouncer's settings, by the name the image reads them under (`QUERY_WAIT_TIMEOUT`,
   * `IDLE_TRANSACTION_TIMEOUT`, …), which win over the ones above; left out for none.
   */
  settings?: Readonly<Record<string, string>>;
  /** The PostgreSQL major to run, from the harness's pinned images; left out, the primary one. */
  major?: PostgresMajor;
  /** The images to run in place of the pinned ones: for a spec of a start that fails. */
  images?: PoolerImages;
  /**
   * The milliseconds each server may take to answer once its container runs; left out, a minute.
   */
  readyLimit?: number;
}

/** A database of the pooler's PostgreSQL, as it is reached with and without the pooler. */
export interface PooledDatabase {
  /** Straight to PostgreSQL. */
  direct: DatabaseConnection;
  /** Through PgBouncer. */
  pooled: DatabaseConnection;
}

/** A PostgreSQL and the PgBouncer in front of it, which a test started and Docker removes. */
export interface Pooler extends PooledDatabase {
  /**
   * Makes an empty database in PostgreSQL, apart from every other test's, which both addresses
   * reach.
   *
   * @returns The database's two connections.
   */
  newDatabase: () => Promise<PooledDatabase>;
  /**
   * Runs a statement straight on PostgreSQL, never through the pooler, as its superuser, in a
   * connection of its own that it closes.
   *
   * @param text - The statement, with `$1`… for its parameters.
   * @param values - The parameters.
   * @param database - The database to run it in; left out, `postgres`.
   * @returns The rows it gave.
   */
  query: (
    text: string,
    values?: unknown[],
    database?: string
  ) => Promise<Record<string, unknown>[]>;
  /**
   * Runs a command on PgBouncer's admin console (`SHOW POOLS`, `SHOW SERVERS`), as the
   * superuser, in a connection of its own that it closes.
   *
   * @param command - The command.
   * @returns The rows it gave.
   */
  admin: (command: string) => Promise<Record<string, unknown>[]>;
  /**
   * How many sessions of PostgreSQL hold the throwaway database's lock (`REPLAY_LOCK_KEY`) in a
   * database, asked of PostgreSQL itself and never of the pooler: what the lock is, whatever the
   * pooler thinks of its connections. It compares `pg_locks.objid` (the key's low 32 bits, an
   * advisory lock's other half being `classid`) with the whole key, so it holds only while the
   * key stays below 2^32.
   *
   * @param database - The database's name.
   * @returns The number of sessions holding the lock.
   */
  lockHolders: (database: string) => Promise<number>;
  /**
   * PgBouncer's log so far, which says why it refused or closed what it did.
   *
   * @returns The log.
   */
  logOf: () => Promise<string>;
  /** Removes both containers and the network; nothing if they are gone. Also run as the test ends. */
  stop: () => Promise<void>;
}

// Runs docker with the arguments given and returns what it printed; a docker that did not run to
// success is an error with its words. The environment holds a secret a `--env NAME` passes on
async function docker(
  args: readonly string[],
  env: Record<string, string> = {},
  timeLimit = DOCKER_LIMIT
): Promise<string> {
  const ran = await runDocker(args, { env: { ...dockerShell(), ...env }, timeLimit });
  if (ran.found !== 'ran' || ran.exit !== 0) {
    throw new Error(
      `docker ${args[0] ?? ''} failed (${ran.found}, exit ${String(ran.exit)}): ${ran.stderr.trim()}`
    );
  }
  return ran.stdout.trim();
}

// The lines of a listing, none of them empty
function linesOf(text: string): string[] {
  return text.split('\n').filter((line) => line !== '');
}

/**
 * Gives Docker an image: nothing when it has it, else a pull, tried again a few times until the
 * deadline, each try cut off at the deadline so no pull outlives the time given.
 *
 * @param image - The image, pinned by digest.
 * @param deadline - When pulling must be over, as `performance.now()` reads it.
 * @throws {Error} When Docker could not pull it in time: with its words.
 */
export async function haveImage(image: string, deadline: number): Promise<void> {
  // 1. An image Docker has is not pulled again
  const found = await runDocker(['image', 'inspect', image], {
    env: dockerShell(),
    timeLimit: DOCKER_LIMIT
  });
  if (found.found === 'ran' && found.exit === 0) {
    return;
  }

  // 2. A pull, tried again after a failure while time is left, the last one's words said
  let failure = new Error(`docker pull of ${image} had no time left.`);
  for (let attempt = 1; attempt <= PULL_TRIES && performance.now() < deadline; attempt += 1) {
    try {
      await docker(
        ['pull', '--quiet', image],
        {},
        Math.max(1000, Math.floor(deadline - performance.now()))
      );
      return;
    } catch (error) {
      failure = error instanceof Error ? error : failure;
    }
  }
  throw failure;
}

// The IDs of the containers or networks carrying a label (`key=value`), stopped containers
// included
async function idsLabelled(kind: 'containers' | 'networks', label: string): Promise<string[]> {
  const args =
    kind === 'containers'
      ? ['ps', '--all', '--quiet', '--filter', label]
      : ['network', 'ls', '--quiet', '--filter', label];
  return linesOf(await docker(args));
}

// Removes the containers or the networks carrying a label, tried a second time after a failure:
// what a removal that ran at the same time took is no longer listed, so it is no error; one that
// still fails is thrown with Docker's words
async function removeLabelled(kind: 'containers' | 'networks', label: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    // 1. What is listed now: nothing is done and nothing to fail when it is gone
    const ids = await idsLabelled(kind, label);
    if (ids.length === 0) {
      return;
    }

    // 2. The removal, its failure thrown the second time
    try {
      await (kind === 'containers'
        ? docker(['rm', '--force', '--volumes', ...ids])
        : docker(['network', 'rm', ...ids]));
      return;
    } catch (error) {
      if (attempt >= 2) {
        throw error;
      }
    }
  }
}

// Removes the containers and the network one start made, found by its label. The network is tried
// even when the containers could not be removed, and every failure is said in one error
async function removeStart(start: string): Promise<void> {
  // 1. The containers, with their volumes, before the network they are on, and the network
  const label = `label=${POOLER_START_LABEL}=${start}`;
  const failures: string[] = [];
  for (const kind of ['containers', 'networks'] as const) {
    try {
      await removeLabelled(kind, label);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }

  // 2. What could not be removed, said whole
  if (failures.length > 0) {
    throw new Error(`The pooler's start ${start} was not fully removed: ${failures.join('; ')}`);
  }
}

// The ID and the run of each container or network carrying the run label, whoever's
async function labelledByRun(
  kind: 'containers' | 'networks'
): Promise<{ id: string; run: string }[]> {
  const format = `{{.ID}}\t{{.Label "${POOLER_RUN_LABEL}"}}`;
  const args =
    kind === 'containers'
      ? ['ps', '--all', '--filter', `label=${POOLER_RUN_LABEL}`, '--format', format]
      : ['network', 'ls', '--filter', `label=${POOLER_RUN_LABEL}`, '--format', format];
  return linesOf(await docker(args)).map((line) => {
    const [id = '', run = ''] = line.split('\t');
    return { id, run };
  });
}

// Whether a process runs on this machine, as the test script's own sweep asks it (its
// `isRunning`, which specs may not import): `kill` with signal 0 sends nothing, and a process of
// another user's answers EPERM and runs all the same
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

// The IDs of those whose run, named `<host>/<pid>`, is this machine's and has ended
function endedRuns(labelled: readonly { id: string; run: string }[], host: string): string[] {
  return labelled
    .filter(({ run }) => {
      // The run's name split at its last `/`: this machine's, a real process, no longer running
      const at = run.lastIndexOf('/');
      const pid = Number(run.slice(at + 1));
      return run.slice(0, at) === host && Number.isInteger(pid) && pid > 0 && !isRunning(pid);
    })
    .map(({ id }) => id);
}

/**
 * Removes what poolers of runs on this machine that have ended left behind: the containers (with
 * their volumes) and the networks of a test process that was killed, or crashed, before its test's
 * end removed them. A live run's, another machine's and this process's own are kept. A removal
 * that fails is left to the next sweep, as another sweep may be removing the same thing. The first
 * {@link startPooler} of a process sweeps, once.
 *
 * @throws {Error} When Docker can't list the containers or the networks.
 */
export async function sweepPoolerLeftovers(): Promise<void> {
  // 1. The containers of ended runs, removed, then their networks
  const host = hostname();
  for (const kind of ['containers', 'networks'] as const) {
    const ids = endedRuns(await labelledByRun(kind), host);
    if (ids.length === 0) {
      continue;
    }

    // 2. Removed together; a failure (the same thing removed by another sweep) is for the next
    await docker(
      kind === 'containers' ? ['rm', '--force', '--volumes', ...ids] : ['network', 'rm', ...ids]
    ).catch(() => {});
  }
}

// The sweep of this process, made once, by the first start
let swept: Promise<void> | undefined;

/**
 * Lists the containers and networks of this run's poolers that are left: none, once every test
 * that started one has ended.
 *
 * @returns The ids of the containers (stopped ones included) and of the networks.
 */
export async function poolerLeftovers(): Promise<{ containers: string[]; networks: string[] }> {
  const label = `label=${POOLER_RUN_LABEL}=${POOLER_RUN}`;
  return {
    containers: await idsLabelled('containers', label),
    networks: await idsLabelled('networks', label)
  };
}

// The end of a container's log, which says why it stopped or won't answer
async function logTail(id: string): Promise<string> {
  const log = await runDocker(['logs', '--tail', '20', id], {
    env: dockerShell(),
    timeLimit: DOCKER_LIMIT
  });
  return `${log.stdout}${log.stderr}`.trim();
}

// Says a container has stopped, with its log, when it has: a server that refused its own settings,
// or that ended after it started
async function throwIfStopped(id: string, what: string): Promise<void> {
  const state = await runDocker(['inspect', '--format', '{{.State.Status}}', id], {
    env: dockerShell(),
    timeLimit: DOCKER_LIMIT
  });
  if (state.found === 'ran' && state.stdout.trim() === 'exited') {
    throw new Error(`${what} stopped as it started: ${await logTail(id)}`);
  }
}

// Waits for the port Docker published a container's, which it names a moment after the start; a
// container that has already stopped never gets one, and is said with its log
async function publishedPort(id: string, what: string, deadline: number): Promise<number> {
  while (performance.now() < deadline) {
    // 1. A port named is the answer
    const named = await runDocker(['port', id, `${INSIDE_PORT}/tcp`], {
      env: dockerShell(),
      timeLimit: DOCKER_LIMIT
    });
    const port = named.found === 'ran' ? portOf(named.stdout) : undefined;
    if (port !== undefined) {
      return port;
    }

    // 2. A container that is no longer running names none
    await throwIfStopped(id, what);
    await Bun.sleep(50);
  }
  throw new Error(`Docker named no port on 127.0.0.1 for ${what}'s container ${id}.`);
}

// Whether a database answers a query on its address now, within the time one try may take
async function answers(connection: DatabaseConnection): Promise<boolean> {
  const client = new Client({
    host: connection.host,
    port: connection.port,
    user: connection.user,
    password: connection.password,
    database: connection.database,
    connectionTimeoutMillis: 2000,
    query_timeout: READY_QUERY_LIMIT
  });
  client.on('error', () => {});
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

// Waits until a database answers, or says why not with the log the container gave
async function waitUntilAnswers(
  connection: DatabaseConnection,
  what: string,
  container: string,
  limit: number
): Promise<void> {
  // 1. Asked again and again until the limit
  const deadline = performance.now() + limit;
  while (performance.now() < deadline) {
    if (await answers(connection)) {
      return;
    }

    // A container that stopped after it started will never answer: said now, with its log
    await throwIfStopped(container, what);
    await Bun.sleep(100);
  }

  // 2. The end of the container's log, which says why it never answered
  throw new Error(
    `${what} did not answer within ${String(limit / 1000)} seconds: ${await logTail(container)}`
  );
}

/**
 * Runs one statement on a database by a connection of its own, which it closes, as a migrate
 * command's connection does through the pooler. It fails when the server has not answered within
 * a minute.
 *
 * @param connection - The address to connect to.
 * @param text - The statement, with `$1`… for its parameters.
 * @param values - The parameters; left out, none.
 * @returns The rows it gave.
 */
export async function queryOn(
  connection: DatabaseConnection,
  text: string,
  values?: unknown[]
): Promise<Record<string, unknown>[]> {
  const client = new Client({
    host: connection.host,
    port: connection.port,
    user: connection.user,
    password: connection.password,
    database: connection.database,
    query_timeout: QUERY_LIMIT
  });
  client.on('error', () => {});
  try {
    await client.connect();
    const result = await client.query<Record<string, unknown>>(text, values);
    return result.rows;
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * Starts a PostgreSQL and a PgBouncer in front of it, and waits until a query goes through
 * PgBouncer. They run on a Docker network made for the start, each published on a port Docker
 * picks on `127.0.0.1` alone, and every container and the network carry the labels
 * {@link POOLER_RUN_LABEL} (this run) and one of the start's own. The passwords are made for the
 * start and reach docker through its environment, never an argument. Everything is removed as the
 * test that called this ends, however it ends (a failed assertion, a thrown error, a timeout), and
 * by {@link Pooler.stop}; a start that fails removes what it made before it says why, and one cut
 * by its test's timeout removes what it makes after the test ended.
 *
 * Call it inside a test, as it registers the removal with the test.
 *
 * @param options - How to start it ({@link PoolerOptions}).
 * @returns The pooler.
 * @throws {Error} When an image can't be pulled, a container can't be started, or a server does
 * not answer in time: with Docker's words and the end of the server's log.
 */
export async function startPooler(options: PoolerOptions): Promise<Pooler> {
  // 1. The names of this start, and the removal that runs as the test ends: a start still running
  // then finds itself ended after each step and removes what it made
  const start = randomUUID();
  const labels = [
    '--label',
    `${POOLER_RUN_LABEL}=${POOLER_RUN}`,
    '--label',
    `${POOLER_START_LABEL}=${start}`
  ];
  const network = `bfloo-test-pooler-${start}`;
  const postgresName = `bfloo-test-postgres-${start}`;
  const pgbouncerName = `bfloo-test-pgbouncer-${start}`;
  let ended = false;
  const stop = async () => {
    ended = true;
    await removeStart(start);
  };
  onTestFinished(stop);
  const stillWanted = () => {
    if (ended) {
      throw new Error('The test ended before the pooler had started.');
    }
  };

  // 2. Everything, undone when any step fails
  try {
    // 2a. What a run that ended left, swept once by this process, and the images, pulled within
    // one budget for both
    swept ??= sweepPoolerLeftovers().catch(() => {});
    await swept;
    const major = options.major ?? PRIMARY_MAJOR;
    const images = {
      postgres: options.images?.postgres ?? PINNED_IMAGES[major],
      pgbouncer: options.images?.pgbouncer ?? PGBOUNCER_IMAGE
    };
    const pullDeadline = performance.now() + PULL_BUDGET;
    await haveImage(images.postgres, pullDeadline);
    await haveImage(images.pgbouncer, pullDeadline);
    stillWanted();

    // 2b. The network, and PostgreSQL on it with its port on the host
    await docker(['network', 'create', ...labels, network]);
    stillWanted();
    const postgresPassword = randomBytes(16).toString('hex');
    const postgresId = await docker(
      [
        'run',
        '--detach',
        ...labels,
        '--name',
        postgresName,
        '--network',
        network,
        '--env',
        'POSTGRES_PASSWORD',
        '--publish',
        `127.0.0.1::${INSIDE_PORT}`,
        images.postgres
      ],
      { POSTGRES_PASSWORD: postgresPassword }
    );
    stillWanted();
    const readyLimit = options.readyLimit ?? 60_000;
    const postgresPort = await publishedPort(
      postgresId,
      'PostgreSQL',
      performance.now() + DOCKER_LIMIT
    );
    const direct: DatabaseConnection = {
      host: '127.0.0.1',
      port: postgresPort,
      user: 'postgres',
      password: postgresPassword,
      major,
      database: 'postgres'
    };
    await waitUntilAnswers(direct, 'PostgreSQL', postgresId, readyLimit);
    stillWanted();

    // 2c. PgBouncer on the network, told where PostgreSQL is by its name there; its address for
    // every database, as the image writes one entry for `*` when the address names none
    const settings: Record<string, string> = {
      AUTH_TYPE: 'scram-sha-256',
      POOL_MODE: options.mode,
      DEFAULT_POOL_SIZE: String(options.poolSize),
      ...options.settings
    };
    const pgbouncerId = await docker(
      [
        'run',
        '--detach',
        ...labels,
        '--name',
        pgbouncerName,
        '--network',
        network,
        '--env',
        'DATABASE_URL',
        ...Object.entries(settings).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
        '--publish',
        `127.0.0.1::${INSIDE_PORT}`,
        images.pgbouncer
      ],
      { DATABASE_URL: `postgres://postgres:${postgresPassword}@${postgresName}:${INSIDE_PORT}` }
    );
    stillWanted();
    const pgbouncerPort = await publishedPort(
      pgbouncerId,
      'PgBouncer',
      performance.now() + DOCKER_LIMIT
    );
    const pooled: DatabaseConnection = { ...direct, port: pgbouncerPort };
    await waitUntilAnswers(pooled, 'PgBouncer', pgbouncerId, readyLimit);
    stillWanted();

    // 2d. What the test works with
    return {
      direct,
      pooled,
      newDatabase: async () => {
        const name = `pooled_${randomBytes(8).toString('hex')}`;
        await queryOn(direct, `CREATE DATABASE ${name}`);
        return {
          direct: { ...direct, database: name },
          pooled: { ...pooled, database: name }
        };
      },
      query: (text, values, database = 'postgres') =>
        queryOn({ ...direct, database }, text, values),
      admin: (command) => queryOn({ ...pooled, database: 'pgbouncer' }, command),
      lockHolders: async (database) => {
        const rows = await queryOn(
          direct,
          `SELECT count(*)::int AS held FROM pg_locks
           WHERE locktype = 'advisory' AND granted AND objid::bigint = $1
             AND database = (SELECT oid FROM pg_database WHERE datname = $2)`,
          [REPLAY_LOCK_KEY, database]
        );
        return Number(rows[0]?.held);
      },
      logOf: async () => {
        const log = await runDocker(['logs', pgbouncerId], {
          env: dockerShell(),
          timeLimit: DOCKER_LIMIT
        });
        return `${log.stdout}${log.stderr}`;
      },
      stop
    };
  } catch (error) {
    // 3. A start that fails leaves nothing behind, and says why
    await removeStart(start).catch(() => {});
    throw error;
  }
}
