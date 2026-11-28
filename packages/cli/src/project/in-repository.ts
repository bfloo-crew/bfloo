// Where a project's folder is inside a git repository, for what is read from a commit: git names
// a file by its path from the repository's root, written with `/`, so the folder is told by real
// paths (symbolic links resolved, as git resolves the root), never by how a person reached it

import { realpathSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';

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
