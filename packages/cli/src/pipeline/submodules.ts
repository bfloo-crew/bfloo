// Whether the commits a run replays hold git submodules, which the replay's worktrees do not check
// out (as of 2026-11-23): a migration inside one is never run, and the report says so once; and
// which of them moved between the base and the head (as of 2026-11-30)

import { showFile, submodulesAt } from '../lib/git.ts';
import { SUBMODULES_FILE } from './constants.ts';

/**
 * Says whether any of the commits holds a `.gitmodules` file at the repository's root, read as the
 * commit holds it (`showFile`), whatever the working folder holds now. A commit git can't show, a
 * folder named `.gitmodules` and no git all say no: the replay itself reports a repository it
 * can't read.
 *
 * @param root - The repository's root.
 * @param commits - The commits the replay checks out: the base and the head.
 * @param shell - The process's environment, which git runs with.
 * @returns `true` when at least one of the commits holds the file.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function hasSubmodules(
  root: string,
  commits: readonly string[],
  shell: Readonly<Record<string, string | undefined>>
): boolean {
  return commits.some((commit) => showFile(root, commit, SUBMODULES_FILE, shell).found === 'file');
}

/**
 * Finds the git submodules whose commit differs between two commits, read from the two trees
 * (the entries of mode 160000, `submodulesAt`), whatever the working folder holds. A submodule
 * that one commit holds and the other does not has moved too: it was added or removed. A commit
 * git can't show and no git say none, as `hasSubmodules` does: the replay itself reports a
 * repository it can't read.
 *
 * @param root - The repository's root.
 * @param base - The commit the replay starts from.
 * @param head - The head's commit.
 * @param shell - The process's environment, which git runs with.
 * @returns The paths of the submodules that moved, from the repository's root, in byte order;
 * empty when none did.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function submodulesMoved(
  root: string,
  base: string,
  head: string,
  shell: Readonly<Record<string, string | undefined>>
): string[] {
  // 1. The submodules each tree holds, with the commit each is at
  const before = submodulesAt(root, base, shell);
  const after = submodulesAt(root, head, shell);
  if (before === undefined || after === undefined) return [];

  // 2. Every path either tree holds, kept when its commit is not the same in both
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths]
    .filter((path) => before.get(path) !== after.get(path))
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}
