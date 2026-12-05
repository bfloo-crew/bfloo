// Test only: the PostgreSQL container the test script (run.ts) starts for a package's run, and the
// playground script (playground.ts) for a person to try bfloo against, through the docker command
// (docs/testing/integration.md, "Where tests live and run"). Each labels its containers its own
// way, so the test script's sweep never touches a playground's

import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

import { errorCode } from '@bfloo/error-code';

import { type PostgresMajor, type PostgresServer, TLS_ONLY_GROUP } from '../harness-env.ts';
import { leftovers, RUN_LABEL } from './plan.ts';
import { type Certificates, SERVER_NAMES } from './tls.ts';

// Where PostgreSQL reads its TLS files inside the container
const TLS_FOLDER = '/etc/bfloo-tls';

// How many connections the server takes at once (as of 2026-11-21): the quick lane runs one worker
// per core, so 12 on a 12-core machine, and each worker's spec files hold about 8 connections at a
// time, so PostgreSQL's default of 100 would run out; 300 leaves a margin
const MAX_CONNECTIONS = 300;

// How long Docker may take to name the port it published, in milliseconds (as of 2026-11-21): it
// named the port 26 ms after `docker run` returned at the most with eight containers started at
// once, and 59 ms with 24 busy processes on 12 cores as well, so 5 s is about 85 times the worst
// seen; a start that waits all of it is a start that failed
const PORT_WAIT = 5000;

// The server settings given on its command line, as `postgres -c name=value` takes them
const SERVER_SETTINGS = ['-c', `max_connections=${MAX_CONNECTIONS}`];

// The access rules of a server with TLS. The image's setup connects over the container's own
// socket; a member of the group `bfloo_test_tls_only` (`testRole`'s kind `tls_only`) is refused
// without TLS, for the specs of a server that only takes encrypted connections (a `+group` in the
// user field, which every major reads: a pattern after `/` is read only from PostgreSQL 16);
// every other login, with or without TLS, is checked by password, as the image's own rules check it
const TLS_ACCESS = [
  'local all all trust',
  `hostnossl all +${TLS_ONLY_GROUP} all reject`,
  'host all all all scram-sha-256'
].join('\n');

// Where the image runs the SQL files it finds, once, as it sets its first server up
const INITDB_FOLDER = '/docker-entrypoint-initdb.d';

// The SQL file that makes the group the access rules refuse without TLS, written into the image's
// setup folder: it runs once per server, so the group is there before any spec connects, and no
// spec makes it (the quick lane's workers would race to)
const TLS_GROUP_FILE = `${INITDB_FOLDER}/bfloo-tls-only-group.sql`;

// The container's first command when it has TLS, run as root as the image starts: writes the
// certificate, the key, the access rules and the group's SQL from its environment or its own text,
// owned by PostgreSQL's user, as PostgreSQL refuses a key another user owns and its setup reads
// the SQL as that user, then hands over to the image's own entrypoint, which sets the server up
// as that user. The files come as text, so no folder of this machine has to be shared with Docker's
const TLS_START = [
  'set -e',
  'umask 077',
  `mkdir -p ${TLS_FOLDER}`,
  `printf %s "$BFLOO_TLS_CERTIFICATE" | base64 -d > ${TLS_FOLDER}/server.crt`,
  `printf %s "$BFLOO_TLS_KEY" | base64 -d > ${TLS_FOLDER}/server.key`,
  `printf %s "$BFLOO_TLS_ACCESS" | base64 -d > ${TLS_FOLDER}/pg_hba.conf`,
  `chown -R postgres:postgres ${TLS_FOLDER}`,
  `printf %s 'CREATE ROLE ${TLS_ONLY_GROUP} NOLOGIN;' > ${TLS_GROUP_FILE}`,
  `chown postgres:postgres ${TLS_GROUP_FILE}`,
  // The umask back to the usual, as the entrypoint inherits it: it makes the folders above the
  // data (PostgreSQL 18's /var/lib/postgresql/18) as root, which under 077 PostgreSQL's user
  // can't enter
  'umask 022',
  [
    'exec docker-entrypoint.sh postgres -c ssl=on',
    `-c ssl_cert_file=${TLS_FOLDER}/server.crt`,
    `-c ssl_key_file=${TLS_FOLDER}/server.key`,
    `-c hba_file=${TLS_FOLDER}/pg_hba.conf`,
    SERVER_SETTINGS.join(' ')
  ].join(' ')
].join('\n');

