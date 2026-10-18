// What a command says when it needs its project's config and can't have it: no project here, a
// config that can't be read, or one with problems. One place, so every command says it the same way

import { relative } from 'node:path';

import { renderProblems } from '../lib/problems.ts';
import type { Outcome } from '../output/terminal.ts';
import { CONFIG_FILE } from '../project/find.ts';
import type { loadConfig } from '../project/load.ts';

// TODO(cli): add "Start one with 'bfloo init'" once init joins the table
/** The message for a folder that belongs to no project. */
export const NO_PROJECT = `No Bfloo project here: no ${CONFIG_FILE} in this folder or any folder above it.`;

/**
 * Says why a command can't have its project's config, on stderr, with exit code 1.
 *
 * | `found`      | Says                                                           |
 * | ------------ | -------------------------------------------------------------- |
 * | `none`       | {@link NO_PROJECT}                                             |
 * | `unreadable` | Where, and why                                                 |
 * | `problems`   | Every problem, its file relative to the folder bfloo runs in   |
 *
 * @param loaded - What {@link loadConfig} found, short of a config.
 * @param cwd - The folder bfloo runs in, which the config's path is shown from.
 * @returns What the command ends with.
 */
export function withoutConfig(
  loaded: Exclude<ReturnType<typeof loadConfig>, { found: 'config' }>,
  cwd: string
): Outcome {
  switch (loaded.found) {
    case 'none':
      return { exitCode: 1, stdout: [], stderr: [[NO_PROJECT]] };
    case 'unreadable':
      return { exitCode: 1, stdout: [], stderr: [[loaded.message]] };
    case 'problems':
      return {
        exitCode: 1,
        stdout: [],
        stderr: renderProblems(relative(cwd, loaded.file), loaded.problems)
      };
  }
}
