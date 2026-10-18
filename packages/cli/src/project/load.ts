// The one way a command gets its project's config: found from the folder it runs in, read and
// checked, or the reason it can't be, so every command answers the same way

import { readFileSync } from 'node:fs';
import type { z } from 'zod';

import { readConfig } from '../config/read.ts';
import type { Config_Schema } from '../config/schema/file.ts';
import type { Problem } from '../lib/problems.ts';
import { ConfigSearchError, findConfig, projectFolder, reason } from './find.ts';

/**
 * Finds the config of the project a folder belongs to ({@link findConfig}), reads it and checks it
 * ({@link readConfig}). Never throws for what a person can put right: each case is a value.
 *
 * | `found`      | When                                 | With                                           |
 * | ------------ | ------------------------------------ | ---------------------------------------------- |
 * | `none`       | No `bfloo/config.yaml` here or above | Nothing more                                   |
 * | `unreadable` | A folder or the file can't be read   | `message`: where, and why                      |
 * | `problems`   | The file breaks a rule               | `file`, its absolute path; every `problems`    |
 * | `config`     | The file is sound                    | `file`; `root`, the project's folder; `config` |
 *
 * @param cwd - The folder to start from: where bfloo runs.
 * @returns What was found, by `found`: `message`, what to tell the person; `file`, the config's
 * absolute path; `problems`, every one in the file, in the order of the text; `root`, the folder
 * holding `bfloo/`, which `.env` files are found from; `config`, the config as
 * {@link Config_Schema} gives it.
 * @throws {unknown} What reading the disk throws that is no person's to put right: an error with no
 * system code, which is a bug.
 */
export function loadConfig(
  cwd: string
):
  | { found: 'none' }
  | { found: 'unreadable'; message: string }
  | { found: 'problems'; file: string; problems: Problem[] }
  | { found: 'config'; file: string; root: string; config: z.infer<typeof Config_Schema> } {
  let file: string | undefined;
  try {
    file = findConfig(cwd);
  } catch (error) {
    if (error instanceof ConfigSearchError) {
      return { found: 'unreadable', message: error.message };
    }
    throw error;
  }
  if (file === undefined) {
    return { found: 'none' };
  }

  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
      return { found: 'unreadable', message: `Can't read '${file}': ${reason(error.code)}.` };
    }
    throw error;
  }

  const read = readConfig(text);
  if ('problems' in read) {
    return { found: 'problems', file, problems: read.problems };
  }
  return { found: 'config', file, root: projectFolder(file), config: read.config };
}
