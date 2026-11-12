// What `bfloo review` shows, pure: the outcome, what was compared, the counts and each finding in
// the words of `review`, then where the files were written; and what it says of a run that could
// not review. The unit spec checks both whole

import { asPath, plain, say, type Words } from '../../lib/utils/words.ts';
import { type JsonProblem, problemsJson } from '../../output/json.ts';
import type { ExitCode, Line, Outcome, Span, Text } from '../../output/types.ts';
import type { Format } from '../../program/types.ts';
import { SEVERITIES } from '../../review/constants.ts';
import { findingSentence } from '../../review/finding-words.ts';
import type { ReviewRecord, ReviewRevision } from '../../review/types.ts';
import { SHOWN_FINDINGS } from './constants.ts';

/** The files a run wrote, by what they hold, as the person named them. */
export interface WrittenFiles {
  /** The pull request comment's Markdown, when `--comment` named a file. */
  comment?: string;
  /** The review record's JSON, when `--record` named a file. */
  record?: string;
}

// The head of the pull request as a person reads it: its ref and the first seven characters of its
// commit
function revisionText(revision: ReviewRevision): string {
  return `${revision.ref} (${revision.commit.slice(0, 7)})`;
}

// The base as a person reads it: the first seven characters of the merge base's commit, then the
// ref it was found from, as the review starts where the head branched off the base
function baseText(revision: ReviewRevision): string {
  return `${revision.commit.slice(0, 7)} (merge base of ${revision.ref})`;
}

// What the changes and findings come to, in one line: `Changes: 3. Findings: danger 1, ...`
function countsLine(record: ReviewRecord): string {
  const counts = SEVERITIES.map((severity) => `${severity} ${record.counts[severity]}`);
  return `Changes: ${record.changes.length}. Findings: ${counts.join(', ')}.`;
}

/**
 * Renders what a review found as a person reads it in a terminal: the outcome, the two sides
 * compared (the record's base is the merge base of the ref it names and the head), the counts, each finding as `severity: sentence` (the first {@link SHOWN_FINDINGS},
 * the rest counted), and where the files were written. A record with no findings says why, in the
 * words of the comment: `No schema changes.` or `No destructive or risky steps found.`.
 *
 * @param record - The review record.
 * @param written - The files that were written.
 * @returns The lines to print.
 */
export function renderReview(record: ReviewRecord, written: WrittenFiles): Text {
  // 1. The outcome, what was compared and the counts
  const lines: Line[] = [
    [{ text: `bfloo review: ${record.outcome}`, style: 'heading' }],
    [`Compared ${baseText(record.base)} with ${revisionText(record.head)}.`],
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
    lines.push([`${finding.severity}: ${findingSentence(finding)}`]);
  }
  const more = record.findings.length - SHOWN_FINDINGS;
  if (more > 0) {
    lines.push([`And ${more} more ${more === 1 ? 'finding' : 'findings'}.`]);
  }

  // 3. Where the files were written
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

// A sentence as the lines it holds: a line break inside plain text starts a line, as a command's
// output does, and the marked words stay as they are
function linesOf(words: Words): Line[] {
  // 1. Each word added to the line being built; plain text split at its breaks
  const lines: Line[] = [];
  let current: Span[] = [];
  for (const word of words) {
    if (typeof word !== 'string') {
      current.push(word);
      continue;
    }
    word.split('\n').forEach((part, index) => {
      // A break before the part ends the line before it
      if (index > 0) {
        lines.push(current);
        current = [];
      }
      if (part !== '') current.push(part);
    });
  }

  // 2. The last line
  lines.push(current);
  return lines;
}

/**
 * Says that the review could not be made, in the form asked for: on stderr as text, one line per
 * problem (a problem that holds line breaks, such as the end of a failed command's output, one
 * line for each), or on stdout as a `--json` document's `problems`, one per problem. A review that
 * could not be made writes no file; only `write_failed` comes after a review that was made, and
 * after the files that could be written were.
 *
 * @param kind - What kind of problem it is, as a script can branch on.
 * @param problems - What is wrong and what to do about it, each in a person's words.
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @param exitCode - `2` for a call that was wrong, `1` for a run that fell short.
 * @returns What the command ends with.
 */
export function refusal(
  kind: JsonProblem['kind'],
  problems: readonly Words[],
  format: Format,
  exitCode: 1 | 2
): Outcome {
  // Said in the form asked for
  if (format === 'json') {
    return {
      exitCode,
      stdout: problemsJson(problems.map((words) => ({ kind, message: plain(words) }))),
      stderr: []
    };
  }
  return { exitCode, stdout: [], stderr: problems.flatMap(linesOf) };
}
