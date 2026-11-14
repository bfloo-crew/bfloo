#!/usr/bin/env -S bun --no-env-file
// Test only: the test script, `bfloo-test`, that every package's `test` script runs
// (docs/testing/README.md, "Commands"). It runs in the package's folder:
// 1. in a package with binary specs, it builds the binary once, with the package's own `build`,
//    then runs it once with `--version`, its output not shown, so the first launch of a freshly
//    built binary (the slow one) isn't a test's. That run has a generous limit of its own, not a
//    test's, and a binary that doesn't start ends the run;
// 2. in a package whose specs call describePostgres, it starts one PostgreSQL 16 container for the
//    run, after removing the ones crashed runs left behind, with TLS from certificates this
//    machine's openssl makes for the run. Without Docker, those suites are skipped locally, and
//    listed after the run; without openssl, so are the suites that ask for TLS; in CI, the run
//    fails instead;
// 3. it runs `bun test` with every spec file in a fresh process state, a time limit of 20 seconds a
//    test, no `.env` file read, no libpq `PG*` variable, and the harness's setup, passing on the
//    person's arguments, then removes the container, also when the run fails or is stopped, and
//    exits with `bun test`'s code. A container that stopped before PostgreSQL answered has its
//    last lines shown first;
// 4. it lists the suites it skipped, and notes them for verify's Tests line.
// Exit codes: 0 every test passed; 1 a test failed, or the build, the built binary's start or
// PostgreSQL did; 128 and the signal's number when one stopped the run; another, `bun test`'s own.
//
// The first line turns off Bun's own `.env` loading for this script: without it, Bun would read
// the folder's `.env` into this process, and the environment handed to `bun test` would carry it

import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BINARY_VARIABLE,
  HARNESS_VARIABLE,
  NOTES_VARIABLE,
  POSTGRES_SKIPPED_VARIABLE,
  POSTGRES_VARIABLE,
  type PostgresServer,
  SKIP_LOG_VARIABLE,
  TLS_SKIPPED_VARIABLE
} from './harness-env.ts';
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
import {
  binaryPath,
  findBinarySpecs,
  findPostgresSpecs,
  imageFrom,
  inCi,
  POSTGRES_DOCKERFILE,
  runName,
  skipReport,
  testCommand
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

// Runs a command with this script's output, and passes on a signal this script receives: a signal
// sent to this script alone (as `verify` sends one on Ctrl+C, through `bun run`) would otherwise
// end it and leave the command running with no parent
async function runForwarding(command: string[], env: Record<string, string | undefined>) {
  // 1. The command, writing to this script's own streams
  const child = Bun.spawn(command, {
    cwd: process.cwd(),
    env,
    stdio: ['inherit', 'inherit', 'inherit']
  });

  // 2. Each signal passed on to it while it runs
  const forward = (signal: NodeJS.Signals) => child.kill(signal);
  for (const signal of SIGNALS) {
    process.on(signal, forward);
  }

  // 3. Its exit code once it ends, the signals no longer passed on. Ended by a signal, the command
  // reports 128 and the signal's number
  const exitCode = await child.exited;
  for (const signal of SIGNALS) {
    process.off(signal, forward);
  }
  return exitCode;
}

// How long the built binary's first run may take, in milliseconds: generous, as the first launch of
// a freshly built binary is the slow one, and only there to end a hang (as of 2026-11-12)
const WARM_UP_LIMIT = 60_000;

// Runs the built binary once with `--version`, its output not shown, and says whether it started
// and exited with 0 within the limit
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

    // Starting means exit code 0, not a kill by the limit or another signal
    return (await child.exited) === 0;
  } catch {
    return false;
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

// 1. A package with binary specs: the binary built once, with the package's own build, run once so
// no test pays for its slow first launch, and named for the specs; a failed build, or a binary
// that doesn't start, ends the run
if (findBinarySpecs(folder).length > 0) {
  const built = await runForwarding([process.execPath, 'run', 'build'], env);
  if (built !== 0) {
    console.error('The build failed, so the binary specs have no binary to run.');
    process.exit(built > 128 ? built : 1);
  }
  const binary = binaryPath(folder, process.platform);
  if (!(await binaryStarts(binary, env))) {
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

    // Started: the signals left to the tests, and the server described for the specs
    for (const signal of SIGNALS) {
      process.off(signal, stopStarting);
    }
    env[POSTGRES_VARIABLE] = JSON.stringify(server);
  }
}

// 3. The tests, their exit code the script's, and the container removed however they end
try {
  process.exitCode = await runForwarding(testCommand(process.execPath, process.argv.slice(2)), env);
} finally {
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
