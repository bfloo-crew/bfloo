// The options of `bfloo review` checked, pure: the options it shares with `bfloo gate`
// (`pipelineOptionsOf`), the database's name, and the two output files told apart. The run
// (`command.ts`) is given the result

import { resolve } from 'node:path';

import { asCommand, asName, say } from '@bfloo/words';

import { nameProblem } from '../../config/schema/mappings.ts';
import {
  type PipelineOptions,
  pipelineOptions,
  pipelineOptionsOf,
  textOf
} from '../../pipeline/options.ts';
import { JSON_OPTION } from '../../program/options.ts';
import type { CommandOptions, OptionValues } from '../../program/types.ts';
import type { CallProblem } from '../../program/wrong-call.ts';

/**
 * Every option `bfloo review` takes, in the order its help lists them: the base, the options it
 * shares with `bfloo gate` (`pipelineOptions`), the database it checks, the two files it writes
 * and `--json`. Which are needed is read from here, so the words an error says of an option are
 * the help's.
 */
export const REVIEW_OPTIONS: CommandOptions = {
  base: {
    type: 'string',
    value: 'ref',
    description: "The pull request's base, a branch or a commit",
    required: true
  },
  ...pipelineOptions("The pull request's head"),
  db: {
    type: 'string',
    value: 'name',
    description:
      'The database this run checks, by its name in the config; only accepted dangers naming it, or no database, apply'
  },
  comment: {
    type: 'string',
    value: 'file',
    description: "Write the pull request comment's Markdown to this file"
  },
  record: {
    type: 'string',
    value: 'file',
    description: "Write the review record's JSON to this file"
  },
  json: JSON_OPTION
};

/**
 * The options a run is given, checked: the pull request's two refs, the team's commands, the time
 * limit in milliseconds, and the files to write.
 */
export interface ReviewOptions extends PipelineOptions {
  /**
   * The database the run checks, by the config's name rule; left out for none. Whether the config
   * has it is checked by the run, which finds the config. Nothing else reads it yet (as of
   * 2026-11-23: no entry of the accepted dangers is matched to a finding).
   */
  database?: string;
  /** The file to write the pull request comment to; left out for none. */
  comment?: string;
  /** The file to write the review record to; left out for none. */
  record?: string;
}

/**
 * Checks the options of a run, every problem at once so a call is put right in one go. The shared
 * ones are checked by `pipelineOptionsOf`, `--db` must be a name by the config's rule (an empty
 * one is refused, never read as left out), and `--comment` and `--record` may not name the same
 * file. An empty text option besides `--db` reads as left out.
 *
 * @param values - The options as given.
 * @param cwd - The folder the run is in, that the two output files' paths are told apart from.
 * @returns The options checked; or each problem, in a person's words.
 */
export function optionsOf(
  values: OptionValues,
  cwd: string
): ReviewOptions | { problems: CallProblem[] } {
  // 1. The shared options, and the output files
  const checked = pipelineOptionsOf('review', REVIEW_OPTIONS, values);
  const comment = textOf(values, 'comment');
  const record = textOf(values, 'record');

  // 2. Every problem at once: the database's name by the config's rule, and the two files
  const database = typeof values.db === 'string' ? values.db : undefined;
  const rule = database === undefined ? undefined : nameProblem(database);
  const problems = [...checked.problems];
  if (database !== undefined && rule !== undefined) {
    problems.push({
      summary:
        database === ''
          ? say`${asCommand('--db')} needs a name`
          : say`${asCommand('--db')} ${asName(database)} isn't a name bfloo takes`,
      fields: [{ label: 'rule', value: [rule] }]
    });
  }
  if (
    comment !== undefined &&
    record !== undefined &&
    resolve(cwd, comment) === resolve(cwd, record)
  ) {
    problems.push({
      summary: say`${asCommand('--comment')} and ${asCommand('--record')} name the same file: the second would replace the first`
    });
  }
  if (checked.options === undefined || problems.length > 0) {
    return { problems };
  }

  // 3. The files that may be left out
  return {
    ...checked.options,
    ...(database === undefined ? {} : { database }),
    ...(comment === undefined ? {} : { comment }),
    ...(record === undefined ? {} : { record })
  };
}
