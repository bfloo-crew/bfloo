#!/usr/bin/env -S bun --no-env-file
// Test only: the test script, `bfloo-test`, that every package's `test` script runs
// (docs/testing/README.md, "Commands"). It runs in the package's folder:
// 1. in a package with binary specs, it builds the binary once, with the package's own `build`,
//    then runs it once with `--version`, its output not shown, so the first launch of a freshly
//    built binary (the slow one) isn't a test's. That run has a generous limit of its own, not a
//    test's, and a binary that doesn't start ends the run;
// 2. in a package whose specs import describePostgres, it starts one PostgreSQL container for the
//    run, of the primary major (`PRIMARY_MAJOR`) of the four the Dockerfile pins, checked to be
//    that major once it answers, after removing the ones crashed runs left behind, with TLS from
//    certificates this machine's openssl makes for the run. Without Docker, those suites are
//    skipped locally, and listed after the run; without openssl, so are the suites that ask for
//    TLS; in CI, the run fails instead;
// 3. it runs `bun test` in two lanes, each spec file in a fresh process state, a time limit of 20
//    seconds a test, no `.env` file read, no libpq `PG*` variable, and the harness's setup. It
//    lists the files itself and passes them as explicit paths. The quick lane comes first: every
//    file that starts no container of its own, run together by worker processes (one per core, or
//    BFLOO_TEST_WORKERS), with a stand-in `docker` first on the PATH that fails any spec running
//    docker, saying to name it `*.docker.spec.ts`. The container lane follows, also when the quick
//    lane failed: the `*.docker.spec.ts` files, one at a time, so Docker never boots more than one
//    file's containers at once. A lane with no file is not run. The person's arguments pass on:
//    a path filter selects files within each lane (a substring of the path; a `./` or `/` start
//    names one file, or the files under a folder), a flag goes to both lanes, except `--parallel`,
//    which the script refuses, as it sets the workers itself; a test name pattern (`-t`) also
//    passes `--pass-with-no-tests`, as it often matches in one lane only. The container is
//    removed after, also when a lane fails or the run is stopped, whenever the signal comes. A
//    container that stopped before PostgreSQL answered has its last lines shown first;
// 4. it lists the suites it skipped, and notes them for verify's Tests line. When verify runs the
//    tests (BFLOO_TEST_PROGRESS), it also writes how many files both lanes will run, once, as
//    the first lane starts, and the setup a line as each file ends;
// 5. when the run failed (a lane, the build, the binary's start, Docker in CI, PostgreSQL's start),
//    it writes the log of the run (runner/failure-log.ts: a file in the repository's
//    `.test-failures/`, the newest 20 kept) and says its path as its last line, and in verify's
//    progress file. Each lane's output is shown as it comes and kept for the log, so a lane's
//    stdout and stderr are pipes this script reads (as of 2026-11-23); a run that passes, or that
//    a signal stops, writes nothing, and a wrong BFLOO_TEST_WORKERS, a `--parallel` flag or no
//    spec file ends the run with a message and writes no log.
// Exit codes: 0 every test passed; 1 a test failed, or the build, the built binary's start,
// PostgreSQL, a wrong BFLOO_TEST_WORKERS or a `--parallel` flag did; 128 and the signal's number
// when one stopped the run; another, the first failed lane's `bun test` code.
//
// The first line turns off Bun's own `.env` loading for this script: without it, Bun would read
// the folder's `.env` into this process, and the environment handed to `bun test` would carry it

import type { Subprocess } from 'bun';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BINARY_VARIABLE,
  HARNESS_VARIABLE,
  imagesFrom,
  NOTES_VARIABLE,
  POSTGRES_SKIPPED_VARIABLE,
  POSTGRES_VARIABLE,
  type PostgresServer,
  PRIMARY_MAJOR,
  PROGRESS_FAILURE_LOG,
  PROGRESS_FILES,
  PROGRESS_VARIABLE,
  SKIP_LOG_VARIABLE,
  TLS_SKIPPED_VARIABLE,
  WORKERS_VARIABLE
} from './harness-env.ts';
import { packageName } from './package-name.ts';
import {
  dockerProblem,
  hasStopped,
  lastLines,
  pullImage,
  removeRunContainers,
  requireMajor,
  startPostgres,
  sweepLeftovers,
  waitUntilReady
} from './runner/container.ts';
import { type DockerGuard, makeDockerGuard, withFirstOnPath } from './runner/docker-guard.ts';
import { commitOf, type LogStep, rootOf, writeFailureLog } from './runner/failure-log.ts';
import {
  binaryPath,
  findBinarySpecs,
  findPostgresSpecs,
  findSpecFiles,
  inCi,
  lanesOf,
  parallelProblem,
  POSTGRES_DOCKERFILE,
  runName,
  selectFiles,
  skipReport,
  splitArguments,
  testCommand,
  workerCount
} from './runner/plan.ts';
import { makeCertificates, opensslProblem } from './runner/tls.ts';

