// The one way a run gets a project's accepted dangers: the file read as the commit being checked
// holds it, never as the working folder does, and checked, or the reason it can't be, so `review`
// and `gate` answer the same way

import { asPath, say } from '@bfloo/words';

import { showFile } from '../lib/git.ts';
import type { Problem } from '../lib/problems.ts';
import { ACCEPTED_DANGERS_FILE, ACCEPTED_DANGERS_MAX_BYTES, BYTES_PER_MIB } from './constants.ts';
import { readAcceptances } from './read.ts';
import type { AcceptedDanger } from './types.ts';

/**
 * What {@link loadAcceptances} found, by `found`.
 *
 * | `found`      | When                                                     |
 * | ------------ | -------------------------------------------------------- |
 * | `none`       | The commit holds no file of accepted dangers             |
 * | `no_git`     | No `git` on the `PATH`                                   |
 * | `unreadable` | git couldn't show the file, with what it said            |
 * | `problems`   | The file breaks a rule                                   |
 * | `entries`    | The file is sound                                        |
 */
export type LoadedAcceptances =
  | {
      /** The commit holds no such file: nothing is accepted, and nothing is said. */
      found: 'none';
    }
  | {
      /** git isn't installed: no `git` on the `PATH`. */
      found: 'no_git';
    }
  | {
      /** git couldn't show the file. */
      found: 'unreadable';
      /** The file's path from the repository's root, with `/`. */
      path: string;
      /** What git said, its first line. */
      message: string;
    }
  | {
      /** The file breaks a rule. */
      found: 'problems';
      /** The file's path from the repository's root, with `/`. */
      path: string;
      /** Every problem in it, in the order of the text. */
      problems: Problem[];
    }
  | {
      /** The file is sound. */
      found: 'entries';
      /** The file's path from the repository's root, with `/`. */
      path: string;
      /** The dangers it accepts, in the order of the file; none for an empty file. */
      entries: AcceptedDanger[];
    };

/**
 * The path of a project's file of accepted dangers from the repository's root, with `/`: the one
 * place it is made, for reading the file and for naming where an entry goes.
 *
 * @param folder - The project's folder from the root, written with `/`, `''` for the root itself.
 * @returns The path: `bfloo/accepted-dangers.yaml`, or `apps/api/bfloo/accepted-dangers.yaml`.
 */
export function acceptedDangersPath(folder: string): string {
  return folder === '' ? ACCEPTED_DANGERS_FILE : `${folder}/${ACCEPTED_DANGERS_FILE}`;
}

// The problem of a file over the size limit, at the top of the file: its path, its size in MiB
// (rounded up to a tenth, so a file just over the limit never reads as the limit) and the limit
function tooLarge(path: string, bytes: number): Problem {
  const size = Math.ceil((bytes / BYTES_PER_MIB) * 10) / 10;
  const limit = ACCEPTED_DANGERS_MAX_BYTES / BYTES_PER_MIB;
  return {
    line: 1,
    column: 1,
    message: say`${asPath(path)} is ${size.toFixed(1)} MiB; the limit is ${String(limit)} MiB.`
  };
}

/**
 * Reads and checks the accepted dangers of the project in a folder of the repository, as one
 * commit holds them (`git show`): the thing accepted is the thing replayed, whatever the working
 * folder holds. A commit with no file accepts nothing. A file of more than
 * {@link ACCEPTED_DANGERS_MAX_BYTES} (1 MiB) is refused before it is parsed, as one problem at its
 * top (`bfloo/accepted-dangers.yaml is 3.2 MiB; the limit is 1 MiB.`, as of 2026-11-23). Never
 * throws for what a person can put right: each case is a value.
 *
 * @param input - What to read.
 * @param input.root - The repository's root, where git runs.
 * @param input.folder - The project's folder from the root, written with `/`, `''` for the root
 * itself (`folderInRepository`).
 * @param input.commit - The commit whose file is read: the head's full hash, or the base's for the
 * earlier entries.
 * @param input.databases - The names of the config's databases an entry's `database` is checked
 * against; left out for the base's file, whose config is not read.
 * @param input.shell - The process's environment, which git runs with.
 * @returns What was found ({@link LoadedAcceptances}).
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function loadAcceptances(input: {
  root: string;
  folder: string;
  commit: string;
  databases?: readonly string[];
  shell: Readonly<Record<string, string | undefined>>;
}): LoadedAcceptances {
  // 1. The file's text at the commit: absent is nothing accepted, and a failure is git's words
  const path = acceptedDangersPath(input.folder);
  const shown = showFile(input.root, input.commit, path, input.shell);
  if (shown.found === 'unreadable') {
    return { ...shown, path };
  }
  if (shown.found !== 'file') {
    return shown;
  }

  // 2. A file over the limit is refused before it is parsed, as a problem of the file
  const bytes = Buffer.byteLength(shown.text);
  if (bytes > ACCEPTED_DANGERS_MAX_BYTES) {
    return { found: 'problems', path, problems: [tooLarge(path, bytes)] };
  }

  // 3. Its entries, or every problem in it
  const read = readAcceptances(shown.text, input.databases);
  return 'problems' in read
    ? { found: 'problems', path, problems: read.problems }
    : { found: 'entries', path, entries: read.entries };
}
