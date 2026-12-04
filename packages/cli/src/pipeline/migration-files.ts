// Whether a file of a commit's tree is a migration file, whether the migrations a pull request
// brings are a project's first ones, and whether it touches a migration file at all (as of
// 2026-12-04): asked of the commits' trees alone, so nothing on disk and nothing in a database is
// read

import { changedPaths, filesAt } from '../lib/git.ts';
import {
  MIGRATION_FILE_ENDING,
  MIGRATION_FOLDER_WORDS,
  PYTHON_PACKAGE_MARKER
} from './constants.ts';

/**
 * Says whether a path of a commit's tree is a migration file, by its name alone, in any case: a
 * file whose own name ends in `.sql`, or any file in a folder whose name holds `migrat`,
 * `drizzle`, `alembic` or `changelog` (`migrations/`, `db/migrate/`, `src/db/changelog/`). The
 * file's own name does not count for the second half: `src/migrate.ts` is no migration file. A
 * file whose name starts with a dot (`.gitkeep`) and `__init__.py` never is, whatever folder
 * holds it.
 *
 * @param path - The file's path from the repository's root, written with `/`.
 * @returns `true` for a migration file.
 */
export function isMigrationFile(path: string): boolean {
  // 1. The file's own name and the folders above it, in lower case
  const parts = path.toLowerCase().split('/');
  const name = parts.pop() ?? '';

  // 2. Never a file that starts with a dot or is a Python package's marker
  if (name.startsWith('.') || name === PYTHON_PACKAGE_MARKER) return false;

  // 3. A `.sql` file, or a file in a folder named for migrations
  return (
    name.endsWith(MIGRATION_FILE_ENDING) ||
    parts.some((folder) => MIGRATION_FOLDER_WORDS.some((word) => folder.includes(word)))
  );
}

/**
 * Says whether the migrations a run replays are a project's first ones: the start commit holds no
 * migration file (`isMigrationFile`) and the head holds at least one. Read from the two commits'
 * trees (`filesAt`), from the repository's root whatever folder the run is in.
 *
 * @param root - The repository's root.
 * @param base - The commit the replay starts from.
 * @param head - The head's commit.
 * @param shell - The process's environment, which git runs with.
 * @returns `true` for first migrations; `false` when the start commit holds one, when the head
 * holds none, or when git can't list either commit: the replay itself reports a repository it
 * can't read.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function areFirstMigrations(
  root: string,
  base: string,
  head: string,
  shell: Readonly<Record<string, string | undefined>>
): boolean {
  // 1. The files each commit holds; none to tell from when either can't be listed
  const before = filesAt(root, base, shell);
  const after = filesAt(root, head, shell);
  if (before === undefined || after === undefined) return false;

  // 2. None at the start and some at the head
  return !before.some(isMigrationFile) && after.some(isMigrationFile);
}

/**
 * Says whether a migration file (`isMigrationFile`) was added, changed, removed or moved between
 * two commits, read from the paths that differ (`changedPaths`): a file that moved counts by both
 * its paths, so the old place and the new one are each asked. The answer is `true` when git can't
 * say, because the Action stays silent only when it is sure that no migration is touched; a
 * comment that was not needed costs less than one that was missing.
 *
 * @param root - The repository's root.
 * @param base - The commit the replay starts from: a review's merge base, a gate's deployed commit.
 * @param head - The head's commit.
 * @param shell - The process's environment, which git runs with.
 * @returns `true` when a migration file differs between the commits, or when git can't say;
 * `false` when git says that none does.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function migrationFilesChanged(
  root: string,
  base: string,
  head: string,
  shell: Readonly<Record<string, string | undefined>>
): boolean {
  // 1. The paths that differ; git unable to say counts as a change
  const changed = changedPaths(root, base, head, shell);
  if (changed === undefined) return true;

  // 2. Any of them a migration file
  return changed.some(isMigrationFile);
}
