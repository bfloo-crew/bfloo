// Test only: a throwaway repository to run verify's own program in, for
// main-ci.integration.spec.ts, main.integration.spec.ts and checklist.integration.spec.ts: a copy
// of verify's source beside a root package.json that pins the running Bun and real workspace
// packages (`@bfloo/fake-1`, …) whose test script is `bfloo-test`, which a root
// `node_modules/.bin/bfloo-test` answers with the stand-in of fake-tests.ts, so the Bun version and
// Tests checks run for real, in moments, without the repository's tests

import { cpSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

// Where verify's source is, and its dependencies
const VERIFY = join(import.meta.dirname, '..', '..');

/** What a throwaway repository is made with. */
export interface FakeRepositoryOptions {
  /** How many workspace packages it has, each `packages/fake-<n>` named `@bfloo/fake-<n>`; one when left out. */
  packages?: number;
  /**
   * The test script of the packages that don't have `bfloo-test`, by their number (`1` is
   * `@bfloo/fake-1`), as `{ 1: 'bun test' }`; left out, every package has `bfloo-test`.
   */
  testScripts?: Readonly<Record<number, string>>;
  /** The numbers of the packages that have no test script at all; left out, none. */
  withoutTests?: readonly number[];
}

/** A throwaway repository and how to run verify in it. */
export interface FakeRepository {
  /** The program, by its path: the copy of verify's `main.ts`. */
  main: string;
  /** The repository's root folder, where verify runs. */
  root: string;
}

/**
 * Makes a repository for the test that is running, removed when the test ends: the root's
 * package.json with the Bun version pinned and its workspace packages, each `test` script
 * `bfloo-test` (unless the options say another), the stand-in for that command linked in the
 * root's `node_modules/.bin` as `bun install` links the real one, and a copy of verify's source
 * (its specs and test helpers left out, but for the stand-in) beside a link to its dependencies.
 *
 * @param options - How many packages, and which of them have another test script or none.
 * @returns The program and the root.
 */
export function fakeRepository(options: FakeRepositoryOptions = {}): FakeRepository {
  // 1. The root, pinning the Bun that runs, with the stand-in packages as its workspaces
  const root = tempFolder();
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'fake-root',
      private: true,
      packageManager: `bun@${Bun.version}`,
      workspaces: ['packages/fake-*'],
      scripts: { test: 'bun run --workspaces --if-present test' }
    })
  );

  // 2. Each stand-in package, a folder of its own with a name and a test script
  const { packages = 1, testScripts = {}, withoutTests = [] } = options;
  for (let number = 1; number <= packages; number += 1) {
    const folder = join(root, 'packages', `fake-${number}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, 'package.json'),
      JSON.stringify({
        name: `@bfloo/fake-${number}`,
        version: '0.0.0',
        private: true,
        scripts: withoutTests.includes(number) ? {} : { test: testScripts[number] ?? 'bfloo-test' }
      })
    );
  }

  // 3. Verify's source, three folders below the root as in the repository, without what only
  // specs and the test helpers hold (the stand-in and the lane names it says apart), and the
  // dependencies it imports from
  const verify = join(root, 'packages', 'verify');
  cpSync(join(VERIFY, 'src'), join(verify, 'src'), {
    recursive: true,
    filter: (path) =>
      !path.endsWith('.spec.ts') &&
      (!path.includes('/src/test/') ||
        path.endsWith('/fake-tests.ts') ||
        path.endsWith('/lane-names.ts'))
  });
  symlinkSync(join(VERIFY, 'node_modules'), join(verify, 'node_modules'));

  // 4. The command the packages' scripts run, found as the real one is: in the root's
  // `node_modules/.bin`, which `bun run` puts on the PATH of a script in any package below it. It
  // runs the stand-in, in the folder of the package whose script it is
  const bin = join(root, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, 'bfloo-test'),
    "#!/usr/bin/env bun\nimport '../../packages/verify/src/test/fake-tests.ts';\n",
    { mode: 0o755 }
  );
  return { main: join(verify, 'src', 'main.ts'), root };
}
