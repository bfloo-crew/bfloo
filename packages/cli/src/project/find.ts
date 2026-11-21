// Finding a project's config from the folder bfloo runs in, as git finds `.git`: so any command
// works from anywhere inside the project. And what a path means: one the config writes, from the
// project's folder; one a person is shown, from the folder bfloo runs in

import { statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { errorCode, reason } from '@bfloo/error-code';
import { asPath, plain, say, type Words } from '@bfloo/words';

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
   */
  constructor(folder: string, code: string) {
    const why = reason(code);
    super(plain(say`Couldn't look for ${asPath(CONFIG_FILE)} in ${asPath(folder)}: ${why}`));
    this.folder = folder;
    this.reason = why;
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
