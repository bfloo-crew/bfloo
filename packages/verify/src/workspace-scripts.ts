// The rule about the packages' test scripts, which the Tests check holds before it runs anything:
// every package with a `test` script runs the test harness, and has the name verify tells its lines
// by (`console-lines.ts`, `test-progress.ts`)

import { isRecord } from './lockfile.ts';

// The test script of a package that has the harness, with or without arguments
const HARNESS_COMMAND = 'bfloo-test';

// What makes a script more than the harness and its arguments: a shell operator (`&&`, `||`, `;`,
// `|`, `&`, a redirection), a substitution (`$(…)`, a backtick, a variable), a group or a new line
const SHELL_SYNTAX = /[&|;<>`$()\n\r]/;

/** What the workspace's manifests say of the test scripts. */
export interface WorkspaceTests {
  /** The names of the packages with a test script, which their lines in `bun run test` begin with. */
  names: string[];
  /** Each way a package breaks the rule, a line each, in the order of the manifests. */
  problems: string[];
}

// The bin of a package that provides the harness's command, as the path its script runs: the file
// without a leading `./`; none for a package that does not provide it
function harnessFile(manifest: Record<string, unknown>): string | undefined {
  const { bin, name } = manifest;
  // A bin that is a string is named for the package, without its scope
  if (typeof bin === 'string') {
    return typeof name === 'string' && name.split('/').at(-1) === HARNESS_COMMAND
      ? bin.replace(/^\.\//, '')
      : undefined;
  }
  const file = isRecord(bin) ? bin[HARNESS_COMMAND] : undefined;
  return typeof file === 'string' ? file.replace(/^\.\//, '') : undefined;
}

// Whether a test script is the harness's command, alone or followed by arguments with no shell
// syntax in them
function runsHarness(script: string): boolean {
  return (
    script === HARNESS_COMMAND ||
    (script.startsWith(`${HARNESS_COMMAND} `) && !SHELL_SYNTAX.test(script))
  );
}

/**
 * Reads the packages' test scripts against the rule: a package with a `test` script has a name,
 * that no other package has, and its script is `bfloo-test`, alone or with arguments and no shell
 * syntax (`&&`, `||`, `;`, `|`, `&`, a redirection, a substitution), so the harness runs its
 * specs; the package that provides `bfloo-test` as a `bin` is the harness itself, whose script is
 * `bun --no-env-file` and the bin's file, which can't use its own command. The root is not a
 * package of the tests.
 *
 * @param manifests - Each package.json, parsed, as `readManifests` returns them, the root under
 * `''`.
 * @returns The names of the packages with a test script, and a line for each way one breaks the
 * rule, such as `packages/billing runs its tests with "bun test"`.
 */
export function workspaceTests(manifests: ReadonlyMap<string, unknown>): WorkspaceTests {
  const names: string[] = [];
  const problems: string[] = [];
  for (const [path, manifest] of manifests) {
    // 1. The root has no test script of its own to hold; a package without one has no tests
    if (path === '' || !isRecord(manifest) || !isRecord(manifest.scripts)) {
      continue;
    }
    const script = manifest.scripts.test;
    if (script === undefined) {
      continue;
    }

    // 2. The name its lines begin with
    if (typeof manifest.name === 'string' && manifest.name !== '') {
      // A name another package has too would give two packages the same lines
      if (names.includes(manifest.name)) {
        problems.push(`${path} has the name ${JSON.stringify(manifest.name)} of another package`);
      }
      names.push(manifest.name);
    } else {
      problems.push(`${path} has a test script but no name`);
    }

    // 3. The script: the harness's own, the harness itself, or the harness's command
    const file = harnessFile(manifest);
    const expected = file === undefined ? undefined : `bun --no-env-file ${file}`;
    const holds =
      typeof script === 'string' &&
      (expected === undefined ? runsHarness(script) : script === expected);
    if (!holds) {
      problems.push(
        `${path} runs its tests with ${JSON.stringify(script)}${
          expected === undefined ? '' : `, not ${JSON.stringify(expected)}`
        }`
      );
    }
  }
  return { names, problems };
}