// The name of the quick lane, in what the script says and in the failure log
const QUICK_LANE = 'Quick lane';

// The name of the container lane, likewise
const CONTAINER_LANE = 'Container lane';

// The signals the script passes on to what it runs, and stops on while PostgreSQL starts
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

// The exit code for each, 128 and the signal's number, as a shell gives it
const SIGNAL_CODES: Record<(typeof SIGNALS)[number], number> = {
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143
};

// Whether a signal has reached the script: the run is being stopped, so no lane starts after it,
// and the exit code stays the signal's
let stopped = false;

// The command the script is running now, if any, which a signal is passed on to
let current: Subprocess | undefined;

// Notes a signal as the run's stop, and passes it on to the command running now. Registered for
// every signal for the whole run (except while PostgreSQL starts, see `stopStarting`), so one that
// arrives between two commands, or while the guard or the container is being made or removed,
// still lets the script reach its `finally`: a signal sent to this script alone (as `verify` sends
// one on Ctrl+C, through `bun run`) would otherwise end it and leave what it started behind
const forward = (signal: (typeof SIGNALS)[number]) => {
  stopped = true;
  process.exitCode = SIGNAL_CODES[signal];
  current?.kill(signal);
};

// Hands the signals to `forward`, or takes them back from it
const forwardSignals = (on: boolean) => {
  for (const signal of SIGNALS) {
    if (on) {
      process.on(signal, forward);
    } else {
      process.off(signal, forward);
    }
  }
};

// Shows a command's stream on the script's own as it writes, and keeps each piece, in the order the
// pieces came from both streams, for the failure log
async function tee(
  stream: ReadableStream<Uint8Array>,
  to: NodeJS.WriteStream,
  pieces: string[]
): Promise<void> {
  // Each chunk shown as it comes, and decoded for the log, a character cut between two chunks held
  // for the next
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    to.write(chunk);
    pieces.push(decoder.decode(chunk, { stream: true }));
  }
  pieces.push(decoder.decode());
}

// Runs a command with this script's output, which it also keeps; a signal the script receives while
// it runs is passed on to it (`forward`). Its output is a pipe the script reads, so Bun prints it
// plain, as under `verify`
async function runForwarding(command: string[], env: Record<string, string | undefined>) {
  // 1. The command, its output read by the script, noted as the one a signal goes to
  const child = Bun.spawn(command, {
    cwd: process.cwd(),
    env,
    stdin: 'inherit',
    stdout: 'pipe',
    stderr: 'pipe'
  });
  current = child;

  // 2. Both streams shown and kept as the command writes: one left unread would stall it
  const pieces: string[] = [];
  await Promise.all([
    tee(child.stdout, process.stdout, pieces),
    tee(child.stderr, process.stderr, pieces)
  ]);

  // 3. Its exit code once it ends, no longer the one a signal goes to. Ended by a signal, the
  // command reports 128 and the signal's number
  const exitCode = await child.exited;
  current = undefined;
  return { exitCode, output: pieces.join('') };
}

// How long the built binary's first run may take, in milliseconds: generous, as the first launch of
// a freshly built binary is the slow one, and only there to end a hang (as of 2026-11-12)
const WARM_UP_LIMIT = 60_000;

// Runs the built binary once with `--version`, its output not shown, and says whether it started
// and exited with 0 within the limit, with what it printed for the failure log; a signal the script
// receives meanwhile stops it (`forward`)
async function binaryStarts(
  binary: string,
  env: Record<string, string | undefined>
): Promise<{ started: boolean; output: string }> {
  // Runs it; a program that can't be launched counts as one that did not start
  try {
    const child = Bun.spawn([binary, '--version'], {
      cwd: process.cwd(),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: WARM_UP_LIMIT,
      killSignal: 'SIGKILL'
    });
    current = child;

    // Starting means exit code 0, not a kill by the limit or another signal; what it printed is
    // kept, never shown
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ]);
    return { started: code === 0, output: out + err };
  } catch (error) {
    return { started: false, output: error instanceof Error ? error.message : String(error) };
  } finally {
    current = undefined;
  }
}

