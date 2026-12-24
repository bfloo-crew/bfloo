// Finding a project's config from the folder bfloo runs in, as git finds `.git`: so any command
// works from anywhere inside the project. And what a path means: one the config writes, from the
// project's folder; one a person is shown, from the folder bfloo runs in

import { statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { errorCode, reason } from '@bfloo/error-code';
import { asPath, plain, say, type Words } from '@bfloo/words';

import { currentUser } from '../lib/process.ts';
import { CONFIG_FILE } from './constants.ts';

/**
 * The search for a project's config stopped at a folder whose config it couldn't check, such as
 * one bfloo isn't allowed into: saying there is no config would be a guess. Its message says where,
 * and why, in plain text; {@link searchStoppedWords} says it as a person is shown it.
 */
export class ConfigSearchError extends Error {
  /** The folder whose config couldn't be checked, absolute. */
  readonly folder: string;
  /** Why, in words, such as `permission denied`. */
  readonly reason: string;

  /**
   * Says where the search stopped, and why.
   *
   * @param folder - The folder whose `bfloo/config.yaml` couldn't be checked.
   * @param code - The system's code for why, such as `EACCES`.
   * @param said - The reason in words, when the system's code doesn't give it; left out: `code`'s.
   */
  constructor(folder: string, code: string, said?: string) {
    const why = said ?? reason(code);
    super(plain(say`Couldn't look for ${asPath(CONFIG_FILE)} in ${asPath(folder)}: ${why}`));
    this.folder = folder;
    this.reason = why;
  }

  /**
   * Says a config above the folder bfloo runs in belongs to another user, and what to do.
   *
   * @param folder - The folder that holds the config, absolute.
   * @param owner - The user id the config belongs to.
   * @returns The error, to throw.
   */
  static notYours(folder: string, owner: number): ConfigSearchError {
    return new ConfigSearchError(
      folder,
      'EPERM',
      `it belongs to another user (id ${owner}), and a config above the folder bfloo runs in is used only when it is yours or root's; run bfloo in the project's own folder, or ask that user to remove it`
    );
  }
}

/**
 * Says where a search for the config stopped, and why, as a person is shown it: the folder from
 * where bfloo runs ({@link shownPath}, {@link folderWords}), with no full stop. The one sentence
 * for every command, whichever way the search was met.
 *
 * @param cwd - The folder bfloo runs in.
 * @param error - The search's error, or its folder and reason.
 * @returns The words.
 */
export function searchStoppedWords(
  cwd: string,
  { folder, reason: why }: Pick<ConfigSearchError, 'folder' | 'reason'>
): Words {
  return say`Couldn't look for ${asPath(CONFIG_FILE)} in ${folderWords(shownPath(cwd, folder))}: ${why}`;
}

/**
 * The project a config belongs to: the folder holding its `bfloo/`, where `.env` files are found.
 *
 * @param config - The config's path, as {@link findConfig} gives it.
 * @returns The project's folder.
 */
export function projectFolder(config: string): string {
  return dirname(dirname(config));
}

/**
 * What a path the config writes means: one from the project's folder, unless it is absolute. A
 * `.env` file and a certificate authority's file are both found this way.
 *
 * @param root - The project's folder, which holds `bfloo/`.
 * @param path - The path, as the config writes it.
 * @returns The path to read.
 */
export function projectPath(root: string, path: string): string {
  return isAbsolute(path) ? path : join(root, path);
}

/**
 * Gives where a project's config sits, in its folder: `<root>/bfloo/config.yaml`.
 *
 * @param root - The project's folder.
 * @returns The config's path.
 */
export function configOf(root: string): string {
  return join(root, CONFIG_FILE);
}

/**
 * Gives a path as a person is shown it: from the folder bfloo runs in, with `/` between its parts
 * on every system, as `apps/api/bfloo/config.yaml` or `../bfloo/config.yaml`; whole when no
 * relative path reaches it, as on another drive.
 *
 * @param cwd - The folder bfloo runs in.
 * @param path - The path, absolute.
 * @returns The path to show.
 */
export function shownPath(cwd: string, path: string): string {
  const from = relative(cwd, path);
  return from === '' ? '.' : isAbsolute(from) ? path : from.split(sep).join('/');
}

/**
 * Names a folder in a sentence from the path a person is shown ({@link shownPath}): the folder
 * bfloo runs in and the one above it in words, as a bare `.` or `..` in a sentence is a riddle;
 * any other as its path, marked.
 *
 * @param shown - The folder's path, as {@link shownPath} gives it.
 * @returns The words naming it.
 */
export function folderWords(shown: string): Words {
  return shown === '.' ? ['this folder'] : shown === '..' ? ['the folder above'] : [asPath(shown)];
}

/**
 * Finds the config of the project a folder belongs to: the first `bfloo/config.yaml` in the folder
 * or any folder above it, up to the filesystem's root. The nearest wins, so a project inside
 * another is its own.
 *
 * A `bfloo/config.yaml` that isn't a file, such as a folder of that name, doesn't count, nor does a
 * `bfloo` that is a file; the search goes on above it.
 *
 * A config in a folder above `from` is used only when it and its `bfloo/` belong to a user in
 * `owners`, as another user may have made a folder there that the person never meant to be in; the
 * search stops at one that doesn't. The folder `from` itself is the person's to be in, whoever's.
 *
 * @param from - The folder to start from: where bfloo runs. A relative one is taken from the
 * process's folder.
 * @param owners - The users a config above may belong to; left out: {@link trustedOwners}.
 * `undefined` trusts any.
 * @returns The config's absolute path, or `undefined` when there is none.
 * @throws {ConfigSearchError} When a folder's config can't be checked: one bfloo can't enter, a
 * symbolic link that loops, or a config above that belongs to a user not in `owners`.
 */
export function findConfig(
  from: string,
  owners: readonly number[] | undefined = trustedOwners()
): string | undefined {
  // Each folder from where bfloo runs up to the root, the first with a config winning, a config
  // above the start only when it is a trusted user's
  const start = resolve(from);
  for (let folder = start; ; folder = dirname(folder)) {
    const file = join(folder, CONFIG_FILE);
    if (isFile(file, folder)) {
      if (folder !== start && owners !== undefined) {
        checkOwner(file, folder, owners);
      }
      return file;
    }

    // The filesystem's root is its own parent: there is no config anywhere above
    if (dirname(folder) === folder) {
      return undefined;
    }
  }
}

/**
 * The users whose config bfloo may use from a folder above where it runs: the user running it, and
 * root. Anyone's, when it runs as root, and where the system has no user ids.
 *
 * @returns The user ids; `undefined` for any user.
 */
export function trustedOwners(): readonly number[] | undefined {
  const user = currentUser();
  return user === undefined || user === 0 ? undefined : [user, 0];
}

// Stops the search at a config, or the `bfloo/` folder holding it, that belongs to a user not in
// `owners`: the other user may have put it where this one happens to be
function checkOwner(file: string, folder: string, owners: readonly number[]): void {
  for (const path of [file, dirname(file)]) {
    try {
      const { uid } = statSync(path);
      if (!owners.includes(uid)) {
        throw ConfigSearchError.notYours(folder, uid);
      }
    } catch (error) {
      if (error instanceof ConfigSearchError) {
        throw error;
      }
      const code = errorCode(error);
      if (code === undefined) {
        throw error;
      }
      throw new ConfigSearchError(folder, code);
    }
  }
}

// Whether a folder's config is there for the search to count, throwing when it can't be checked
function isFile(path: string, folder: string): boolean {
  // 1. Nothing at the path, or something other than a file, is no config
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch (error) {
    // 2. An error with no system code is a bug, not the disk's state
    const code = errorCode(error);
    if (code === undefined) {
      throw error;
    }

    // 3. A `bfloo` that is a file: nothing can be inside it
    if (code === 'ENOTDIR') {
      return false;
    }

    // 4. Any other: the folder can't be checked, and the search stops there
    throw new ConfigSearchError(folder, code);
  }
}