// What `docker run` is given for a server with TLS, before the image and after it
function withTls(certificates: Certificates): { before: string[]; after: string[] } {
  // Each file as base64, so every byte of it survives an environment variable
  const encoded = (text: string) => Buffer.from(text).toString('base64');

  // The files in the environment, and the start line run by `sh` in place of the image's own
  return {
    before: [
      ...['--env', `BFLOO_TLS_CERTIFICATE=${encoded(certificates.serverCertificate)}`],
      // A throwaway key, made for this run: that `docker inspect` shows it does no harm
      ...['--env', `BFLOO_TLS_KEY=${encoded(certificates.serverKey)}`],
      ...['--env', `BFLOO_TLS_ACCESS=${encoded(`${TLS_ACCESS}\n`)}`],
      ...['--entrypoint', 'sh']
    ],
    after: ['-c', TLS_START]
  };
}

// Runs docker and waits for it, at most `timeout` milliseconds
function docker(args: string[], timeout: number) {
  return Bun.spawnSync(['docker', ...args], { stdin: 'ignore', timeout });
}

/**
 * Lists the containers carrying a label, stopped ones included, with the label's value.
 *
 * @param label - The label's key, such as the test script's `RUN_LABEL`.
 * @returns Each container's ID and the value its label holds.
 * @throws {Error} When Docker can't list the containers.
 */
export function labelledContainers(label: string): { id: string; value: string }[] {
  // 1. Every container carrying the label, by its ID and the label's value
  const listed = docker(
    ['ps', '--all', '--filter', `label=${label}`, '--format', `{{.ID}}\t{{.Label "${label}"}}`],
    20_000
  );
  if (!listed.success) {
    throw new Error(`docker ps failed: ${listed.stderr.toString().trim()}`);
  }

  // 2. Each line read as its ID and its value
  return listed.stdout
    .toString()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id = '', value = ''] = line.split('\t');
      return { id, value };
    });
}

// The IDs of the containers every filter matches, stopped ones included
function containers(...filters: string[]): string[] {
  return docker(
    ['ps', '--all', '--quiet', ...filters.flatMap((filter) => ['--filter', filter])],
    20_000
  )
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
    // Running only when the server answers with its version: some clients exit 0 with no
    // version when they can't reach it, saying why on stderr alone (GitHub's runner, 2026-10-20)
    const info = docker(['info', '--format', '{{.ServerVersion}}'], 20_000);
    return info.success && info.stdout.toString().trim() !== ''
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
    return errorCode(error) === 'EPERM';
  }
}

/**
 * Removes the containers that runs of the test script on this machine left behind when they
 * crashed or were killed (see `leftovers`), with their data volumes. A removal that fails is left
 * to the next run: another run sweeping at the same time may be removing the same container,
 * which Docker refuses twice.
 *
 * @param host - This machine's name.
 * @throws {Error} When Docker can't list the containers.
 */
export function sweepLeftovers(host: string): void {
  // 1. Every container a run labelled, by its ID and the run's name
  const labelled = labelledContainers(RUN_LABEL).map(({ id, value }) => ({ id, run: value }));

  // 2. Those whose run on this machine has ended, removed
  const ids = leftovers(labelled, host, isRunning);
  if (ids.length > 0) {
    removeContainers(ids);
  }
}

/**
 * Says whether Docker has an image already, so pulling it is nothing to wait for.
 *
 * @param image - The image, pinned by digest.
 * @returns `true` when Docker has it.
 */
export function hasImage(image: string): boolean {
  return docker(['image', 'inspect', image], 20_000).success;
}

// How many times a pull is tried before it fails (as of 2026-11-25): the registry limits how many
// pulls an address makes, and a run may pull several images (as of 2026-11-25: one), so a pull
// that fails once may well work a moment later
const PULL_ATTEMPTS = 3;

