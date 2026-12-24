// A new project on disk: where one may start (never inside another, which it would hide), its
// first config written whole or not at all, and the `.env` files in the folders above it, for a
// hint when none of its own sets an address

import {
  linkSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { errorCode, reason } from '@bfloo/error-code';
import { asPath, say, type Words } from '@bfloo/words';

import { CONFIG_FILE } from './constants.ts';
import { ConfigSearchError, findConfig, projectFolder, searchStoppedWords } from './find.ts';

/**
 * Where a new project may start, as {@link startPlace} found it, by `found`.
 *
 * | `found`         | When                                                                   |
 * | --------------- | ---------------------------------------------------------------------- |
 * | `free`          | The folder is in no project: it may start there                        |
 * | `missing`       | No folder is at the path given                                         |
 * | `not_folder`    | A file is at the path given                                            |
 * | `in_git_folder` | The folder is inside a `.git` folder, git's own                        |
 * | `exists`        | The folder holds a config already                                      |
 * | `inside`        | A folder above holds a config: a project here would hide it below      |
 * | `unreadable`    | A folder on the way can't be looked in                                 |
 *
 * What each case holds is beside it.
 */
export type StartPlace =
  | {
      /** The folder is in no project. */
      found: 'free';
      /** The folder, its real path, symbolic links followed. */
      root: string;
    }
  | {
      /** No folder is at the path given. */
      found: 'missing';
    }
  | {
      /** A file is at the path given. */
      found: 'not_folder';
    }
  | {
      /** The folder is inside a `.git` folder. */
      found: 'in_git_folder';
    }
  | {
      /** The folder holds a config already. */
      found: 'exists';
      /** The config's path. */
      file: string;
    }
  | {
      /** A folder above holds a config. */
      found: 'inside';
      /** That config's path. */
      file: string;
    }
  | {
      /** A folder on the way can't be looked in. */
      found: 'unreadable';
      /** Where, and why, for a person to read, with no full stop. */
      message: Words;
    };

/**
 * Finds where a new project may start: the folder given, by its real path, so a symbolic link
 * can't hide a project above it, as `bfloo` run there later finds it. A folder in a project, its
 * own or one above, may not start another: the nearer config would hide the other one from
 * `bfloo` run below it (`findConfig`).
 *
 * @param cwd - The folder bfloo runs in.
 * @param dir - The folder to start in, from `cwd`, as `--dir` gives it; left out: `cwd`.
 * @returns Where it may start, or why not ({@link StartPlace}).
 * @throws {unknown} What looking at the disk throws with no system code: a bug.
 */
export function startPlace(cwd: string, dir?: string): StartPlace {
  // 1. The folder's real path: nothing there, or a file, is no place to start
  let root: string;
  try {
    root = realpathSync(resolve(cwd, dir ?? '.'));
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT') {
      return { found: 'missing' };
    }
    if (code === 'ENOTDIR') {
      return { found: 'not_folder' };
    }
    if (code === undefined) {
      throw error;
    }
    return {
      found: 'unreadable',
      message: say`Couldn't look at ${asPath(dir ?? cwd)}: ${reason(code)}`
    };
  }
  if (!lstatSync(root).isDirectory()) {
    return { found: 'not_folder' };
  }

  // 2. Git's own folder holds no project
  if (root.split(sep).includes('.git')) {
    return { found: 'in_git_folder' };
  }

  // 3. A config here or above: this folder's own, or one a new project would hide
  let file: string | undefined;
  try {
    file = findConfig(root);
  } catch (error) {
    if (error instanceof ConfigSearchError) {
      return { found: 'unreadable', message: searchStoppedWords(cwd, error) };
    }
    throw error;
  }
  if (file === undefined) {
    return { found: 'free', root };
  }
  return projectFolder(file) === root ? { found: 'exists', file } : { found: 'inside', file };
}

/**
 * What writing a project's first config came to, by `found`.
 *
 * | `found`   | When                                                                          |
 * | --------- | ----------------------------------------------------------------------------- |
 * | `written` | The config is written, whole                                                  |
 * | `exists`  | A config was there first, as another `bfloo init` writes one a moment before  |
 * | `failed`  | It couldn't be written, and nothing was left behind                           |
 */
export type NewConfig =
  | {
      /** The config is written, whole. */
      found: 'written';
      /** Its path. */
      file: string;
    }
  | {
      /** A config was there first, as when another `bfloo init` wrote one a moment before. */
      found: 'exists';
      /** Its path. */
      file: string;
    }
  | {
      /** It couldn't be written, and nothing was left behind. */
      found: 'failed';
      /** Why, for a person to read, with no full stop. */
      message: Words;
    };

/** How a project's first config is put on disk: a file written, and linked under another name. */
export interface ConfigDisk {
  /**
   * Writes a file that isn't there yet, never over one.
   *
   * @param path - The file.
   * @param text - Its text.
   * @throws {Error} What the disk refuses, with its system code: `EEXIST` for a file there.
   */
  write: (path: string, text: string) => void;
  /**
   * Gives a file a second name, never over a file of that name.
   *
   * @param from - The file.
   * @param to - Its second name.
   * @throws {Error} What the disk refuses, with its system code: `EEXIST` for a file there, and
   * another code where the file system can't link.
   */
  link: (from: string, to: string) => void;
}

// The disk's own way: a write that never overwrites, and a hard link
const DISK: ConfigDisk = {
  write: (path, text) => {
    writeFileSync(path, text, { flag: 'wx' });
  },
  link: (from, to) => {
    linkSync(from, to);
  }
};

