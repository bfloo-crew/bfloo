// Test only: the repository's root, for the specs that read its own files (the lockfile specs and
// no-secrets.integration.spec.ts), and running the checks in .husky/checks the way the hooks and CI
// do, for their specs (no-secrets.integration.spec.ts, sign-off.integration.spec.ts)

import { join } from 'node:path';

import { gitEnvironment } from '@bfloo/test-harness';

/** The repository's root folder. */
export const ROOT = join(import.meta.dirname, '..', '..', '..', '..');

/** One run of a script from .husky/checks. */
export interface CheckRun {
  /** The code it exited with: 0 passed, 1 refused or git failed, 2 a wrong call. */
  exitCode: number;
  /** What it printed on standard output and standard error together, in that order. */
  output: string;
}

/**
 * Runs one of the scripts in .husky/checks in a repository, with git's settings shut out.
 *
 * @param script - The script's file name, such as `no-secrets.sh`.
 * @param repo - The repository it checks, its working folder.
 * @param args - The script's arguments, such as a range's base and head.
 * @returns Its exit code, and what it printed.
 * @throws {Error} When a signal ended the script, which no exit code would describe.
 */
export function runCheck(script: string, repo: string, ...args: string[]): CheckRun {
  // 1. The script under `sh`, as the hooks run it, in the repository it checks
  const run = Bun.spawnSync(['sh', join(ROOT, '.husky', 'checks', script), ...args], {
    cwd: repo,
    env: gitEnvironment()
  });

  // 2. A signal's end thrown. Bun's types promise a number, but a script ended by a signal has
  // none: read as 1, it would pass every test that expects a refusal
  if (run.signalCode) {
    throw new Error(`${script} was ended by ${run.signalCode}.`);
  }

  // 3. Its code, and both streams as one text
  return {
    exitCode: run.exitCode,
    output: `${run.stdout.toString()}${run.stderr.toString()}`
  };
}