// How long to wait between two tries of a pull, in milliseconds
const PULL_RETRY_WAIT = 2000;

/**
 * Makes a pull, tried up to three times: a failed try is followed, after a short wait, by another,
 * and the third failure ends it.
 *
 * @param image - The image, for the message.
 * @param attempt - Makes one try of the pull: `undefined` when it worked, else what Docker said
 * (`''` when it said nothing).
 * @param wait - Waits the given milliseconds; a spec passes one that returns at once.
 * @throws {Error} When every try failed, naming the image, the number of tries and the last try's
 * words.
 */
export async function pullWithRetries(
  image: string,
  attempt: () => Promise<string | undefined>,
  wait: (milliseconds: number) => Promise<void>
): Promise<void> {
  // 1. Each try, the next after a wait, until one works
  let said = '';
  for (let tried = 1; tried <= PULL_ATTEMPTS; tried++) {
    const failure = await attempt();
    if (failure === undefined) {
      return;
    }
    said = failure;
    if (tried < PULL_ATTEMPTS) {
      await wait(PULL_RETRY_WAIT);
    }
  }

  // 2. Every try failed: the image, the tries and the last words
  throw new Error(
    `docker pull ${image} failed, tried ${PULL_ATTEMPTS} times (a try takes five minutes at ` +
      `most): check the network, then try again.${said.trim() === '' ? '' : ` Docker said: ${said.trim()}`}`
  );
}

// One try of `docker pull`, five minutes at most: `undefined` when it worked, else what Docker
// said. Unless quiet, Docker's progress goes to the terminal; quiet, its words are kept
async function pullOnce(image: string, quiet: boolean): Promise<string | undefined> {
  // 1. The pull, five minutes at most
  const pull = Bun.spawn(['docker', 'pull', image], {
    stdin: 'ignore',
    stdout: quiet ? 'ignore' : 'inherit',
    stderr: quiet ? 'pipe' : 'inherit',
    timeout: 300_000
  });

  // 2. What Docker says, read as it runs when kept, so a full pipe never stalls it
  const [code, said] = await Promise.all([
    pull.exited,
    pull.stderr instanceof ReadableStream ? pull.stderr.text() : Promise.resolve('')
  ]);
  return code === 0 ? undefined : said;
}

/**
 * Pulls the image unless Docker has it already: a step of its own, with a time limit of its own,
 * so a slow first download isn't mistaken for a server that won't start. It waits without
 * blocking, so a signal stops the run while it pulls. A failed pull is tried again, up to three
 * tries in all ({@link pullWithRetries}).
 *
 * Unless quiet, it says so first, and Docker's progress goes to the terminal; quiet, as the
 * playground shows its own spinner, nothing is shown, and a failure carries what Docker said.
 *
 * @param image - The image, pinned by digest.
 * @param quiet - Whether to show nothing; left out: `false`.
 * @param wait - How it waits between tries, in milliseconds; left out: really.
 * @throws {Error} When all three tries fail or time out.
 */
export async function pullImage(
  image: string,
  quiet = false,
  wait: (milliseconds: number) => Promise<void> = Bun.sleep
): Promise<void> {
  // 1. Docker has it already: nothing to pull
  if (hasImage(image)) {
    return;
  }

  // 2. Said first and shown, as a pull can take a while, unless quiet
  if (!quiet) {
    console.error(`Pulling ${image}, once on this machine.`);
  }

  // 3. The pull, tried up to three times
  await pullWithRetries(image, () => pullOnce(image, quiet), wait);
}

/**
 * Starts PostgreSQL in a container labelled with the run, on a port Docker picks on `127.0.0.1`.
 * A container that stops stays, so its log can say why ({@link lastLines}); whatever happens,
 * {@link removeRunContainers} removes it by the run's label, so one Docker started is never lost
 * for want of its ID.
 *
 * Given certificates, the server takes TLS connections with them, and plain ones as before,
 * except for a member of the group {@link TLS_ONLY_GROUP}, which it refuses without TLS. The
 * group is made once, as the container sets its server up.
 *
 * @param image - The image, pinned by digest, already pulled.
 * @param major - The major the image was chosen for: the server's `major`.
 * @param run - The run's name, for the container's label.
 * @param certificates - The run's certificates, for a server with TLS; left out for one without.
 * @param label - The label's key: the test script's {@link RUN_LABEL} unless given.
 * @returns The server in the container, which may not be ready yet: see {@link waitUntilReady}.
 * @throws {Error} When Docker can't start the container, or names no port for it.
 */
