// Finding a project's config from the folder bfloo runs in, as git finds `.git`: so any command
// works from anywhere inside the project

import { statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Where a project's config sits, from the folder that holds it: `bfloo/config.yaml`. */
export const CONFIG_FILE = join('bfloo', 'config.yaml');

/**
 * The search for a project's config stopped at a folder whose config it couldn't check, such as
 * one bfloo isn't allowed into: saying there is no config would be a guess. Its message says
 * where, and why, for a person to read.
 */
export class ConfigSearchError extends Error {
  /**
   * Says where the search stopped, and why.
   *
   * @param folder - The folder whose `bfloo/config.yaml` couldn't be checked.
   * @param code - The system's code for why, such as `EACCES`.
   */
  constructor(folder: string, code: string) {
    super(`Can't look for ${CONFIG_FILE} in '${folder}': ${reason(code)}.`);
  }
}

const REASONS = new Map([
  ['EACCES', 'permission denied'],
  ['EPERM', 'permission denied'],
  ['ELOOP', 'a symbolic link points back at itself']
]);

/**
 * Says in a few words why the system refused to look at or read a file.
 *
 * @param code - The system's error code, such as `EACCES`.
 * @returns The reason in words, or the code itself for one without words here.
 */
export function reason(code: string): string {
  return REASONS.get(code) ?? code;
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
  for (let folder = resolve(from); ; folder = dirname(folder)) {
    const file = join(folder, CONFIG_FILE);
    if (isFile(file, folder)) {
      return file;
    }
    if (dirname(folder) === folder) {
      return undefined;
    }
  }
}

function isFile(path: string, folder: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && typeof error.code === 'string')) {
      throw error;
    }
    // A `bfloo` that is a file: nothing can be inside it
    if (error.code === 'ENOTDIR') {
      return false;
    }
    throw new ConfigSearchError(folder, error.code);
  }
}
