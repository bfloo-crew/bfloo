#!/usr/bin/env -S bun --no-env-file
// Test only: the test script, `bfloo-test`, that every package's `test` script runs
// (docs/testing/README.md, "Commands"). It runs in the package's folder:
// 1. in a package with binary specs, it builds the binary once, with the package's own `build`;
// 2. it runs `bun test` with every spec file in a fresh process state, no `.env` file read, and
//    the harness's setup, passing on the person's arguments;
// 3. it exits with `bun test`'s code.
// Exit codes: 0 every test passed; 1 a test failed or the build did; 128 and the signal's number
// when one stopped the run; another, `bun test`'s own.
//
// The first line turns off Bun's own `.env` loading for this script: without it, Bun would read
// the folder's `.env` into this process, and the environment handed to `bun test` would carry it

// Project
import { BINARY_VARIABLE, HARNESS_VARIABLE } from './harness-env.ts';
import { binaryPath, findBinarySpecs, testCommand } from './test-script.ts';

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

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

process.exitCode = await runForwarding(testCommand(process.execPath, process.argv.slice(2)), env);
