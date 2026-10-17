// Test only: throwaway git repositories, for the specs of what runs git (the checks in
// .husky/checks)

// Packages
import { devNull } from 'node:os';

// Project
import { tempFolder } from './temp-folder.ts';

// git's environment: `PATH` and nothing else of the developer's, so their settings stay out (a
// global hooks path, commit signing or a diff tool would change what a check sees), and so does
// every GIT_ variable: run from a git hook, git exports some that would send each command to the
// real repository instead of the throwaway one
const gitEnvironment = () => ({
  PATH: process.env.PATH ?? '',
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: '1'
});

/**
 * Runs git in a repository, with none of the developer's git settings.
 *
 * @param repo - The repository's folder.
 * @param args - git's arguments.
 * @returns What git printed on standard output.
 * @throws {Error} When git exits with a code other than 0, with what it printed on standard error.
 */
export function git(repo: string, ...args: string[]): string {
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
 * @returns The repository's folder, its real path.
 * @throws {Error} When no test is running, as in a `beforeAll`, or when the run bypassed the test
 * script.
 */
export function createRepo(): string {
  const repo = tempFolder();
  git(repo, 'init', '--quiet', '--initial-branch=main');
  git(repo, 'config', 'user.name', 'Test Author');
  git(repo, 'config', 'user.email', 'test@example.com');
  return repo;
}
