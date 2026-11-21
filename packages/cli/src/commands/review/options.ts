// The options of `bfloo review` checked, pure: the options it shares with `bfloo gate`
// (`pipelineOptionsOf`), and the two output files told apart. The run (`command.ts`) is given the
// result

import { resolve } from 'node:path';

import { asCommand, say } from '@bfloo/words';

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
 * shares with `bfloo gate` (`pipelineOptions`), the two files it writes and `--json`. Which are
 * needed is read from here, so the words an error says of an option are the help's.
 */
export const REVIEW_OPTIONS: CommandOptions = {
  base: {
    type: 'string',
    value: 'ref',
    description:
      "The pull request's base, a branch or a commit; the review starts where the head branched off it",
    required: true
  },
  ...pipelineOptions("The pull request's head"),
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
  /** The file to write the pull request comment to; left out for none. */
  comment?: string;
  /** The file to write the review record to; left out for none. */
  record?: string;
}

/**
 * Checks the options of a run, every problem at once so a call is put right in one go. The shared
 * ones are checked by `pipelineOptionsOf`, and `--comment` and `--record` may not name the same
 * file. An empty text option reads as left out.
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

  // 2. Every problem at once
  const problems = [...checked.problems];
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
    ...(comment === undefined ? {} : { comment }),
    ...(record === undefined ? {} : { record })
  };
}