// Ends the script at once, with the signal's exit code, when a signal has stopped the run
function exitIfStopped() {
  if (stopped) {
    process.exit(process.exitCode);
  }
}

// The package's folder, where the script runs
const folder = process.cwd();

// The environment the build and the tests get: this script's, marked as the harness's. libpq's PG*
// variables are left out: pg reads PGSSLMODE, PGPASSWORD and the rest for any option a connection
// isn't given, so a developer's own would change how the specs reach the server
const env: Record<string, string | undefined> = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('PG'))),
  [HARNESS_VARIABLE]: '1'
};

// 0. What the run is asked to do, checked before anything starts: how many workers the quick lane
// gets, which spec files the person's filters select, and the lane of each. A wrong number of
// workers, or filters that select no file, end the run here, before a build or a container
const workers = workerCount(process.env[WORKERS_VARIABLE], availableParallelism());
if ('problem' in workers) {
  console.error(workers.problem);
  process.exit(1);
}
// The person's arguments told apart: the path filters that select files, and the flags for `bun test`
const { filters, flags } = splitArguments(process.argv.slice(2));
// A `--parallel` among them would reach both lanes: the harness sets the workers itself
const parallel = parallelProblem(flags);
if (parallel !== undefined) {
  console.error(parallel);
  process.exit(1);
}
// The spec files the filters select, split by the lane each runs in
const lanes = lanesOf(selectFiles(findSpecFiles(folder), filters, folder));
if (lanes.quick.length + lanes.container.length === 0) {
  console.error(
    filters.length === 0
      ? 'This package has no spec files under src/.'
      : `No spec file matches ${filters.map((filter) => `'${filter}'`).join(', ')}.`
  );
  process.exit(1);
}

// How many workers the quick lane gets, taken out of the checked `workers` for the functions below
const quickWorkers = workers.workers;

// The steps the run took (the build, the lanes), each with how it ended, for the log of a failed run
const steps: LogStep[] = [];

// Writes the log of the run if any step failed and no signal stopped it, notes its path for
// `verify` when it asked (PROGRESS_VARIABLE), and says where it is: the script's last line
function reportFailure() {
  // 1. A run that passed writes nothing, and one a signal stopped is not a failure
  if (stopped || steps.every((step) => step.exitCode === 0)) {
    return;
  }

  // 2. The log, in the repository's logs folder
  const written = writeFailureLog(rootOf(folder), {
    date: new Date(),
    pid: process.pid,
    packageName: packageName(folder),
    folder,
    commit: commitOf(folder),
    workers: steps.some((step) => step.name === QUICK_LANE) ? quickWorkers : undefined,
    flags,
    steps
  });
  if ('problem' in written) {
    console.error(`The log of this failed run could not be written: ${written.problem}`);
    return;
  }

  // 3. Its path noted for `verify`, and said last
  const progress = process.env[PROGRESS_VARIABLE];
  if (progress !== undefined) {
    appendFileSync(progress, `${packageName(folder)}\t${PROGRESS_FAILURE_LOG}\t${written.path}\n`);
  }
  console.error(`Log of this failed run: ${written.path}`);
}

// Ends the run with a failure no test caused (the build, Docker in CI, PostgreSQL's start): the
// message said, then the log, whose path is the last line
function endFailed(step: LogStep, message: string, code: number): never {
  console.error(message);
  steps.push({ ...step, output: `${step.output}${message}\n` });
  reportFailure();
  process.exit(code);
}

// The signals passed on to whatever the script runs, from here on
forwardSignals(true);

// 1. A package with binary specs: the binary built once, with the package's own build, run once so
// no test pays for its slow first launch, and named for the specs; a failed build, or a binary
// that doesn't start, ends the run, and so does a signal
if (findBinarySpecs(folder).length > 0) {
  const build = [process.execPath, 'run', 'build'];
  const built = await runForwarding(build, env);
  exitIfStopped();
  if (built.exitCode !== 0) {
    endFailed(
      { name: 'Build', command: build, exitCode: built.exitCode, output: built.output },
      'The build failed, so the binary specs have no binary to run.',
      built.exitCode > 128 ? built.exitCode : 1
    );
  }
  const binary = binaryPath(folder, process.platform);
  const started = await binaryStarts(binary, env);
  exitIfStopped();
  if (!started.started) {
    endFailed(
      { name: 'Built binary', command: [binary, '--version'], exitCode: 1, output: started.output },
      "The built binary didn't start, so the binary specs have no binary to run.",
      1
    );
  }
  env[BINARY_VARIABLE] = binary;
}

