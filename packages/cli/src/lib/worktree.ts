// Checkouts of a repository's commits, as git worktrees in a temporary folder, made for the length
// of one piece of work and removed after it, whatever happened; and the sweep of what a run that
// was killed left behind (as of 2026-11-23). git runs as `lib/git.ts` runs it, and never as
// `worktree prune` (as of 2026-12-23): that forgets every worktree whose folder this process can't
// see, a running checkout of another container's and a person's own on a disk that isn't mounted
// among them

import { lstatSync, mkdtempSync, realpathSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { firstLine, runGit } from './git.ts';
import { currentUser, isOver, ownMark, ownSweeper, type RunMark, type Sweeper } from './process.ts';

// The start of the name of the temporary folder the checkouts are made in, inside the system's:
// the run's mark follows (its place, its process's id and its latest end), so a later run can tell
// whose folder it is (as of 2026-11-23; the place and the end as of 2026-12-23). Until 0.2.0 the
// name was `worktrees-<id>-…`, which no run judges any more; the `of` keeps a 0.1 release from
// reading a place as an id
const TEMPORARY_PREFIX = 'worktrees-of-';

// A temporary folder's name as `temporaryName` makes it and `mkdtemp` ends it: its groups the
// place, the process's id and the latest end in seconds since 1970
const TEMPORARY_NAME = new RegExp(`^${TEMPORARY_PREFIX}([0-9a-z]+)-([1-9]\\d*)-(\\d+)-`);

// The start of the name of each checkout in the temporary folder
const CHECKOUT_PREFIX = 'checkout-';

// A checkout's name as `withCheckouts` makes it
const CHECKOUT_NAME = new RegExp(`^${CHECKOUT_PREFIX}\\d+$`);

// The milliseconds in a second: the name holds seconds, to stay short
const MS_PER_SECOND = 1000;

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

// The name of a run's temporary folder, up to what `mkdtemp` adds
function temporaryName({ place, processId, until }: RunMark): string {
  const seconds = Math.ceil(until / MS_PER_SECOND);
  return `${TEMPORARY_PREFIX}${place}-${String(processId)}-${String(seconds)}-`;
}

// The mark of the run a temporary folder is named for; `undefined` for a name that isn't ours
function markOf(name: string): RunMark | undefined {
  const [, place, processId, seconds] = TEMPORARY_NAME.exec(name) ?? [];
  return place === undefined || processId === undefined || seconds === undefined
    ? undefined
    : { place, processId: Number(processId), until: Number(seconds) * MS_PER_SECOND };
}

// Takes one worktree off the repository's list, its folder with it, even a locked one (`--force`
// twice) or one whose folder is gone already; whether git did
function unregister(
  repo: string,
  worktree: string,
  env: Readonly<Record<string, string | undefined>>
): boolean {
  return runGit(repo, ['worktree', 'remove', '--force', '--force', worktree], env)?.status === 0;
}

/**
 * Checks out commits of a repository, each in a folder of its own inside one temporary folder (a
 * `worktrees-of-<place>-<process id>-<end>-…` folder of the system's temporary one, so
 * {@link sweepCheckouts} can tell a dead run's), runs a piece of work with them and removes them
 * all: the worktrees (`git worktree remove --force`) and the temporary folder, when the work
 * returns, when it throws, and when a checkout fails halfway. Every ref is resolved before anything
 * is made, so a ref that names no commit makes no checkout at all. The checkouts are detached: no
 * branch is created or moved. A run that is killed removes nothing: a later run's sweep does.
 *
 * @typeParam T - What the work gives back.
 * @param repo - The repository's folder.
 * @param refs - The commits to check out: branch names, tags, hashes.
 * @param env - The environment git runs with: the person's own.
 * @param until - The latest moment the work can still be going, in milliseconds since 1970: after
 * it, any run may sweep the checkouts.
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
  until: number,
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
  const temporary = mkdtempSync(join(root, temporaryName(ownMark(until))));
  const folders: string[] = [];
  try {
    // 3. One detached worktree per commit, noted before it is made, so one made halfway goes too
    for (const [index, hash] of hashes.entries()) {
      const folder = join(temporary, `${CHECKOUT_PREFIX}${index}`);
      folders.push(folder);
      const added = runGit(repo, ['worktree', 'add', '--detach', '--quiet', folder, hash], env);
      if (added === undefined || added.status !== 0) {
        return { problem: { kind: 'failed', message: firstLine(added?.stderr ?? '') } };
      }
    }

    // 4. The work, with the checkouts
    return { result: await use(folders) };
  } finally {
    // 5. Each worktree unregistered and the folder removed; one git would not remove with its
    // folder there is asked for once more without it
    const kept = folders.filter((folder) => !unregister(repo, folder, env));
    rmSync(temporary, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    for (const folder of kept) unregister(repo, folder, env);
  }
}

// Whether a path is nothing, or a real folder (never a link to one) that belongs to `user`: what a
// run's own `mkdtemp` and `git worktree add` make. A path that is gone has nothing to remove; any
// other thing at it, or a folder of another user, is not ours to remove, whatever its name. Where
// the system has no user ids (`user` is `undefined`), only the kind of thing is checked
function isOursOrGone(path: string, user: number | undefined): boolean {
  const found = lstatSync(path, { throwIfNoEntry: false });
  if (found === undefined) {
    return true;
  }
  return found.isDirectory() && (user === undefined || found.uid === user);
}

// Whether a worktree git lists is a checkout `withCheckouts` made in a folder of `base` for a run
// that is certainly over: its folder is `<base>/worktrees-of-<mark>-…/checkout-<n>`, by real paths
// (git may list the folder by the link or by the real path), `isOver` says so of the mark, and the
// checkout and the folder it is in are real folders of `user`, or gone
function isLeftover(
  worktree: string,
  base: string,
  sweeper: Sweeper,
  user: number | undefined
): boolean {
  // 1. The names of the checkout and of the folder it is in
  const temporary = dirname(worktree);
  const mark = markOf(basename(temporary));
  if (mark === undefined || !CHECKOUT_NAME.test(basename(worktree))) {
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

  // 3. Both are folders the person's own run made: another user's folder of the same name, or a
  // link put in its place, is no checkout of ours, and nothing is handed to a removal there
  if (!isOursOrGone(temporary, user) || !isOursOrGone(worktree, user)) {
    return false;
  }

  // 4. The run that made it is over
  return isOver(mark, sweeper);
}

/**
 * Removes the checkouts a run that was killed left behind: the worktrees that this repository
 * lists, in a `worktrees-of-…` folder of the temporary one, made for a run that is certainly over
 * (`isOver`): its process is gone from the place this one runs in, or its latest end has passed (as
 * of 2026-12-23). Each is taken off the repository's list and its folders off the disk. Only
 * checkouts that bear bfloo's own names and that this repository lists are touched: another
 * worktree of the repository, a folder of the same name that another repository lists, and a run
 * that may still be going, here, in another container or on another machine that shares the
 * repository, are never; a folder a 0.1 release named is left too, as its name doesn't say where
 * its process ran. A sweep that can't be made (no git, not a repository, a folder that won't go)
 * says nothing and stops nothing: what is left is tried again by the next run.
 *
 * @param repo - The repository's folder.
 * @param env - The environment git runs with: the person's own.
 * @param root - The folder the temporary folders are made in; left out: the system's temporary one.
 * @param sweeper - What the sweep judges by; left out: this process's own (`ownSweeper`), as the
 * sweep of the throwaway containers does.
 * @param user - The user whose folders the sweep may remove: a checkout and its temporary folder
 * must be real folders (never links) that belong to this user, or be gone; left out: the user
 * running this process, and where the system has none, any.
 * @returns The checkouts' folders that were chosen to go, for a spec to see; none for a sweep with
 * nothing to do or that could not be made.
 */
export function sweepCheckouts(
  repo: string,
  env: Readonly<Record<string, string | undefined>>,
  root: string = tmpdir(),
  sweeper: Sweeper = ownSweeper(),
  user: number | undefined = currentUser()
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
      .filter((worktree) => isLeftover(worktree, base, sweeper, user));

    // 2. Each unregistered, its folder and the temporary folder it was in removed (the latter only
    // when empty, as it may hold something that isn't ours); one git won't remove is left for the
    // next run
    for (const worktree of leftovers) {
      if (!unregister(repo, worktree, env)) {
        continue;
      }
      rmSync(worktree, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      try {
        rmdirSync(dirname(worktree));
      } catch {
        // Not empty, or already gone: left as it is
      }
    }
    return leftovers;
  } catch {
    // A sweep that can't be made is no reason to stop the run
    return [];
  }
}