export async function startPostgres(
  image: string,
  major: PostgresMajor,
  run: string,
  certificates?: Certificates,
  label = RUN_LABEL
): Promise<PostgresServer> {
  // 1. The container, labelled with the run, a superuser password made for it, its TLS when given,
  // and PostgreSQL's port published on a port Docker picks
  const password = randomUUID();
  const tls =
    certificates === undefined ? { before: [], after: SERVER_SETTINGS } : withTls(certificates);
  const started = docker(
    [
      'run',
      '--detach',
      '--label',
      `${label}=${run}`,
      '--env',
      `POSTGRES_PASSWORD=${password}`,
      '--publish',
      '127.0.0.1::5432',
      ...tls.before,
      image,
      ...tls.after
    ],
    60_000
  );
  if (!started.success) {
    throw new Error(`docker run failed: ${started.stderr.toString().trim()}`);
  }
  const id = started.stdout.toString().trim();

  // 2. The port Docker picked, which it can name a moment after `docker run` returns, and the
  // server as the specs reach it
  const deadline = performance.now() + PORT_WAIT;
  while (performance.now() < deadline) {
    const port = /^127\.0\.0\.1:(\d+)$/m.exec(
      docker(['port', id, '5432/tcp'], 20_000).stdout.toString()
    )?.[1];
    if (port !== undefined) {
      return {
        host: '127.0.0.1',
        port: Number(port),
        user: 'postgres',
        password,
        major,
        ...(certificates === undefined
          ? {}
          : {
              tls: {
                authority: certificates.authority,
                otherAuthority: certificates.otherAuthority,
                names: [...SERVER_NAMES],
                expired: {
                  certificate: certificates.expiredCertificate,
                  key: certificates.expiredKey
                }
              }
            })
      };
    }
    await Bun.sleep(20);
  }

  // 3. No port after PORT_WAIT: the start failed
  throw new Error(`Docker named no port on 127.0.0.1 for the PostgreSQL container ${id}.`);
}

/**
 * Says whether a run's container has stopped, or is gone.
 *
 * @param run - The run's name, as its container's label holds it.
 * @param label - The label's key: the test script's {@link RUN_LABEL} unless given.
 * @returns `true` unless a container labelled with the run is running.
 */
export function hasStopped(run: string, label = RUN_LABEL): boolean {
  return containers(`label=${label}=${run}`, 'status=running').length === 0;
}

/**
 * Gives the last lines a run's container wrote: once it has stopped, they say why, such as a key
 * PostgreSQL refused.
 *
 * @param run - The run's name, as its container's label holds it.
 * @param label - The label's key: the test script's {@link RUN_LABEL} unless given.
 * @returns Its last 20 lines of log, both streams, or an empty string when there is none.
 */
export function lastLines(run: string, label = RUN_LABEL): string {
  // No container, no lines
  const [id] = containers(`label=${label}=${run}`);
  if (id === undefined) {
    return '';
  }
  const logs = docker(['logs', '--tail', '20', id], 20_000);
  return `${logs.stdout.toString()}${logs.stderr.toString()}`.trim();
}

/**
 * Waits until the server answers a query over TCP, giving up at once when its container stops.
 *
 * @param server - The server to wait for.
 * @param stopped - Says whether the server's container has stopped, as {@link hasStopped} does.
 * @param timeout - How long to wait, in milliseconds.
 * @throws {Error} When the server hasn't answered in time, with the last failure, or its container
 * stopped first.
 */
