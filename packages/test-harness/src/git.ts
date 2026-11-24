// Test only: throwaway git repositories, for the specs of what runs git (the checks in
// .husky/checks)

import { mkdirSync } from 'node:fs';
import { devNull } from 'node:os';
import { join } from 'node:path';

import { tempFolder } from './temp-folder.ts';

/**
 * Builds the environment git, and a script that runs git, gets in the specs: none of the
 * developer's git settings and no `GIT_` variable of theirs.
 *
 * @returns An environment of three variables: `PATH`, the test's own; `GIT_CONFIG_GLOBAL`, the
 * system's null device, so no global settings are read; and `GIT_CONFIG_NOSYSTEM`, `1`, so no
 * system-wide ones are either.
 */
export function gitEnvironment(): Record<string, string> {
  // Nothing else of the developer's environment: their git settings would change what a check sees
  // (a global hooks path, commit signing, a diff tool), and so would a `GIT_` variable: run from a
  // git hook, git exports some that would send each command to the real repository, not the
  // throwaway one
  return { PATH: process.env.PATH ?? '', GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
}

/**
 * Runs git in a repository, with none of the developer's git settings.
 *
 * @param repo - The repository's folder.
 * @param args - git's arguments.
 * @returns What git printed on standard output.
 * @throws {Error} When git exits with a code other than 0, with what it printed on standard error.
 */
export function git(repo: string, ...args: string[]): string {
  // git with none of the developer's settings; a failure thrown with what git said
  const run = Bun.spawnSync(['git', ...args], { cwd: repo, env: gitEnvironment() });
  if (!run.success) {
    throw new Error(`git ${args.join(' ')} failed: ${run.stderr.toString()}`);
  }
  return run.stdout.toString();
}

/**
 * Makes an empty git repository for the test that is running, on a branch named `main`, with an
 * author set so that commits work. It lives in a {@link tempFolder}, removed when the test ends.
 *
 * @param name - The repository folder's name, made inside the test's folder, for a spec where the
 * folder's name matters. Left out, the repository is the test's folder itself.
 * @returns The repository's folder, its real path.
 * @throws {Error} When no test is running, as in a `beforeAll`, or when the run bypassed the test
 * script.
 */
export function createRepo(name?: string): string {
  // The repository's folder: the test's own, or one of this name inside it
  const repo = name === undefined ? tempFolder() : join(tempFolder(), name);
  if (name !== undefined) mkdirSync(repo);

  // An empty repository on `main`, with an author for commits
  git(repo, 'init', '--quiet', '--initial-branch=main');
  git(repo, 'config', 'user.name', 'Test Author');
  git(repo, 'config', 'user.email', 'test@example.com');
  return repo;
}
