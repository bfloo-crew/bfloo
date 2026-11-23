// Whether the commits a run replays hold git submodules, which the replay's worktrees do not check
// out (as of 2026-11-23): a migration inside one is never run, and the report says so once

import { showFile } from '../lib/git.ts';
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
