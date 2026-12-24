// Whose a file the config lists is: one that came with the project, or one of the person's own.
// git is asked, as a file it tracks came with the repository, but only of a repository no commit
// can bring; the file is told by its identity on disk, so neither a link nor another spelling of
// its name changes the answer

import { type BigIntStats, existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { errorCode } from '@bfloo/error-code';

import { trackedPaths } from '../lib/git.ts';
import { projectPath } from './find.ts';

/**
 * Whose a file is ({@link fileOrigin}).
 *
 * | Origin    | When                                                                          |
 * | --------- | ----------------------------------------------------------------------------- |
 * | `yours`   | It is in a repository that doesn't track it: it was made on this machine      |
 * | `project` | The project's own repository tracks it: it came with the project              |
 * | `unknown` | git can't say: no git, no repository, or another repository that tracks it    |
 */
export type FileOrigin = 'yours' | 'project' | 'unknown';

/**
 * Asks git whose a file is that the config lists, such as a `.env` file. A symbolic link is
 * followed, and the file it leads to is the one asked about, in the repository that file is in.
 *
 * @param root - The project's folder, which holds `bfloo/`.
 * @param path - The file, as the config lists it: relative to `root`, or absolute.
 * @param env - The environment git runs with: the person's own.
 * @returns Whose it is ({@link FileOrigin}); `unknown` too when nothing can be read at the path.
 * @throws {unknown} What reading the disk or starting git throws that is no person's to put right:
 * a bug.
 */
export function fileOrigin(
  root: string,
  path: string,
  env: Readonly<Record<string, string | undefined>>
): FileOrigin {
  // 1. The file itself, whatever links lead to it
  let real: string;
  let file: BigIntStats;
  try {
    real = realpathSync(projectPath(root, path));
    file = statSync(real, { bigint: true });
  } catch (error) {
    // An error with no system code is a bug, not the disk's state
    if (errorCode(error) === undefined) {
      throw error;
    }
    return 'unknown';
  }

  // 2. The repository it is in, and the files that one tracks
  const holder = repositoryAbove(dirname(real));
  const tracked = holder === undefined ? undefined : trackedPaths(holder, env);
  if (holder === undefined || tracked === undefined) {
    return 'unknown';
  }

  // 3. Not one of them: it was made here
  if (!tracked.some((name) => isFile(join(holder, name), file))) {
    return 'yours';
  }

  // 4. One of them: the project's when its repository is the project's own
  const own = repositoryAbove(realpathSync(root));
  return own !== undefined && isFile(own, statSync(holder, { bigint: true }))
    ? 'project'
    : 'unknown';
}

// The root of the repository a folder is in: the nearest folder, itself or one above it, that holds
// a `.git`. No commit can hold that name, so nothing in a repository's files can stand for a
// repository of its own. git's own search takes more: a folder laid out as a bare repository, which
// a commit can hold (as of 2026-12-24)
function repositoryAbove(folder: string): string | undefined {
  if (existsSync(join(folder, '.git'))) {
    return folder;
  }
  const above = dirname(folder);
  return above === folder ? undefined : repositoryAbove(above);
}

// Whether a path is this very file or folder: the same place on the same disk, as two names may
// differ in case or in how a letter is encoded and still open one file. A link is itself, not
// what it leads to
function isFile(path: string, file: BigIntStats): boolean {
  try {
    const there = lstatSync(path, { bigint: true });
    return there.dev === file.dev && there.ino === file.ino;
  } catch (error) {
    // Tracked and not on disk is no file; an error with no system code is a bug
    if (errorCode(error) === undefined) {
      throw error;
    }
    return false;
  }
}
