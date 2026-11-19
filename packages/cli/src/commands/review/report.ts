// What `bfloo review` shows, pure: the outcome, what was compared, the counts and each finding in
// the words of `review`, then where the files were written. The unit spec checks it whole

import { asPath, say } from '@bfloo/words';

import type { ExitCode, Line, Text } from '../../output/types.ts';
import { SEVERITIES, SHOWN_LEFT_OUT } from '../../review/constants.ts';
import {
  comparedSentence,
  failsSentence,
  findingsDocsLine,
  leftOutLines
} from '../../review/report-words.ts';
import type { ReviewRecord } from '../../review/types.ts';
import { SHOWN_FINDINGS } from './constants.ts';

/** The files a run wrote, by what they hold, as the person named them. */
export interface WrittenFiles {
  /** The pull request comment's Markdown, when `--comment` named a file. */
  comment?: string;
  /** The review record's JSON, when `--record` named a file. */
  record?: string;
}

// A name shown as it is: the terminal marks nothing in a code span, as the comment does
const asIs = (text: string): string => text;

// What the changes and findings come to, in one line: `Changes: 3. Findings: danger 1, ...`
function countsLine(record: ReviewRecord): string {
  const counts = SEVERITIES.map((severity) => `${severity} ${record.counts[severity]}`);
  return `Changes: ${record.changes.length}. Findings: ${counts.join(', ')}.`;
}

/**
 * Renders what a review found as a person reads it in a terminal: the outcome, and when it failed
 * what that means for the check, the two sides compared (the record's base is the merge base of
 * the ref it names and the head), the counts, each finding as `severity: sentence (code)` (the
 * first {@link SHOWN_FINDINGS}, the rest counted), the line that says where each is told when
 * there is any finding, the tables left out (the first {@link SHOWN_LEFT_OUT}, the rest counted),
 * and where the files were written. A record with no findings says why, in the words of the
 * comment: `No schema changes.` or `No destructive or risky steps found.`. The sentences the
 * comment shares are in `review/report-words.ts`.
 *
 * @param record - The review record.
 * @param written - The files that were written.
 * @returns The lines to print.
 */
export function renderReview(record: ReviewRecord, written: WrittenFiles): Text {
  // 1. The outcome, what it means when it failed, what was compared and the counts
  const lines: Line[] = [
    [{ text: `bfloo review: ${record.outcome}`, style: 'heading' }],
    ...(record.outcome === 'failed' ? [[failsSentence()]] : []),
    [comparedSentence(record, asIs)],
    [countsLine(record)],
    []
  ];

  // 2. The findings, or why there are none
  if (record.findings.length === 0) {
    lines.push([
      record.changes.length === 0 ? 'No schema changes.' : 'No destructive or risky steps found.'
    ]);
  }
  for (const finding of record.findings.slice(0, SHOWN_FINDINGS)) {
    lines.push([`${finding.severity}: ${finding.sentence} (${finding.code})`]);
  }
  const more = record.findings.length - SHOWN_FINDINGS;
  if (more > 0) {
    lines.push([`And ${more} more ${more === 1 ? 'finding' : 'findings'}.`]);
  }
  if (record.findings.length > 0) lines.push([findingsDocsLine()]);

  // 3. The tables left out, as the comment tells them
  lines.push(...leftOutLines(record.leftOut, SHOWN_LEFT_OUT));

  // 4. Where the files were written
  const files = [
    ...(written.comment === undefined
      ? []
      : [say`Wrote the comment to ${asPath(written.comment)}.`]),
    ...(written.record === undefined ? [] : [say`Wrote the record to ${asPath(written.record)}.`])
  ];
  return files.length === 0 ? lines : [...lines, [], ...files];
}

/**
 * The code a review ends with: `1` when the check failed (a finding of a severity that fails it),
 * else `0`.
 *
 * @param record - The review record.
 * @returns The exit code.
 */
export function exitCodeOf(record: ReviewRecord): ExitCode {
  return record.outcome === 'failed' ? 1 : 0;
}
