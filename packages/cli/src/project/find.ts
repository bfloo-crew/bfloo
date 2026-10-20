// Finding a project's config from the folder bfloo runs in, as git finds `.git`: so any command
// works from anywhere inside the project. And what a path means: one the config writes, from the
// project's folder; one a person is shown, from the folder bfloo runs in

import { statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { errorCode, reason } from '../lib/utils/error-code.ts';
import { asPath, plain, say, type Words } from '../lib/utils/words.ts';
import { CONFIG_FILE } from './constants.ts';

/**
 * The search for a project's config stopped at a folder whose config it couldn't check, such as
 * one bfloo isn't allowed into: saying there is no config would be a guess. Its words say where,
 * and why, for a person to read; its message, the same as plain text.
 */
export class ConfigSearchError extends Error {
  /** Where the search stopped, and why, its paths marked. */
  readonly words: Words;

  /**
   * Says where the search stopped, and why.
   *
   * @param folder - The folder whose `bfloo/config.yaml` couldn't be checked.
   * @param code - The system's code for why, such as `EACCES`.
   */
  constructor(folder: string, code: string) {
    const words = say`Can't look for ${asPath(CONFIG_FILE)} in '${asPath(folder)}': ${reason(code)}.`;
    super(plain(words));
    this.words = words;
  }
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
 * Finds the config of the project a folder belongs to: the first `bfloo/config.yaml` in the folder
 * or any folder above it, up to the filesystem's root. The nearest wins, so a project inside
 * another is its own.
 *
 * A `bfloo/config.yaml` that isn't a file, such as a folder of that name, doesn't count, nor does a
 * `bfloo` that is a file; the search goes on above it.
 *
 * @param from - The folder to start from: where bfloo runs. A relative one is taken from the
 * process's folder.
 * @returns The config's absolute path, or `undefined` when there is none.
 * @throws {ConfigSearchError} When a folder's config can't be checked: one bfloo can't enter, or a
 * symbolic link that loops.
 */
export function findConfig(from: string): string | undefined {
  // Each folder from where bfloo runs up to the root, the first with a config winning
  for (let folder = resolve(from); ; folder = dirname(folder)) {
    const file = join(folder, CONFIG_FILE);
    if (isFile(file, folder)) {
      return file;
    }

    // The filesystem's root is its own parent: there is no config anywhere above
    if (dirname(folder) === folder) {
      return undefined;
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
