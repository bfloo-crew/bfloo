// Test only: the suites that run only when a person asks, with a variable of their own (the one
// spec of Supabase's image, docs/testing/README.md), and the line that lists one the run skipped

import { describe } from 'bun:test';
import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';

import { OPT_IN_LOG_VARIABLE } from './harness-env.ts';

/**
 * Says whether a person asked for an opt-in suite: its variable is `1`, exactly. Any other value,
 * `true` and the empty text included, is no.
 *
 * @param variable - The suite's variable, such as `BFLOO_TEST_SUPABASE`.
 * @param environment - The environment to read; left out, the process's own.
 * @returns Whether the suite runs.
 */
export function optedIn(
  variable: string,
  environment: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  return environment[variable] === '1';
}

/**
 * Words the line the test script lists for a suite it skipped for want of its variable.
 *
 * @param file - The spec file, relative to the package.
 * @param name - The suite's name.
 * @param variable - The variable that makes it run.
 * @returns The line, `<spec file> > <suite>: <VARIABLE>=1`.
 */
export function optInLine(file: string, name: string, variable: string): string {
  return `${file} > ${name}: ${variable}=1`;
}

/**
 * Declares the suite of a spec that runs only when a person asks for it, in place of `describe`:
 * with its variable set to `1` it runs; otherwise it is skipped and, run by the test script, listed
 * after the run with the variable that runs it. It is no failure: CI never sets the variable, and a
 * run that skips the suite passes (the suite exists for a check that needs more than CI has, such
 * as an image CI does not pull).
 *
 * @param variable - The variable that makes the suite run when it is `1`.
 * @param name - The suite's name, as `describe` takes it.
 * @param body - The suite's tests, as `describe` takes them.
 */
export function describeOptIn(variable: string, name: string, body: () => void): void {
  // 1. Asked for: the suite runs
  if (optedIn(variable)) {
    describe(name, body);
    return;
  }

  // 2. Not asked for: logged for the script to list after the run (a bare `bun test` has no log),
  // and skipped
  const log = process.env[OPT_IN_LOG_VARIABLE];
  if (log !== undefined) {
    appendFileSync(log, `${optInLine(relative(process.cwd(), Bun.main), name, variable)}\n`);
  }
  describe.skip(name, body);
}