export async function waitUntilReady(
  server: PostgresServer,
  stopped: () => boolean,
  timeout = 30_000
): Promise<void> {
  // 1. Tries over TCP, as the specs connect, until the deadline: Docker's port answers before
  // PostgreSQL does, and the image's first server, for its setup, listens on a local socket only,
  // so a check inside the container would pass too early (as of 2026-10-18)
  const deadline = performance.now() + timeout;
  let failure: unknown;
  while (performance.now() < deadline) {
    // 2. A connection and a query; the failure kept, the connection closed either way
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
    // 3. A server that refused to start, as over a key it can't read, never answers: waiting out
    // the time would only hide why
    if (stopped()) {
      throw new Error('Its container stopped before it answered.');
    }
    await Bun.sleep(50);
  }

  // 4. Time up: the last failure says why
  const reason = failure instanceof Error ? failure.message : String(failure);
  throw new Error(`PostgreSQL didn't answer within ${timeout / 1000} s (${reason}).`);
}

/**
 * Compares the version a server reports with the major its image was chosen for.
 *
 * @param versionNumber - The server's `server_version_num`, such as `160004` for 16.4.
 * @param major - The major the image was chosen for, the number of its stage.
 * @returns What is wrong, naming both majors, or `undefined` when the server is that major.
 */
export function majorProblem(versionNumber: number, major: PostgresMajor): string | undefined {
  // The major is the version number's ten-thousands, such as 16 in 160004
  const reported = Math.floor(versionNumber / 10_000);
  return reported === major
    ? undefined
    : `The server says it is PostgreSQL ${reported} (server_version_num ${versionNumber}), but its ` +
        `image was chosen for PostgreSQL ${major}: check the digest under pg${major} in postgres.Dockerfile.`;
}

/**
 * Reads the number a server answered `SHOW server_version_num` with.
 *
 * @param reported - The answer's value: a string of digits, such as `'160004'`.
 * @returns The version number.
 * @throws {Error} When the answer is not a whole number, naming it.
 */
export function versionNumberFrom(reported: unknown): number {
  // A whole number, or the answer said in the message (an empty answer reads as 0, so it is
  // refused)
  const number = Number(reported);
  if (reported === '' || !Number.isInteger(number)) {
    throw new Error(
      `The server's version could not be read: server_version_num answered '${String(reported)}'.`
    );
  }
  return number;
}

/**
 * Checks that a server that answers runs the major its image was chosen for, which catches a
 * digest pinned under the wrong stage of the Dockerfile.
 *
 * @param server - The server, ready.
 * @param major - The major its image was chosen for.
 * @throws {Error} When the server's version can't be read ({@link versionNumberFrom}), or it runs
 * another major ({@link majorProblem}).
 */
export async function requireMajor(server: PostgresServer, major: PostgresMajor): Promise<void> {
  // 1. The server's version number, over TCP as the specs connect, the connection closed either way
  const client = new Client({ ...server, database: 'postgres', connectionTimeoutMillis: 5000 });
  client.on('error', () => {});
  let versionNumber: number;
  try {
    await client.connect();
    const { rows } = await client.query('SHOW server_version_num');
    versionNumber = versionNumberFrom(rows[0]?.server_version_num);
  } finally {
    await client.end();
  }

  // 2. The comparison
  const problem = majorProblem(versionNumber, major);
  if (problem !== undefined) {
    throw new Error(problem);
  }
}

/**
 * Stops and removes every container labelled with a run or a playground, at once, with its data
 * volume, waiting for Docker: fit for a handler of the process's end. A test run's container that
 * stays is left to a later run's sweep; a playground's, to the next `bun run playground --clean`.
 *
 * @param run - The run's or the playground's name, as its containers' label holds it.
 * @param label - The label's key: the test script's {@link RUN_LABEL} unless given.
 * @returns Whether none is left: `false` when Docker refused a removal.
 */
export function removeRunContainers(run: string, label = RUN_LABEL): boolean {
  // Every container carrying the label, removed together, and Docker's word on it
  const ids = containers(`label=${label}=${run}`);
  return ids.length === 0 || removeContainers(ids);
}

// Stops and removes containers, each with its anonymous volumes, and whether Docker removed them
// all: the PostgreSQL image keeps its data in one, which a removal without `--volumes` leaves
// behind for good, a few dozen MB a run. A volume with a name is never removed
function removeContainers(ids: readonly string[]): boolean {
  return docker(['rm', '--force', '--volumes', ...ids], 60_000).success;
}
