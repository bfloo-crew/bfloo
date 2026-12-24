// What `bfloo review` does with a run that could not be made once it has resolved the two commits
// (as of 2026-11-30): the "could not run" comment written to the files `--comment` and `--summary`
// name, and the run's own ending, said as ever, with a file that could not be written said after it

import type { Outcome } from '../../output/types.ts';
import type { Refused } from '../../pipeline/types.ts';
import { writeOutput } from '../../pipeline/write.ts';
import { notRunComment } from '../../report/comment-not-run.ts';
import { VERSION } from '../../version/version.ts';
import type { ReviewOptions } from './options.ts';

/**
 * Ends a run that could not be made, once the two commits are resolved, and says so in the files
 * asked for: the comment of a review that could not run (`notRunComment`) is written to
 * `--comment` and, the same text, to `--summary`. The record is never written for such a run. The
 * run ends as `refusal` ends it, exit code 4; a file that could not be written is said too, after
 * the problem (`Refused.withUnwritten`).
 *
 * @param input - What the run has.
 * @param input.refused - The run's ending and the problem it could not be made for.
 * @param input.options - The checked options: the two files, and the branches' names, the
 * repository's address and the database the comment's compared line shows.
 * @param input.root - The repository's root.
 * @param input.cwd - The folder the run is in, that a relative path is taken from.
 * @param input.folder - The project's folder from the repository's root, which the compared line
 * shows too; empty for the root.
 * @param input.commits - The two commits as full hashes: the merge base the replay starts from, and
 * the head.
 * @returns What the run ends with.
 */
export function notRunOutcome(input: {
  refused: Refused;
  options: Pick<
    ReviewOptions,
    'comment' | 'summary' | 'headBranch' | 'baseBranch' | 'repositoryUrl' | 'database'
  >;
  root: string;
  cwd: string;
  folder: string;
  commits: { base: string; head: string };
}): Outcome {
  // 1. The files asked for; a run asked for none says only what the run says
  const { refused, options } = input;
  const files = [options.comment, options.summary].filter((path) => path !== undefined);
  if (files.length === 0) return refused.outcome;

  // 2. The comment, written to each file, the same text for the summary
  const text = notRunComment(
    refused.problem,
    input.commits,
    {
      ...(options.headBranch === undefined ? {} : { headBranch: options.headBranch }),
      ...(options.baseBranch === undefined ? {} : { baseBranch: options.baseBranch }),
      ...(options.repositoryUrl === undefined ? {} : { repositoryUrl: options.repositoryUrl })
    },
    VERSION,
    { database: options.database ?? null, folder: input.folder }
  );
  const unwritten = files.flatMap((path) => {
    const failed = writeOutput(input, path, text);
    return failed === undefined ? [] : [failed];
  });

  // 3. The run's ending, with the files that could not be written said after the problem
  return unwritten.length === 0 ? refused.outcome : refused.withUnwritten(unwritten);
}
