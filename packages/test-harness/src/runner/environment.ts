// Test only: the environments the test script (run.ts) hands on: the one the build and the specs
// get, with no `PG*`, `GITHUB_ACTIONS` or `GIT_` variable, and the one its own git calls get
// (runner/failure-log.ts), with no `GIT_` variable

import { HARNESS_VARIABLE } from '../harness-env.ts';

/**
 * Copies an environment without any `GIT_` variable. Every one is left out, not only the ones git
 * lists as the repository's own (`git rev-parse --local-env-vars`): a git hook passes more than
 * the variables that locate the repository, such as `GIT_AUTHOR_DATE`, which would date every
 * commit a spec makes, and `GIT_CONFIG_PARAMETERS`, which would carry a `git -c` setting into the
 * specs' repositories. A prefix needs no list to keep in step with git's versions, as libpq's
 * `PG*` variables are left out by theirs. The developer's `GIT_CONFIG_GLOBAL` and
 * `GIT_CONFIG_NOSYSTEM` go too, on purpose: the specs pin git's settings themselves (`git.ts`'s
 * `gitEnvironment`), where bfloo-dev keeps them, as it builds with the person's own.
 *
 * @param env - The environment to copy, such as `process.env`.
 * @returns The copy, with every variable whose name starts with `GIT_` left out.
 */
export function withoutGitVariables(
  env: Record<string, string | undefined>
): Record<string, string | undefined> {
  // Every variable but those named for git
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('GIT_')));
}

/**
 * Builds the environment the build and the tests get: the given one, marked as the harness's by
 * {@link HARNESS_VARIABLE}, without three kinds of variable.
 *
 * - libpq's `PG*` variables: pg reads `PGSSLMODE`, `PGPASSWORD` and the rest for any option a
 *   connection isn't given, so a developer's own would change how the specs reach the server.
 * - GitHub's `GITHUB_ACTIONS`: with it, Bun prints a form of its own (`::group::` headers, an
 *   `::error` annotation repeating each error, `::endgroup::`), where verify and the failure log
 *   expect the same output on every machine (as of 2026-11-27).
 * - Every `GIT_` variable ({@link withoutGitVariables}): a git hook, such as the pre-push hook that
 *   runs `bun run verify`, exports `GIT_DIR` and its kin, and a spec's own temporary repository
 *   would answer of the hook's repository instead (as of 2026-12-01).
 *
 * @param env - The environment to start from, such as `process.env`.
 * @returns The new environment, `BFLOO_TEST_HARNESS` set to `1`.
 */
export function testEnvironment(
  env: Record<string, string | undefined>
): Record<string, string | undefined> {
  // 1. The variables that would change what a spec sees left out
  const kept = Object.fromEntries(
    Object.entries(withoutGitVariables(env)).filter(
      ([name]) => !name.startsWith('PG') && name !== 'GITHUB_ACTIONS'
    )
  );

  // 2. Marked as the harness's
  return { ...kept, [HARNESS_VARIABLE]: '1' };
}
