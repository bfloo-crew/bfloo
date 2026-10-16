// Test only: throwaway git repositories for the specs of the repository's own checks in
// .husky/checks (no-secrets.spec.ts, sign-off.spec.ts)

// Packages
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The repository's root folder. */
export const ROOT = join(import.meta.dirname, '..', '..', '..', '..');

// The user's own git settings stay out: a global hooks path, commit signing or a diff tool would
// change what the checks see. So does every GIT_ variable: run from a git hook, git exports some
// that would send each command to the real repository instead of the throwaway one
const ISOLATED = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1'
};

/**
 * Runs git in a repository.
 *
 * @param repo - The repository's folder.
 * @param args - git's arguments.
 * @returns What git printed on standard output.
 * @throws {Error} When git exits with a code other than 0, with what it printed on standard error.
 */
export function git(repo: string, ...args: string[]): string {
  const run = Bun.spawnSync(['git', ...args], { cwd: repo, env: ISOLATED });
  if (!run.success) {
    throw new Error(`git ${args.join(' ')} failed: ${run.stderr.toString()}`);
  }
  return run.stdout.toString();
}

/**
 * Creates an empty git repository in a new folder under the OS temp folder, with an author set so
 * that commits work, and no hooks.
 *
 * @returns The repository's folder. The caller removes it.
 */
export function createRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), 'bfloo-checks-'));
  git(repo, 'init', '--quiet', '--initial-branch=main');
  git(repo, 'config', 'user.name', 'Test Author');
  git(repo, 'config', 'user.email', 'test@example.com');
  return repo;
}

/**
 * Runs one of the scripts in .husky/checks, the way the hooks and CI do.
 *
 * @param script - The script's file name, e.g. `no-secrets.sh`.
 * @param repo - The repository it checks, its working folder.
 * @param args - The script's arguments, e.g. a range's base and head.
 * @returns Its exit code, and what it printed on standard output and standard error together.
 */
export function runCheck(
  script: string,
  repo: string,
  ...args: string[]
): { exitCode: number; output: string } {
  const run = Bun.spawnSync(['sh', join(ROOT, '.husky', 'checks', script), ...args], {
    cwd: repo,
    env: ISOLATED
  });
  return {
    exitCode: run.exitCode ?? 1,
    output: `${run.stdout.toString()}${run.stderr.toString()}`
  };
}
