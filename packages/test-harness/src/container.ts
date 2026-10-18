// Test only: the PostgreSQL container the test script (run.ts) starts for a package's run, through
// the docker command (docs/testing/integration.md, "Where tests live and run")

// Packages
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

// Project
import { RUN_LABEL, leftovers } from './test-script.ts';

/** A PostgreSQL server the test script started: where it listens, and the superuser's login. */
export interface PostgresServer {
  /** Always `127.0.0.1`. */
  host: string;
  /** The port Docker picked, never 5432. */
  port: number;
  /** The superuser, `postgres`. */
  user: string;
  /** The superuser's password, made for the run. */
  password: string;
}

// Runs docker and waits for it, at most `timeout` milliseconds
function docker(args: string[], timeout: number) {
  return Bun.spawnSync(['docker', ...args], { stdin: 'ignore', timeout });
}

// The IDs of the containers a filter matches, stopped ones included
function containers(filter: string): string[] {
  return docker(['ps', '--all', '--quiet', '--filter', filter], 20_000)
    .stdout.toString()
    .split('\n')
    .filter(Boolean);
}

/**
 * Says why Docker can't run a container here, if it can't.
 *
 * @returns `Docker isn't installed` or `Docker isn't running`, or `undefined` when it can run one.
 */
export function dockerProblem(): string | undefined {
  try {
    return docker(['info', '--format', '{{.ServerVersion}}'], 20_000).success
      ? undefined
      : "Docker isn't running";
  } catch {
    // Bun throws when the command isn't on the PATH
    return "Docker isn't installed";
  }
}

// Whether a process runs on this machine. `kill` with signal 0 checks without sending anything; a
// process of another user's answers EPERM, and is running all the same
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/**
 * Removes the containers that runs of the test script on this machine left behind when they
 * crashed or were killed (see `leftovers`). A removal that fails is left to the next run: another
 * run sweeping at the same time may be removing the same container, which Docker refuses twice.
 *
 * @param host - This machine's name.
 * @throws {Error} When Docker can't list the containers.
 */
export function sweepLeftovers(host: string): void {
  const listed = docker(
    [
      'ps',
      '--all',
      '--filter',
      `label=${RUN_LABEL}`,
      '--format',
      `{{.ID}}\t{{.Label "${RUN_LABEL}"}}`
    ],
    20_000
  );
  if (!listed.success) {
    throw new Error(`docker ps failed: ${listed.stderr.toString().trim()}`);
  }
  const labelled = listed.stdout
    .toString()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id = '', run = ''] = line.split('\t');
      return { id, run };
    });
  const ids = leftovers(labelled, host, isRunning);
  if (ids.length > 0) {
    docker(['rm', '--force', ...ids], 60_000);
  }
}

/**
 * Pulls the image unless Docker has it already: a step of its own, with a time limit of its own,
 * so a slow first download isn't mistaken for a server that won't start. Docker's progress goes to
 * the terminal. It waits without blocking, so a signal stops the run while it pulls.
 *
 * @param image - The image, pinned by digest.
 * @throws {Error} When the pull fails or takes more than five minutes.
 */
export async function pullImage(image: string): Promise<void> {
  if (docker(['image', 'inspect', image], 20_000).success) {
    return;
  }
  console.error(`Pulling ${image}, once on this machine (about 115 MB as of 2026-10-18).`);
  const pull = Bun.spawn(['docker', 'pull', image], {
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
    timeout: 300_000
  });
  if ((await pull.exited) !== 0) {
    throw new Error(
      `docker pull ${image} failed, or took more than five minutes: check the network, then run the tests again.`
    );
  }
}

/**
 * Starts PostgreSQL in a container labelled with the run, on a port Docker picks on `127.0.0.1`.
 * The container is removed once it stops. Whatever happens here, {@link removeRunContainers}
 * removes it by the run's label, so one Docker started is never lost for want of its ID.
 *
 * @param image - The image, pinned by digest, already pulled.
 * @param run - The run's name, for the container's label.
 * @returns The server in the container, which may not be ready yet: see {@link waitUntilReady}.
 * @throws {Error} When Docker can't start the container, or names no port for it.
 */
export async function startPostgres(image: string, run: string): Promise<PostgresServer> {
  const password = randomUUID();
  const started = docker(
    [
      'run',
      '--detach',
      '--rm',
      '--label',
      `${RUN_LABEL}=${run}`,
      '--env',
      `POSTGRES_PASSWORD=${password}`,
      '--publish',
      '127.0.0.1::5432',
      image
    ],
    60_000
  );
  if (!started.success) {
    throw new Error(`docker run failed: ${started.stderr.toString().trim()}`);
  }
  const id = started.stdout.toString().trim();

  // Docker can name the port a moment after `docker run` returns
  const deadline = performance.now() + 5000;
  while (performance.now() < deadline) {
    const port = /^127\.0\.0\.1:(\d+)$/m.exec(
      docker(['port', id, '5432/tcp'], 20_000).stdout.toString()
    )?.[1];
    if (port !== undefined) {
      return { host: '127.0.0.1', port: Number(port), user: 'postgres', password };
    }
    await Bun.sleep(20);
  }
  throw new Error(`Docker named no port on 127.0.0.1 for the PostgreSQL container ${id}.`);
}

/**
 * Waits until the server answers a query over TCP.
 *
 * @param server - The server to wait for.
 * @param timeout - How long to wait, in milliseconds.
 * @throws {Error} When the server hasn't answered in time, with the last failure.
 */
export async function waitUntilReady(server: PostgresServer, timeout = 30_000): Promise<void> {
  // Over TCP, as the specs connect: Docker's port answers before PostgreSQL does, and the image's
  // first server, for its setup, listens on a local socket only, so a check inside the container
  // would pass too early (as of 2026-10-18)
  const deadline = performance.now() + timeout;
  let failure: unknown;
  while (performance.now() < deadline) {
    const client = new Client({ ...server, database: 'postgres', connectionTimeoutMillis: 1000 });
    // A connection the server drops while starting is an `error` event, which would end the
    // process with no listener: the failed connect says the same
    client.on('error', () => {});
    try {
      await client.connect();
      await client.query('SELECT 1');
      return;
    } catch (error) {
      failure = error;
    } finally {
      await client.end();
    }
    await Bun.sleep(50);
  }
  const reason = failure instanceof Error ? failure.message : String(failure);
  throw new Error(`PostgreSQL didn't answer within ${timeout / 1000} s (${reason}).`);
}

/**
 * Stops and removes every container labelled with a run, at once, waiting for Docker: fit for a
 * handler of the process's end. A removal that fails is left to a later run's sweep.
 *
 * @param run - The run's name, as its containers' label holds it.
 */
export function removeRunContainers(run: string): void {
  const ids = containers(`label=${RUN_LABEL}=${run}`);
  if (ids.length > 0) {
    docker(['rm', '--force', ...ids], 60_000);
  }
}
