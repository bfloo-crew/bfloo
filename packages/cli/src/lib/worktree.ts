// Checkouts of a repository's commits, as git worktrees in a temporary folder, made for the length
// of one piece of work and removed after it, whatever happened. git runs as `lib/git.ts` runs it

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { firstLine, runGit } from './git.ts';

// The start of the name of the temporary folder the checkouts are made in, inside the system's
const TEMPORARY_PREFIX = 'worktrees-';

/** Why checkouts couldn't be made. */
export type CheckoutProblem =
  | {
      /** git isn't installed: no `git` on the `PATH`. */
      kind: 'no_git';
    }
  | {
      /** A ref names no commit in the repository, such as a shallow clone's missing history. */
      kind: 'missing';
      /** The ref as given. */
      ref: string;
    }
  | {
      /** git failed: the folder isn't a repository, or a checkout couldn't be made. */
      kind: 'failed';
      /** What git said, its first line. */
      message: string;
    };

/**
 * Checks out commits of a repository, each in a folder of its own inside one temporary folder (a
 * `worktrees-…` folder of the system's temporary one), runs a piece of work with them and removes
 * them all: the worktrees (`git worktree remove --force`)
 * and the temporary folder, when the work returns, when it throws, and when a checkout fails
 * halfway. Every ref is resolved before anything is made, so a ref that names no commit makes no
 * checkout at all. The checkouts are detached: no branch is created or moved.
 *
 * @typeParam T - What the work gives back.
 * @param repo - The repository's folder.
 * @param refs - The commits to check out: branch names, tags, hashes.
 * @param env - The environment git runs with: the person's own.
 * @param use - The work, given the checkouts' folders in the order of `refs`.
 * @param root - The folder the temporary folder is made in; left out: the system's temporary one.
 * @returns What the work gave back; or why the checkouts couldn't be made.
 * @throws {unknown} What the work throws, after the clean-up; and what starting git throws
 * besides its absence: a bug.
 */
export async function withCheckouts<T>(
  repo: string,
  refs: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  use: (folders: string[]) => Promise<T>,
  root: string = tmpdir()
): Promise<{ result: T } | { problem: CheckoutProblem }> {
  // 1. Each ref resolved to a commit's hash. A ref that starts with `-` would be read as an
  // option, and names no commit
  const hashes: string[] = [];
  for (const ref of refs) {
    const found = ref.startsWith('-')
      ? undefined
      : runGit(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], env);
    if (found !== undefined && found.status === 0) {
      hashes.push(found.stdout.trim());
      continue;
    }
    // Not a commit, or no repository, or no git: told apart by asking for the repository itself
    const inside = runGit(repo, ['rev-parse', '--git-dir'], env);
    if (inside === undefined) {
      return { problem: { kind: 'no_git' } };
    }
    return inside.status === 0
      ? { problem: { kind: 'missing', ref } }
      : { problem: { kind: 'failed', message: firstLine(inside.stderr) } };
  }

  // 2. The temporary folder, and the checkouts made in it; whatever follows, they are removed
  const temporary = mkdtempSync(join(root, TEMPORARY_PREFIX));
  const folders: string[] = [];
  try {
    // 3. One detached worktree per commit
    for (const [index, hash] of hashes.entries()) {
      const folder = join(temporary, `checkout-${index}`);
      const added = runGit(repo, ['worktree', 'add', '--detach', '--quiet', folder, hash], env);
      if (added === undefined || added.status !== 0) {
        return { problem: { kind: 'failed', message: firstLine(added?.stderr ?? '') } };
      }
      folders.push(folder);
    }

    // 4. The work, with the checkouts
    return { result: await use(folders) };
  } finally {
    // 5. Each worktree unregistered, the folder removed, and what git still lists of them pruned
    for (const folder of folders) {
      runGit(repo, ['worktree', 'remove', '--force', folder], env);
    }
    rmSync(temporary, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    runGit(repo, ['worktree', 'prune'], env);
  }
}
