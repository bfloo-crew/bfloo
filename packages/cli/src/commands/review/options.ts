// The options of `bfloo review` checked, pure: the options it shares with `bfloo gate`
// (`pipelineOptionsOf`), and the two output files told apart. The run (`command.ts`) is given the
// result

import { resolve } from 'node:path';

import { asKey, say, type Words } from '../../lib/utils/words.ts';
import { type PipelineOptions, pipelineOptionsOf, textOf } from '../../pipeline/options.ts';
import type { OptionValues } from '../../program/types.ts';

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
): ReviewOptions | { problems: Words[] } {
  // 1. The shared options, and the output files
  const checked = pipelineOptionsOf(
    values,
    say`${asKey('--base')} is needed: the pull request's base, a branch or a commit.`
  );
  const comment = textOf(values, 'comment');
  const record = textOf(values, 'record');

  // 2. Every problem at once
  const problems = [...checked.problems];
  if (
    comment !== undefined &&
    record !== undefined &&
    resolve(cwd, comment) === resolve(cwd, record)
  ) {
    problems.push(
      say`${asKey('--comment')} and ${asKey('--record')} name the same file: the second would replace the first.`
    );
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
