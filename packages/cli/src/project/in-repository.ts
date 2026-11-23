// Where a project's folder is inside a git repository, for what is read from a commit: git names
// a file by its path from the repository's root, written with `/`, so the folder is told by real
// paths (symbolic links resolved, as git resolves the root), never by how a person reached it

import { realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

import { errorCode } from '@bfloo/error-code';

import { BFLOO_FOLDER } from './constants.ts';

// Whether a path is a folder: one that isn't there, isn't one or can't be checked is not
function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch (error) {
    // An error with no system code is a bug, not the disk's state
    if (errorCode(error) === undefined) {
      throw error;
    }
    return false;
  }
}

/**
 * Finds the folder of the project a run belongs to when there is no config to say: the nearest
 * folder at or above where bfloo runs, up to the repository's root, that holds a `bfloo/` folder,
 * else the root. `bfloo review` needs no config, so this is how it finds where a project keeps its
 * files.
 *
 * @param root - The repository's root, as git gives it.
 * @param cwd - The folder bfloo runs in, inside the repository, which exists.
 * @returns The project's folder, as a real path.
 * @throws {unknown} What reading the disk throws that is no person's to put right: an error with no
 * system code, which is a bug.
 */
export function nearestProjectFolder(root: string, cwd: string): string {
  // The folders from where bfloo runs up to the root, the first with a `bfloo/` winning; the root
  // when none has, or the search leaves the repository
  const top = realpathSync(root);
  for (let folder = realpathSync(cwd); ; folder = dirname(folder)) {
    if (isFolder(join(folder, BFLOO_FOLDER))) {
      return folder;
    }
    if (folder === top || dirname(folder) === folder) {
      return top;
    }
  }
}

/**
 * Tells where a project's folder is in a repository: its path from the root, written with `/` as
 * git writes a path, which is empty for the root itself.
 *
 * @param root - The repository's root, as git gives it.
 * @param project - The project's folder, which exists.
 * @returns The path from the root, such as `apps/api`, or `''` for the root; `undefined` when the
 * folder is not inside the repository, as a config found above the repository's root.
 * @throws {unknown} What resolving the paths throws: a folder that is gone, which is no state a run
 * passes through.
 */
export function folderInRepository(root: string, project: string): string | undefined {
  // 1. The path from the root by real paths, so a symbolic link on either side changes nothing
  const from = relative(realpathSync(root), realpathSync(project));

  // 2. A folder outside the repository, above it or on another drive, has no path in it
  if (from === '..' || from.startsWith(`..${sep}`) || isAbsolute(from)) {
    return undefined;
  }

  // 3. With `/` between its parts on every system
  return from.split(sep).join('/');
}
