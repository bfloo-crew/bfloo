// Test only: what the test script (run.ts) tells the spec files it runs, through their environment,
// and the check the helpers make before they rely on it

/** The variable the test script sets to `1` for every spec file it runs. */
export const HARNESS_VARIABLE = 'BFLOO_TEST_HARNESS';

/** The variable holding the path of the binary the test script built for this run. */
export const BINARY_VARIABLE = 'BFLOO_TEST_BINARY';

/** The command that runs a package's tests through the test script. */
export const TEST_COMMAND = 'bun run test';

/**
 * Throws unless the spec file runs under the test script, so a run that skipped its setup fails
 * with a message saying how to run it, instead of a confusing error somewhere else.
 *
 * @param helper - The helper's name, for the message.
 * @throws {Error} When the run bypassed the test script, as a bare `bun test` does.
 */
export function requireHarness(helper: string): void {
  if (process.env[HARNESS_VARIABLE] !== '1') {
    throw new Error(
      `${helper}() needs the test script's setup: run the tests with \`${TEST_COMMAND}\`, not a bare \`bun test\`.`
    );
  }
}
