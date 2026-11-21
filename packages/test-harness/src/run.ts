#!/usr/bin/env -S bun --no-env-file
// Test only: the test script, `bfloo-test`, that every package's `test` script runs
// (docs/testing/README.md, "Commands"). It runs in the package's folder:
// 1. in a package with binary specs, it builds the binary once, with the package's own `build`,
//    then runs it once with `--version`, its output not shown, so the first launch of a freshly
//    built binary (the slow one) isn't a test's. That run has a generous limit of its own, not a
//    test's, and a binary that doesn't start ends the run;
// 2. in a package whose specs import describePostgres, it starts one PostgreSQL 16 container for the
//    run, after removing the ones crashed runs left behind, with TLS from certificates this
//    machine's openssl makes for the run. Without Docker, those suites are skipped locally, and
//    listed after the run; without openssl, so are the suites that ask for TLS; in CI, the run
//    fails instead;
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
//    the first lane starts, and the setup a line as each file ends.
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
  NOTES_VARIABLE,
  POSTGRES_SKIPPED_VARIABLE,
  POSTGRES_VARIABLE,
  type PostgresServer,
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
  startPostgres,
  sweepLeftovers,
  waitUntilReady
} from './runner/container.ts';
import { type DockerGuard, makeDockerGuard, withFirstOnPath } from './runner/docker-guard.ts';
import {
  binaryPath,
  findBinarySpecs,
  findPostgresSpecs,
  findSpecFiles,
  imageFrom,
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

// Runs a command with this script's output; a signal the script receives while it runs is passed on
// to it (`forward`)
async function runForwarding(command: string[], env: Record<string, string | undefined>) {
  // 1. The command, writing to this script's own streams, noted as the one a signal goes to
  const child = Bun.spawn(command, {
    cwd: process.cwd(),
    env,
    stdio: ['inherit', 'inherit', 'inherit']
  });
  current = child;

  // 2. Its exit code once it ends, no longer the one a signal goes to. Ended by a signal, the
  // command reports 128 and the signal's number
  const exitCode = await child.exited;
  current = undefined;
  return exitCode;
}

// How long the built binary's first run may take, in milliseconds: generous, as the first launch of
// a freshly built binary is the slow one, and only there to end a hang (as of 2026-11-12)
const WARM_UP_LIMIT = 60_000;

// Runs the built binary once with `--version`, its output not shown, and says whether it started
// and exited with 0 within the limit; a signal the script receives meanwhile stops it (`forward`)
async function binaryStarts(binary: string, env: Record<string, string | undefined>) {
  // Runs it; a program that can't be launched counts as one that did not start
  try {
    const child = Bun.spawn([binary, '--version'], {
      cwd: process.cwd(),
      env,
      stdio: ['ignore', 'ignore', 'ignore'],
      timeout: WARM_UP_LIMIT,
      killSignal: 'SIGKILL'
    });
    current = child;

    // Starting means exit code 0, not a kill by the limit or another signal
    return (await child.exited) === 0;
  } catch {
    return false;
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

// The signals passed on to whatever the script runs, from here on
forwardSignals(true);

// 1. A package with binary specs: the binary built once, with the package's own build, run once so
// no test pays for its slow first launch, and named for the specs; a failed build, or a binary
// that doesn't start, ends the run, and so does a signal
if (findBinarySpecs(folder).length > 0) {
  const built = await runForwarding([process.execPath, 'run', 'build'], env);
  exitIfStopped();
  if (built !== 0) {
    console.error('The build failed, so the binary specs have no binary to run.');
    process.exit(built > 128 ? built : 1);
  }
  const binary = binaryPath(folder, process.platform);
  const started = await binaryStarts(binary, env);
  exitIfStopped();
  if (!started) {
    console.error("The built binary didn't start, so the binary specs have no binary to run.");
    process.exit(1);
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
    console.error(`${problem}, and CI runs every PostgreSQL spec: the run needs Docker.`);
    process.exit(1);
  }

  // What keeps its TLS from starting, where Docker runs; in CI, no openssl fails the run too
  const tlsProblem = problem === undefined ? opensslProblem() : undefined;
  if (tlsProblem !== undefined && inCi(process.env)) {
    console.error(`${tlsProblem}, and CI runs every TLS spec: the run needs openssl.`);
    process.exit(1);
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
    // container started and waited for; any failure ends the run, its container gone
    let server: PostgresServer;
    try {
      // Before the pull, so a broken openssl fails the run without waiting for a download
      const certificates = tlsProblem === undefined ? makeCertificates() : undefined;
      sweepLeftovers(host);
      const image = imageFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'));
      await pullImage(image);
      server = await startPostgres(image, name, certificates);
      await waitUntilReady(server, () => hasStopped(name));
    } catch (error) {
      // A container that stopped says why in its last lines, read before it is removed
      const said = hasStopped(name) ? lastLines(name) : '';
      removeRunContainers(name);
      removeSkipLog();
      console.error(
        `PostgreSQL didn't start, so its specs can't run. ${error instanceof Error ? error.message : String(error)}` +
          (said === '' ? '' : `\nIts container's last lines:\n${said}`)
      );
      process.exit(1);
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
      'Quick lane',
      lanes.quick.length,
      `${workers.workers} ${workers.workers === 1 ? 'worker' : 'workers'}`
    );
    quick = await runForwarding(
      testCommand(process.execPath, lanes.quick, flags, workers.workers),
      withFirstOnPath(env, guard.folder)
    );
  }

  // 3b. The container lane: the files that start containers, one at a time, so Docker never boots
  // more than one file's containers at once
  let container = 0;
  if (lanes.container.length > 0 && !stopped) {
    sayLane('Container lane', lanes.container.length, 'one at a time');
    container = await runForwarding(testCommand(process.execPath, lanes.container, flags), env);
  }

  // 3c. The first lane that failed gives the code, unless a signal stopped the run, which keeps
  // the signal's
  if (!stopped) {
    process.exitCode = quick === 0 ? container : quick;
  }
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
