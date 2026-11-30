// The words that close a list of the pull request comment that was cut to fit GitHub's limit (as of
// 2026-11-30): how many are left out and where they are, the run's job summary, which holds the
// whole text, a link to the run when its address is known

import { JOB_SUMMARY_WORDS, REPOSITORY_URL } from './constants.ts';

/**
 * Says where the whole text is: the words `this run's job summary`, a link to the run when the
 * run's address is given and has the shape the comment links from (`REPOSITORY_URL`), else plain.
 *
 * @param runUrl - The run's address, such as `https://github.com/owner/repo/actions/runs/1`; left
 * out: plain words.
 * @returns The words, Markdown.
 */
export function jobSummaryMarkdown(runUrl?: string): string {
  return runUrl !== undefined && REPOSITORY_URL.test(runUrl)
    ? `[${JOB_SUMMARY_WORDS}](${runUrl})`
    : JOB_SUMMARY_WORDS;
}

/**
 * The line that stands for the items a cut list leaves out: it counts them and says where the
 * whole text is.
 *
 * @param count - How many items were left out.
 * @param runUrl - The run's address (`jobSummaryMarkdown`); left out: plain words.
 * @param inSummary - Whether the text is the job summary's own, which is the fullest text there is,
 * so the line only counts and says no more of where it is (as of 2026-11-30); left out: the
 * comment's line, which says where.
 * @returns The line, a bullet of a list: `- and 3 more, in this run's job summary`, or, in the
 * summary, `- and 3 more`.
 */
export function moreLine(count: number, runUrl?: string, inSummary: boolean = false): string {
  return inSummary
    ? `- and ${count} more`
    : `- and ${count} more, in ${jobSummaryMarkdown(runUrl)}`;
}