/**
 * Writes a project's first config, `bfloo/config.yaml`, whole or not at all: its text goes to a
 * file of its own in `bfloo/` first, which is then linked in under the config's name, a step that
 * fails if a config is there already, so two `bfloo init`s at once leave one whole config and
 * never half of one. A file system that can't link writes the config directly, still never over
 * one. On a failure, nothing it made is left behind: neither the temporary file, nor a
 * half-written config, nor the `bfloo/` folder it made.
 *
 * @param root - The project's folder, which holds `bfloo/`.
 * @param text - The config's text.
 * @param disk - How a file is written and linked ({@link ConfigDisk}); left out: the disk's own,
 * as a spec gives one that fails where it chooses.
 * @returns What it came to ({@link NewConfig}).
 * @throws {unknown} What the disk throws with no system code: a bug.
 */
export function writeNewConfig(root: string, text: string, disk: ConfigDisk = DISK): NewConfig {
  // 1. Where the config and its temporary file go; what this write made, to remove on a failure
  const file = join(root, CONFIG_FILE);
  const folder = dirname(file);
  const temporary = join(folder, `.config.yaml.${Math.random().toString(36).slice(2)}.tmp`);
  let madeFolder = false;
  let writingFile = false;
  let written = false;
  try {
    // 2. The `bfloo/` folder, made, and only it, never the project's folder should that be gone;
    // made already, as by another `bfloo init` a moment before, it is used; something else in
    // its place is said, a symbolic link too: nothing is written through one
    try {
      mkdirSync(folder);
      madeFolder = true;
    } catch (error) {
      const there = errorCode(error) === 'EEXIST' ? folderThere(folder) : 'absent';
      if (there === 'link') {
        return {
          found: 'failed',
          message: say`Couldn't write ${asPath(CONFIG_FILE)}: ${asPath('bfloo')} here is a symbolic link`
        };
      }
      if (there === 'other') {
        return {
          found: 'failed',
          message: say`Couldn't write ${asPath(CONFIG_FILE)}: ${asPath('bfloo')} here isn't a folder`
        };
      }
      if (there === 'absent') {
        throw error;
      }
    }

    // 3. The text, whole, in the temporary file, then linked in as the config, never over
    // anything; a file system without links gets the text directly, still never over anything
    disk.write(temporary, text);
    try {
      disk.link(temporary, file);
    } catch (error) {
      if (errorCode(error) === 'EEXIST') {
        return thereFirst(file);
      }
      writingFile = true;
      disk.write(file, text);
    }
    written = true;
    return { found: 'written', file };
  } catch (error) {
    // 4. A direct write that met something there first; anything else the disk refuses, said in
    // a few words
    const code = errorCode(error);
    if (code === undefined) {
      throw error;
    }
    if (writingFile && code === 'EEXIST') {
      writingFile = false;
      return thereFirst(file);
    }
    return {
      found: 'failed',
      message: say`Couldn't write ${asPath(CONFIG_FILE)}: ${reason(code)}`
    };
  } finally {
    // 5. Nothing left behind: the temporary file always; on a failure, the config half written
    // directly and the `bfloo/` folder this write made, when nothing else has filled it
    removeQuietly(() => {
      unlinkSync(temporary);
    });
    if (!written && writingFile) {
      removeQuietly(() => {
        unlinkSync(file);
      });
    }
    if (!written && madeFolder) {
      removeQuietly(() => {
        rmdirSync(folder);
      });
    }
  }
}

// What a path holds: a real folder, a symbolic link (never followed: where it leads is the
// project's to say, not the link's), nothing yet, or something else
function folderThere(path: string): 'folder' | 'link' | 'absent' | 'other' {
  try {
    const entry = lstatSync(path);
    if (entry.isSymbolicLink()) {
      return 'link';
    }
    return entry.isDirectory() ? 'folder' : 'other';
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return 'absent';
    }
    throw error;
  }
}

// What was at the config's path first: a config, as another `bfloo init` writes one, or
// something else, such as a folder or a link to nothing, which no config can be written over
function thereFirst(file: string): NewConfig {
  try {
    if (lstatSync(file).isFile()) {
      return { found: 'exists', file };
    }
  } catch (error) {
    if (errorCode(error) === undefined) {
      throw error;
    }
  }
  return {
    found: 'failed',
    message: say`Couldn't write ${asPath(CONFIG_FILE)}: something other than a config is at that path`
  };
}

/**
 * Lists the `.env` files of the folders above a project's, up to a top folder, such as the git
 * repository's root, for a hint when none of the project's own sets an address: the nearest
 * folder first, each folder's files in the order given.
 *
 * @param root - The project's folder.
 * @param top - The highest folder to look in; nothing when it isn't above `root`.
 * @param names - The files' names, as `GUESSED_ENV_FILES` gives them.
 * @returns Each file, from `root`, as a config lists one: `../../.env`.
 */
export function envFilesAbove(root: string, top: string, names: readonly string[]): string[] {
  // Each folder above, nearest first, while it is the top or below it
  const files: string[] = [];
  const reach = relative(top, root);
  if (reach === '' || reach.startsWith('..')) {
    return files;
  }
  for (let folder = dirname(root); ; folder = dirname(folder)) {
    files.push(...names.map((name) => relative(root, join(folder, name)).split(sep).join('/')));
    if (folder === top || dirname(folder) === folder) {
      return files;
    }
  }
}

// Removes what a write made, as clean-up, when it is there: a file or folder already gone, or a
// folder something else has filled, stays as it is
function removeQuietly(remove: () => void): void {
  try {
    remove();
  } catch (error) {
    if (errorCode(error) === undefined) {
      throw error;
    }
  }
}
