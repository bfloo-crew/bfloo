#!/usr/bin/env -S bun --no-env-file
// Test only: the test script, `bfloo-test`, that every package's `test` script runs
// (docs/testing/README.md, "Commands"). It runs in the package's folder:
// 1. in a package with binary specs, it builds the binary once, with the package's own `build`;
// 2. in a package whose specs call describePostgres, it starts one PostgreSQL 16 container for the
//    run, after removing the ones crashed runs left behind, with TLS from certificates this
//    machine's openssl makes for the run. Without Docker, those suites are skipped locally, and
//    listed after the run; without openssl, so are the suites that ask for TLS; in CI, the run
//    fails instead;
// 3. it runs `bun test` with every spec file in a fresh process state, no `.env` file read, no
//    libpq `PG*` variable, and the harness's setup, passing on the person's arguments;
// 4. it removes the container, also when the run fails or is stopped, and exits with `bun test`'s
//    code. A container that stopped before PostgreSQL answered has its last lines shown first.
// Exit codes: 0 every test passed; 1 a test failed, or the build or PostgreSQL did; 128 and the
// signal's number when one stopped the run; another, `bun test`'s own.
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
// libpq's PG* variables are left out: pg reads PGSSLMODE, PGPASSWORD and the rest for any option
// a connection isn't given, so a developer's own would change how the specs reach the server
const env: Record<string, string | undefined> = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('PG'))),
  [HARNESS_VARIABLE]: '1'
};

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

// What the run skips, why, and the file describePostgres logs the suites in; set when it skips
// the suites that need PostgreSQL, or those that need its TLS
let skipping: { kind: 'postgres' | 'tls'; reason: string; log: string } | undefined;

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

if (findPostgresSpecs(folder).length > 0) {
  const problem = dockerProblem();
  if (problem !== undefined && inCi(process.env)) {
    console.error(`${problem}, and CI runs every PostgreSQL spec: the run needs Docker.`);
    process.exit(1);
  }
  const tlsProblem = problem === undefined ? opensslProblem() : undefined;
  if (tlsProblem !== undefined && inCi(process.env)) {
    console.error(`${tlsProblem}, and CI runs every TLS spec: the run needs openssl.`);
    process.exit(1);
  }
  if (problem !== undefined) {
    skip('postgres', problem);
  } else {
    if (tlsProblem !== undefined) {
      skip('tls', tlsProblem);
    }
    const host = hostname();
    const name = runName(host, process.pid);
    run = name;
    for (const signal of SIGNALS) {
      process.on(signal, stopStarting);
    }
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

// The suites skipped for want of PostgreSQL, or of its TLS, listed by name: Bun's own summary only
// counts them
if (skipping !== undefined) {
  const suites = existsSync(skipping.log)
    ? readFileSync(skipping.log, 'utf8').split('\n').filter(Boolean)
    : [];
  removeSkipLog();
  if (suites.length > 0) {
    const { list, note } = skipReport(suites, skipping.reason, skipping.kind);
    console.log(`\n${list}`);
    const notes = process.env[NOTES_VARIABLE];
    if (notes !== undefined) {
      appendFileSync(notes, `${note}\n`);
    }
  }
}
