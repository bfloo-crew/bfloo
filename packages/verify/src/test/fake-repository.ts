// Test only: a throwaway repository to run verify's own program in, for
// main-ci.integration.spec.ts: a copy of verify's source beside a root package.json that pins the
// running Bun and a package whose test script is `fake-tests.ts`, so the Bun version and Tests
// checks run for real, in moments, without the repository's tests

import { cpSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

// Where verify's source is, and its dependencies
const VERIFY = join(import.meta.dirname, '..', '..');

/** A throwaway repository and how to run verify in it. */
export interface FakeRepository {
  /** The program, by its path: the copy of verify's `main.ts`. */
  main: string;
  /** The repository's root folder, where verify runs. */
  root: string;
}

/**
 * Makes a repository for the test that is running, removed when the test ends: the root's
 * package.json with the Bun version pinned and a workspace package named `@bfloo/fake`, whose
 * `test` script runs `fake-tests.ts`, and a copy of verify's source (its specs and test helpers
 * left out) beside a link to its dependencies.
 *
 * @returns The program and the root.
 */
export function fakeRepository(): FakeRepository {
  // 1. The root, pinning the Bun that runs, with a workspace for the stand-in package
  const root = tempFolder();
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'fake-root',
      private: true,
      packageManager: `bun@${Bun.version}`,
      workspaces: ['packages/fake'],
      scripts: { test: 'bun run --workspaces --if-present test' }
    })
  );

  // 2. The stand-in package, its test script a copy of fake-tests.ts
  const fake = join(root, 'packages', 'fake');
  mkdirSync(fake, { recursive: true });
  writeFileSync(
    join(fake, 'package.json'),
    JSON.stringify({
      name: '@bfloo/fake',
      version: '0.0.0',
      private: true,
      scripts: { test: 'bun fake-tests.ts' }
    })
  );
  cpSync(join(import.meta.dirname, 'fake-tests.ts'), join(fake, 'fake-tests.ts'));

  // 3. Verify's source, three folders below the root as in the repository, without what only
  // specs and the test helpers hold, and the dependencies it imports from
  const verify = join(root, 'packages', 'verify');
  cpSync(join(VERIFY, 'src'), join(verify, 'src'), {
    recursive: true,
    filter: (path) => !path.endsWith('.spec.ts') && !path.endsWith('/test')
  });
  symlinkSync(join(VERIFY, 'node_modules'), join(verify, 'node_modules'));
  return { main: join(verify, 'src', 'main.ts'), root };
}
