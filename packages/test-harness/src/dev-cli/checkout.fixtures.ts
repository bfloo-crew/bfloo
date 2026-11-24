// Test only: a throwaway repository that is a checkout of this repository in the way bfloo-dev
// asks for (target.integration.spec.ts, dev-cli.integration.spec.ts)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git } from '../git.ts';

/**
 * Makes a repository whose root is the root of a checkout: a workspace `package.json` and the
 * repository's build script, committed on `main`, nothing changed since.
 *
 * @param name - The folder's name, made inside the test's folder; left out, the test's folder.
 * @returns The repository's folder.
 */
export function checkoutRepo(name?: string): string {
  const repo = createRepo(name);
  mkdirSync(join(repo, 'packages', 'cli', 'scripts'), { recursive: true });
  writeFileSync(join(repo, 'package.json'), '{"name":"bfloo-workspace"}\n');
  writeFileSync(join(repo, 'packages', 'cli', 'scripts', 'build.ts'), '// the build\n');
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--message', 'first');
  return repo;
}