// The run's name, which labels its container; set once the script starts PostgreSQL
let run: string | undefined;

// What the run skips, why, and the file describePostgres logs the suites in; set when it skips
// the suites that need PostgreSQL, or those that need its TLS
let skipping: { kind: 'postgres' | 'tls'; reason: string; log: string } | undefined;

// Marks the run as skipping the PostgreSQL suites, or the TLS ones, with why, and makes the file
// describePostgres logs them in
const skip = (kind: 'postgres' | 'tls', reason: string) => {
  const log = join(mkdtempSync(join(tmpdir(), 'bfloo-test-skips-')), 'skipped.txt');
  env[kind === 'postgres' ? POSTGRES_SKIPPED_VARIABLE : TLS_SKIPPED_VARIABLE] = reason;
  env[SKIP_LOG_VARIABLE] = log;
  skipping = { kind, reason, log };
};

// Removes the skip log's folder, its suites read or no longer wanted
const removeSkipLog = () => {
  if (skipping !== undefined) {
    rmSync(join(skipping.log, '..'), { recursive: true, force: true });
  }
};

// Stopped while PostgreSQL starts, the script removes what Docker started for the run before it
// ends, found by the run's label, as a container can exist before its ID reaches the script; once
// the tests run, it forwards the signal to them and removes the container after they end
const stopStarting = (signal: (typeof SIGNALS)[number]) => {
  if (run !== undefined) {
    removeRunContainers(run);
  }
  removeSkipLog();
  process.exit(SIGNAL_CODES[signal]);
};

// 2. A package whose specs use PostgreSQL: the server started for the run, or its suites skipped
if (findPostgresSpecs(folder).length > 0) {
  // What keeps PostgreSQL from starting; in CI, no Docker fails the run, as CI runs every spec
  const problem = dockerProblem();
  if (problem !== undefined && inCi(process.env)) {
    endFailed(
      { name: 'Docker', exitCode: 1, output: '' },
      `${problem}, and CI runs every PostgreSQL spec: the run needs Docker.`,
      1
    );
  }

  // What keeps its TLS from starting, where Docker runs; in CI, no openssl fails the run too
  const tlsProblem = problem === undefined ? opensslProblem() : undefined;
  if (tlsProblem !== undefined && inCi(process.env)) {
    endFailed(
      { name: 'openssl', exitCode: 1, output: '' },
      `${tlsProblem}, and CI runs every TLS spec: the run needs openssl.`,
      1
    );
  }

  // No Docker here: every PostgreSQL suite skipped
  if (problem !== undefined) {
    skip('postgres', problem);
  } else {
    // Docker without openssl: the TLS suites skipped
    if (tlsProblem !== undefined) {
      skip('tls', tlsProblem);
    }

    // The run's name, for its container's label, and the signals that stop a start halfway
    const host = hostname();
    const name = runName(host, process.pid);
    run = name;
    forwardSignals(false);
    for (const signal of SIGNALS) {
      process.on(signal, stopStarting);
    }

    // The server: certificates, crashed runs' containers swept, the pinned image pulled, the
    // container started and waited for, and its major checked against its image's stage; any
    // failure ends the run, its container gone
    let server: PostgresServer;
    try {
      // Before the pull, so a broken openssl fails the run without waiting for a download
      const certificates = tlsProblem === undefined ? makeCertificates() : undefined;
      sweepLeftovers(host);
      const image = imagesFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'))[PRIMARY_MAJOR];
      await pullImage(image);
      server = await startPostgres(image, name, certificates);
      await waitUntilReady(server, () => hasStopped(name));
      await requireMajor(server, PRIMARY_MAJOR);
    } catch (error) {
      // A container that stopped says why in its last lines, read before it is removed
      const said = hasStopped(name) ? lastLines(name) : '';
      removeRunContainers(name);
      removeSkipLog();
      endFailed(
        { name: 'PostgreSQL', exitCode: 1, output: '' },
        `PostgreSQL didn't start, so its specs can't run. ${error instanceof Error ? error.message : String(error)}` +
          (said === '' ? '' : `\nIts container's last lines:\n${said}`),
        1
      );
    }

    // Started: the signals handed back to `forward`, for the tests, and the server described for
    // the specs
    for (const signal of SIGNALS) {
      process.off(signal, stopStarting);
    }
    forwardSignals(true);
    env[POSTGRES_VARIABLE] = JSON.stringify(server);
  }
}

