// How a run was made, as the record's `run` says it (as of 2026-11-30): where the PostgreSQL major
// came from, the image the throwaway was started from, whether the database was started or given,
// the submodules whose commit moved, whether a migration file changed (as of 2026-12-04), and the
// merged migrations the head removed or edited, and whether the base was taken as an empty
// database (as of 2026-12-23). Built once for `bfloo review` and `bfloo gate`

import type { MajorFrom, RecordRun } from '../review/types.ts';
import { mergedMigrations, migrationFilesChanged } from './migration-files.ts';
import type { ReplayedOn } from './replaying.ts';
import { submodulesMoved } from './submodules.ts';
import type { ReplayExpectation } from './types.ts';

/**
 * Says where the major a run replayed on came from, from what the replay was told of it: the
 * database's own major when it was given (whether it was the cause or the replay follows it) and
 * for a gate, whose target decides it; else the option, the config's key, or the default.
 *
 * @param expected - What the replay was told of the major.
 * @returns Where the major came from ({@link MajorFrom}).
 */
export function majorFromOf(expected: ReplayExpectation): MajorFrom {
  // 1. A database given, whose major is read once it answers
  if ('follows' in expected) return 'database';

  // 2. The cause of the others
  // No `default` clause, so a cause added to `MajorCause` fails to compile until it is said here
  switch (expected.because.found) {
    case 'option':
      return 'option';
    case 'config':
      return 'config';
    case 'default':
      return 'default';
    case 'database':
    case 'given':
      return 'database';
  }
}

/**
 * Builds the record's `run`: where the major came from, the image the replay started the
 * throwaway from and whether it started one, the submodules that moved between the replay's two
 * commits, whether a migration file changed between them, the first one's migrations that the
 * second removed or edited, and whether the base was taken as an empty database (as of
 * 2026-12-23).
 *
 * @param input - What the run has.
 * @param input.expected - What the replay was told of the major.
 * @param input.replayed - What the replay gave: its `image` is `null` for a database given, and
 * `baseTakenAsEmpty` says whether the base was taken as an empty database.
 * @param input.root - The repository's root.
 * @param input.base - The commit the replay started from: a review's merge base, a gate's deployed
 * commit.
 * @param input.head - The head's commit.
 * @param input.shell - The process's environment, which git runs with.
 * @returns The facts of how the run was made.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function runOf(input: {
  expected: ReplayExpectation;
  replayed: Pick<ReplayedOn, 'image' | 'baseTakenAsEmpty'>;
  root: string;
  base: string;
  head: string;
  shell: Readonly<Record<string, string | undefined>>;
}): RecordRun {
  const { root, base, head, shell } = input;
  const merged = mergedMigrations(root, base, head, shell);
  return {
    majorFrom: majorFromOf(input.expected),
    image: input.replayed.image,
    database: input.replayed.image === null ? 'given' : 'started',
    submodulesMoved: submodulesMoved(root, base, head, shell),
    migrationFilesChanged: migrationFilesChanged(root, base, head, shell),
    migrationsRemoved: merged.removed,
    migrationsEdited: merged.edited,
    baseTakenAsEmpty: input.replayed.baseTakenAsEmpty
  };
}
