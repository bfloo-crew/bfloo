// The one way a command gets its project's config: found from the folder it runs in, read and
// checked, or the reason it can't be, so every command answers the same way

import { readFileSync } from 'node:fs';
import type { z } from 'zod';

import { errorCode, reason } from '@bfloo/error-code';

import { readConfig } from '../config/read.ts';
import type { Config_Schema } from '../config/schema/file.ts';
import type { Problem } from '../lib/problems.ts';
import { ConfigSearchError, findConfig, projectFolder } from './find.ts';

/**
 * What {@link loadConfig} found, by `found`.
 *
 * | `found`      | When                                 |
 * | ------------ | ------------------------------------ |
 * | `none`       | No `bfloo/config.yaml` here or above |
 * | `unreadable` | A folder or the file can't be read   |
 * | `problems`   | The file breaks a rule               |
 * | `config`     | The file is sound                    |
 *
 * What each case holds is beside it: what can't be read, the file, its problems, the project's
 * folder, the config as {@link Config_Schema} gives it.
 */
export type LoadedConfig =
  | {
      /** No project here. */
      found: 'none';
    }
  | {
      /** The config, or a folder on the way to it, can't be read. */
      found: 'unreadable';
      /** What can't be read: the `config` file, or a `folder` the search met on its way. */
      of: 'config' | 'folder';
      /** Its absolute path. */
      path: string;
      /** Why, in words, such as `permission denied`. */
      reason: string;
    }
  | {
      /** The config breaks a rule. */
      found: 'problems';
      /** The config's absolute path. */
      file: string;
      /** Every problem in it, in the order of the text. */
      problems: Problem[];
    }
  | {
      /** The config is sound. */
      found: 'config';
      /** The config's absolute path. */
      file: string;
      /** The project's folder, which holds `bfloo/` and from which `.env` files are found. */
      root: string;
      /** The config, as {@link Config_Schema} gives it. */
      config: z.infer<typeof Config_Schema>;
    };

/**
 * Finds the config of the project a folder belongs to ({@link findConfig}), reads it and checks it
 * ({@link readConfig}). Never throws for what a person can put right: each case is a value.
 *
 * @param cwd - The folder to start from: where bfloo runs.
 * @returns What was found ({@link LoadedConfig}).
 * @throws {unknown} What reading the disk throws that is no person's to put right: an error with no
 * system code, which is a bug.
 */
export function loadConfig(cwd: string): LoadedConfig {
  // 1. The config, searched for upward: a folder that can't be checked is the `unreadable` case,
  // and no config anywhere above is no project
  let file: string | undefined;
  try {
    file = findConfig(cwd);
  } catch (error) {
    if (error instanceof ConfigSearchError) {
      return { found: 'unreadable', of: 'folder', path: error.folder, reason: error.reason };
    }
    throw error;
  }
  if (file === undefined) {
    return { found: 'none' };
  }

  // 2. Its text: a file the system won't read is the `unreadable` case, with the reason
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    // An error with no system code is a bug, not the disk's state
    const code = errorCode(error);
    if (code !== undefined) {
      return { found: 'unreadable', of: 'config', path: file, reason: reason(code) };
    }
    throw error;
  }

  // 3. Its problems, or the config with the project's folder beside it
  const read = readConfig(text);
  if ('problems' in read) {
    return { found: 'problems', file, problems: read.problems };
  }
  return { found: 'config', file, root: projectFolder(file), config: read.config };
}