// Notes for `verify`, when it asked (PROGRESS_VARIABLE), how many spec files the run will run, so it
// can count the files done against the total
function announceFiles(count: number) {
  const progress = process.env[PROGRESS_VARIABLE];
  if (progress !== undefined) {
    appendFileSync(progress, `${packageName(folder)}\t${PROGRESS_FILES}\t${count}\n`);
  }
}

// Says on stderr, where Bun's own lines go, which lane starts and how many files it runs
function sayLane(name: string, count: number, how: string) {
  console.error(`${name}: ${count} spec ${count === 1 ? 'file' : 'files'}, ${how}`);
}

// The stand-in `docker` the quick lane runs with, made when that lane runs
let guard: DockerGuard | undefined;

// 3. The tests, in two lanes. The quick lane first, with the stand-in `docker` first on its PATH;
// then the container lane, with the real one, also when the quick lane failed, unless a signal
// stopped the run. Each lane with no file is left out. The script's exit code is the first failed
// lane's, or the signal's when one stopped the run, and the stand-in and the container are removed
// however the lanes end. The files of both lanes are announced once, before the first starts, so
// the total `verify` counts the done files against doesn't move when the second lane starts
announceFiles(lanes.quick.length + lanes.container.length);
try {
  // 3a. The quick lane: every file that starts no container, run together by the workers
  let quick = 0;
  if (lanes.quick.length > 0) {
    guard = makeDockerGuard();
    sayLane(
      QUICK_LANE,
      lanes.quick.length,
      `${quickWorkers} ${quickWorkers === 1 ? 'worker' : 'workers'}`
    );
    const command = testCommand(process.execPath, lanes.quick, flags, quickWorkers);
    const ran = await runForwarding(command, withFirstOnPath(env, guard.folder));
    quick = ran.exitCode;
    steps.push({ name: QUICK_LANE, command, exitCode: quick, output: ran.output });
  }

  // 3b. The container lane: the files that start containers, one at a time, so Docker never boots
  // more than one file's containers at once
  let container = 0;
  if (lanes.container.length > 0 && !stopped) {
    sayLane(CONTAINER_LANE, lanes.container.length, 'one at a time');
    const command = testCommand(process.execPath, lanes.container, flags);
    const ran = await runForwarding(command, env);
    container = ran.exitCode;
    steps.push({ name: CONTAINER_LANE, command, exitCode: container, output: ran.output });
  }

  // 3c. The first lane that failed gives the code, unless a signal stopped the run, which keeps
  // the signal's
  if (!stopped) {
    process.exitCode = quick === 0 ? container : quick;
  }
} catch (error) {
  // 3d. A script that broke itself (a spawn that failed, say) is a failure with no test's name:
  // what it threw goes in the log, and the run ends with code 1 as an uncaught error would
  const said = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(said);
  steps.push({ name: 'The test script', exitCode: 1, output: said });
  process.exitCode = 1;
} finally {
  guard?.remove();
  if (run !== undefined) {
    removeRunContainers(run);
  }
}

// 4. The suites skipped for want of PostgreSQL, or of its TLS, listed by name, as Bun's own summary
// only counts them, and noted for verify's Tests line
if (skipping !== undefined) {
  // The suites the run logged, none when no suite got as far as logging, and the log gone
  const suites = existsSync(skipping.log)
    ? readFileSync(skipping.log, 'utf8').split('\n').filter(Boolean)
    : [];
  removeSkipLog();

  // The list for the person, and the note for verify's Tests line when verify runs the tests
  if (suites.length > 0) {
    const { list, note } = skipReport(suites, skipping.reason, skipping.kind);
    console.log(`\n${list}`);
    const notes = process.env[NOTES_VARIABLE];
    if (notes !== undefined) {
      appendFileSync(notes, `${note}\n`);
    }
  }
}

// 5. A run that failed leaves its log, whose path is the last line the script prints
reportFailure();
