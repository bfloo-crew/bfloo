#!/usr/bin/env -S bun --no-env-file
// Test only: the test script, `bfloo-test`, that every package's `test` script runs
// (docs/testing/README.md, "Commands"). It runs in the package's folder:
// 1. in a package with binary specs, it builds the binary once, with the package's own `build`;
// 2. in a package whose specs call describePostgres, it starts one PostgreSQL 16 container for the
//    run, after removing the ones crashed runs left behind. Without Docker, those suites are
//    skipped locally, and listed after the run; in CI, the run fails instead;
// 3. it runs `bun test` with every spec file in a fresh process state, no `.env` file read, and
//    the harness's setup, passing on the person's arguments;
// 4. it removes the container, also when the run fails or is stopped, and exits with `bun test`'s
//    code.
// Exit codes: 0 every test passed; 1 a test failed, or the build or PostgreSQL did; 128 and the
// signal's number when one stopped the run; another, `bun test`'s own.
//
// The first line turns off Bun's own `.env` loading for this script: without it, Bun would read
// the folder's `.env` into this process, and the environment handed to `bun test` would carry it

// Packages
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

// Project
import {
  type PostgresServer,
  dockerProblem,
  pullImage,
  removeRunContainers,
  startPostgres,
  sweepLeftovers,
  waitUntilReady
} from './container.ts';
import {
  BINARY_VARIABLE,
  HARNESS_VARIABLE,
  NOTES_VARIABLE,
  POSTGRES_SKIPPED_VARIABLE,
  POSTGRES_VARIABLE,
  SKIP_LOG_VARIABLE
} from './harness-env.ts';
import {
  POSTGRES_DOCKERFILE,
  binaryPath,
  findBinarySpecs,
  findPostgresSpecs,
  imageFrom,
  inCi,
  runName,
  skipReport,
  testCommand
} from './test-script.ts';

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

const SIGNAL_CODES: Record<(typeof SIGNALS)[number], number> = {
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143
};

// Runs a command with this script's output, and passes on a signal this script receives: a signal
// sent to this script alone (as `verify` sends one on Ctrl+C, through `bun run`) would otherwise
// end it and leave the command running with no parent
async function runForwarding(command: string[], env: Record<string, string | undefined>) {
  const child = Bun.spawn(command, {
    cwd: process.cwd(),
    env,
    stdio: ['inherit', 'inherit', 'inherit']
  });
  const forward = (signal: NodeJS.Signals) => child.kill(signal);
  for (const signal of SIGNALS) {
    process.on(signal, forward);
  }
  // Ended by a signal, the command reports 128 and the signal's number
  const exitCode = await child.exited;
  for (const signal of SIGNALS) {
    process.off(signal, forward);
  }
  return exitCode;
}

const folder = process.cwd();
const env: Record<string, string | undefined> = { ...process.env, [HARNESS_VARIABLE]: '1' };

if (findBinarySpecs(folder).length > 0) {
  const built = await runForwarding([process.execPath, 'run', 'build'], env);
  if (built !== 0) {
    console.error('The build failed, so the binary specs have no binary to run.');
    process.exit(built > 128 ? built : 1);
  }
  env[BINARY_VARIABLE] = binaryPath(folder, process.platform);
}

// The run's name, which labels its container; set once the script starts PostgreSQL
let run: string | undefined;
let skipLog: string | undefined;

// Stopped while PostgreSQL starts, the script removes what Docker started for the run before it
// ends, found by the run's label, as a container can exist before its ID reaches the script; once
// the tests run, it forwards the signal to them and removes the container after they end
const stopStarting = (signal: (typeof SIGNALS)[number]) => {
  if (run !== undefined) {
    removeRunContainers(run);
  }
  process.exit(SIGNAL_CODES[signal]);
};

if (findPostgresSpecs(folder).length > 0) {
  const problem = dockerProblem();
  if (problem !== undefined && inCi(process.env)) {
    console.error(`${problem}, and CI runs every PostgreSQL spec: the run needs Docker.`);
    process.exit(1);
  }
  if (problem !== undefined) {
    skipLog = join(mkdtempSync(join(tmpdir(), 'bfloo-test-skips-')), 'skipped.txt');
    env[POSTGRES_SKIPPED_VARIABLE] = problem;
    env[SKIP_LOG_VARIABLE] = skipLog;
  } else {
    const host = hostname();
    run = runName(host, process.pid);
    for (const signal of SIGNALS) {
      process.on(signal, stopStarting);
    }
    let server: PostgresServer;
    try {
      sweepLeftovers(host);
      const image = imageFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'));
      await pullImage(image);
      server = await startPostgres(image, run);
      await waitUntilReady(server);
    } catch (error) {
      removeRunContainers(run);
      console.error(
        `PostgreSQL didn't start, so its specs can't run. ${error instanceof Error ? error.message : String(error)}`
      );
      process.exit(1);
    }
    for (const signal of SIGNALS) {
      process.off(signal, stopStarting);
    }
    env[POSTGRES_VARIABLE] = JSON.stringify(server);
  }
}

try {
  process.exitCode = await runForwarding(testCommand(process.execPath, process.argv.slice(2)), env);
} finally {
  if (run !== undefined) {
    removeRunContainers(run);
  }
}

// The suites skipped for want of PostgreSQL, listed by name: Bun's own summary only counts them
const reason = env[POSTGRES_SKIPPED_VARIABLE];
if (skipLog !== undefined && reason !== undefined) {
  const suites = existsSync(skipLog)
    ? readFileSync(skipLog, 'utf8').split('\n').filter(Boolean)
    : [];
  rmSync(join(skipLog, '..'), { recursive: true, force: true });
  if (suites.length > 0) {
    const { list, note } = skipReport(suites, reason);
    console.log(`\n${list}`);
    const notes = process.env[NOTES_VARIABLE];
    if (notes !== undefined) {
      appendFileSync(notes, `${note}\n`);
    }
  }
}
