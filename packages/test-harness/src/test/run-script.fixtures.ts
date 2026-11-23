// Test only: the test script run as a program, with the limits of a nested run (run.docker.spec.ts,
// run.integration.spec.ts)

import { join } from 'node:path';

import { runProcess } from '../process.ts';
import { HARNESS_FOLDER } from '../runner/plan.ts';

/** The test script, run as a program. */
export const RUN_SCRIPT = join(HARNESS_FOLDER, 'src', 'run.ts');

/**
 * How long a nested run of the test script may take, in milliseconds (as of 2026-11-21): a run of a
 * throwaway project's specs takes a few hundred milliseconds; a build or PostgreSQL's start adds a
 * second or two, a startup that fails waits five seconds for a port, and the run of a test that
 * leaves a connection open waits the ten seconds a closing session is given to leave, 11.3 s the
 * longest (measured on 2026-11-21 with the container lane running alone, and again with every
 * core busy: 11.3 s was the longest of both runs). 30 s is above it with room, and below the
 * {@link SLOW} of the test.
 */
export const NESTED_LIMIT = 30_000;

/**
 * A test's own limit, above the nested run's, so the run's own message says what it was doing
 * before Bun's does.
 */
export const SLOW = 35_000;

/**
 * Runs a project's specs as a package's `bfloo-test` command does: the script itself, started by
 * its first line, with only PATH and what the test gives from this run's environment, so nothing of
 * the developer's shell reaches the project.
 *
 * @param folder - The project's folder, where the script runs.
 * @param args - The arguments the script is given.
 * @param env - The environment it gets, besides nothing else.
 * @param timeout - How long it may take, in milliseconds.
 * @returns What the process wrote and how it ended, as {@link runProcess} says.
 */
export function testScript(
  folder: string,
  args: string[] = [],
  env: Record<string, string> = {},
  timeout = NESTED_LIMIT
) {
  return runProcess([RUN_SCRIPT, ...args], { cwd: folder, env, timeout });
}
