import type { Linter } from 'eslint';

const EXIT_MESSAGE =
  'Only an entry point ends the process or touches its exit code: return the code as a value ' +
  '(unit.md). Under the tests, process.exit(0) ends the whole run green.';

// `no-restricted-properties`, not a syntax selector: no other config here sets it for code under
// src/ (as of 2026-10-18), so an entry point can switch it off without restating anyone else's
// options; one that comes to set it adds its entries to entryPoints' block too. It sees
// `process.exitCode = 1` and a destructured `const { exit } = process` as well as the calls
/**
 * The config that refuses `process.exit` and `process.exitCode` in a package's code, specs and
 * test tooling included: a function returns its exit code, and only an entry point sets it
 * (`docs/testing/unit.md`, "Output and exit codes"). {@link entryPoints} lifts it for those.
 */
export const exitCodeBoundary: Linter.Config = {
  files: ['**/src/**'],
  rules: {
    'no-restricted-properties': [
      'error',
      { object: 'process', property: 'exit', message: EXIT_MESSAGE },
      { object: 'process', property: 'exitCode', message: EXIT_MESSAGE }
    ]
  }
};

/**
 * Builds the config that lets a package's entry points end the process and set its exit code,
 * which {@link exitCodeBoundary} refuses everywhere else. It goes after the shared config.
 *
 * @param files - The entry points, as paths from the folder of the eslint.config.js that lists
 * them: `src/main.ts` from a package's own, `packages/verify/src/main.ts` from the root's.
 * @returns A config for those files alone.
 */
export function entryPoints(...files: string[]): Linter.Config {
  return { files, rules: { 'no-restricted-properties': 'off' } };
}
