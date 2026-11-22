// What a command says when it needs its project's config and can't have it: no project here, a
// config that can't be read, or one with problems, as text or as JSON. One place, so every command
// says it the same way

import { relative } from 'node:path';

import { asCommand, asPath, plain, say, type Words } from '@bfloo/words';

import { CONFIG_DOCS } from '../config/constants.ts';
import { withFullStop } from '../lib/utils/english.ts';
import type { COULD_NOT_BE_MADE } from '../output/constants.ts';
import { errorBlock } from '../output/error-block.ts';
import { type JsonProblem, problemsJson } from '../output/json.ts';
import { renderProblems } from '../output/problem-list.ts';
import type { Outcome } from '../output/types.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import { searchStoppedWords, shownPath } from '../project/find.ts';
import type { LoadedConfig } from '../project/load.ts';
import type { Format } from './types.ts';

/**
 * The message for a folder that belongs to no project, with no full stop: an error's summary, and
 * a bare `bfloo`'s line, which ends it.
 */
export const NO_PROJECT = say`No Bfloo project here: no ${asPath(CONFIG_FILE)} in this folder or any folder above it`;

/**
 * Says why a command can't have its project's config, with exit code 1 (or `COULD_NOT_BE_MADE`,
 * for a command whose run that leaves unmade, `bfloo gate`): on stderr as text, or on stdout as a
 * `--json` document's `problems`.
 *
 * | `found`      | Says                                                         | JSON `kind`  |
 * | ------------ | ------------------------------------------------------------ | ------------ |
 * | `none`       | {@link NO_PROJECT}, and how to start one (text only)         | `no_project` |
 * | `unreadable` | What can't be read, its path from where bfloo runs, and why  | `unreadable` |
 * | `problems`   | Every problem, numbered, as an error that ends with the link to every option (`renderProblems`), its file relative to the folder bfloo runs in | `config`     |
 *
 * @param loaded - What `loadConfig` found, short of a config ({@link LoadedConfig}).
 * @param cwd - The folder bfloo runs in, which the config's path is shown from.
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @param exitCode - What the command ends with: `1`, or `COULD_NOT_BE_MADE` for `bfloo gate`.
 * @returns What the command ends with.
 */
export function withoutConfig(
  loaded: Exclude<LoadedConfig, { found: 'config' }>,
  cwd: string,
  format: Format = 'text',
  exitCode: 1 | typeof COULD_NOT_BE_MADE = 1
): Outcome {
  // The same problems as a document, for a script to read
  if (format === 'json') {
    return { exitCode, stdout: problemsJson(jsonProblems(loaded, cwd)), stderr: [] };
  }

  // As text, each case in its own words
  switch (loaded.found) {
    case 'none':
      return {
        exitCode,
        stdout: [],
        stderr: errorBlock({
          summary: NO_PROJECT,
          next: say`${asCommand('bfloo init')} starts one.`
        })
      };
    case 'unreadable':
      return {
        exitCode,
        stdout: [],
        stderr: errorBlock({ summary: unreadableWords(loaded, cwd) })
      };
    case 'problems':
      return {
        exitCode,
        stdout: [],
        stderr: renderProblems(relative(cwd, loaded.file), loaded.problems, CONFIG_DOCS)
      };
  }
}

// What can't be read and why, its path as a person is shown it, from the folder bfloo runs in: the
// config, or the folder the search for it stopped in
function unreadableWords(
  { of, path, reason }: Extract<LoadedConfig, { found: 'unreadable' }>,
  cwd: string
): Words {
  return of === 'config'
    ? say`${asPath(shownPath(cwd, path))} can't be read: ${reason}`
    : searchStoppedWords(cwd, { folder: path, reason });
}

// Why a command can't have its config, as a `--json` document's problems: one for no project or a
// config that can't be read, one per problem in a config that breaks a rule, each at its place
function jsonProblems(
  loaded: Exclude<LoadedConfig, { found: 'config' }>,
  cwd: string
): JsonProblem[] {
  switch (loaded.found) {
    case 'none':
      return [{ kind: 'no_project', message: withFullStop(plain(NO_PROJECT)) }];
    case 'unreadable':
      return [{ kind: 'unreadable', message: withFullStop(plain(unreadableWords(loaded, cwd))) }];
    case 'problems': {
      const file = relative(cwd, loaded.file);
      return loaded.problems.map(({ line, column, path, message, fix }) => ({
        kind: 'config',
        file,
        line,
        column,
        ...(path ? { path } : {}),
        message: plain(message),
        ...(fix === undefined ? {} : { fix })
      }));
    }
  }
}
