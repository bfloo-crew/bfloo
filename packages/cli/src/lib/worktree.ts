// Checkouts of a repository's commits, as git worktrees in a temporary folder, made for the length
// of one piece of work and removed after it, whatever happened; and the sweep of what a run that
// was killed left behind (as of 2026-11-23). git runs as `lib/git.ts` runs it

import { mkdtempSync, realpathSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pid } from 'node:process';

import { firstLine, runGit } from './git.ts';
import { isRunning } from './process.ts';

// The start of the name of the temporary folder the checkouts are made in, inside the system's:
// the id of the process that makes it follows, then a dash and what `mkdtemp` adds, so a later run
// can tell whose folder it is (as of 2026-11-23)
const TEMPORARY_PREFIX = 'worktrees-';

// A temporary folder's name as `withCheckouts` makes it, its first group the id of the process
const TEMPORARY_NAME = new RegExp(`^${TEMPORARY_PREFIX}([1-9]\\d*)-`);

// The start of the name of each checkout in the temporary folder
const CHECKOUT_PREFIX = 'checkout-';

// A checkout's name as `withCheckouts` makes it
const CHECKOUT_NAME = new RegExp(`^${CHECKOUT_PREFIX}\\d+$`);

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
 * `worktrees-<process id>-…` folder of the system's temporary one, so {@link sweepCheckouts} can
 * tell a dead run's), runs a piece of work with them and removes them all: the worktrees (`git
 * worktree remove --force`) and the temporary folder, when the work returns, when it throws, and
 * when a checkout fails halfway. Every ref is resolved before anything is made, so a ref that
 * names no commit makes no checkout at all. The checkouts are detached: no branch is created or
 * moved. A run that is killed removes nothing: the next run's sweep does.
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
  const temporary = mkdtempSync(join(root, `${TEMPORARY_PREFIX}${pid}-`));
  const folders: string[] = [];
  try {
    // 3. One detached worktree per commit
    for (const [index, hash] of hashes.entries()) {
      const folder = join(temporary, `${CHECKOUT_PREFIX}${index}`);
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

// Whether a worktree git lists is a checkout `withCheckouts` made in a folder of `base` for a
// process that is gone: its folder is `<base>/worktrees-<id>-…/checkout-<n>`, by real paths (git
// may list the folder by the link or by the real path), and no process has the id
function isLeftover(worktree: string, base: string, runs: (processId: number) => boolean): boolean {
  // 1. The names of the checkout and of the folder it is in
  const temporary = dirname(worktree);
  const processId = TEMPORARY_NAME.exec(basename(temporary))?.[1];
  if (processId === undefined || !CHECKOUT_NAME.test(basename(worktree))) {
    return false;
  }

  // 2. The folder is in the system's temporary one, not elsewhere under a name like ours; a
  // temporary root that can't be resolved is no place we made, and nothing is swept there
  try {
    if (realpathSync(dirname(temporary)) !== base) {
      return false;
    }
  } catch {
    return false;
  }

  // 3. The run that made it is gone
  return !runs(Number(processId));
}

/**
 * Removes the checkouts a run that was killed left behind: the worktrees that this repository
 * lists, in a `worktrees-<process id>-…` folder of the temporary one, made for a process that no
 * longer runs (as of 2026-11-23). Each is removed from the repository (`git worktree remove
 * --force`) and its folders from the disk, and what git still lists is pruned. Only checkouts that
 * bear bfloo's own names and that this repository lists are touched: another worktree of the
 * repository, a folder of the same name that another repository lists, and a run still going are
 * never; older folders without a process id, and ones whose id another live process now holds, are
 * left too. A sweep that can't be made (no git, not a repository, a folder that won't go) says
 * nothing and stops nothing: what is left is tried again by the next run.
 *
 * @param repo - The repository's folder.
 * @param env - The environment git runs with: the person's own.
 * @param root - The folder the temporary folders are made in; left out: the system's temporary one.
 * @param runs - Says whether a process with an id still runs; left out: {@link isRunning}, as the
 * sweep of the throwaway containers asks it.
 * @returns The checkouts' folders that were removed, for a spec to see; none for a sweep with
 * nothing to do or that could not be made.
 */
export function sweepCheckouts(
  repo: string,
  env: Readonly<Record<string, string | undefined>>,
  root: string = tmpdir(),
  runs: (processId: number) => boolean = isRunning
): string[] {
  try {
    // 1. The worktrees this repository lists, by the folder each is in
    const listed = runGit(repo, ['worktree', 'list', '--porcelain'], env);
    if (listed === undefined || listed.status !== 0) {
      return [];
    }
    const base = realpathSync(root);
    const leftovers = listed.stdout
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
      .map((line) => line.slice('worktree '.length))
      .filter((worktree) => isLeftover(worktree, base, runs));

    // 2. Each unregistered, its folder and the temporary folder it was in removed (the latter only
    // when empty, as it may hold something that isn't ours), then what git still lists pruned; a
    // locked worktree needs `--force` twice, and one git won't remove is left for the next run
    for (const worktree of leftovers) {
      const removed = runGit(repo, ['worktree', 'remove', '--force', '--force', worktree], env);
      if (removed === undefined || removed.status !== 0) {
        continue;
      }
      rmSync(worktree, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      try {
        rmdirSync(dirname(worktree));
      } catch {
        // Not empty, or already gone: left as it is
      }
    }
    if (leftovers.length > 0) {
      runGit(repo, ['worktree', 'prune'], env);
    }
    return leftovers;
  } catch {
    // A sweep that can't be made is no reason to stop the run
    return [];
  }
}
