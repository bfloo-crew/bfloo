// What `bfloo review` shows, pure: the verdict, which way the review looked, the counts, the
// findings as a tree by table (or, with none, the changes), what to do next, and the tables left
// out and the files written, each part under the verdict as the design draws it. The pieces it
// shares with `bfloo gate` are in `report/`. The unit spec checks it whole

import type { Label } from '@bfloo/terminal';
import { asPath, say } from '@bfloo/words';

import { shortCommit } from '../../lib/git.ts';
import { directionLines } from '../../output/direction.ts';
import { nextStep } from '../../output/next-step.ts';
import type { ExitCode, Line, Text } from '../../output/types.ts';
import { verdictLine } from '../../output/verdict.ts';
import { type Accepting, entryBlock, NO_ACCEPTING } from '../../report/accepting.ts';
import { assembled } from '../../report/assemble.ts';
import { SHOWN_FINDINGS } from '../../report/constants.ts';
import { recordCounts } from '../../report/counts.ts';
import { findingsLink } from '../../report/findings-link.ts';
import { reportFooter } from '../../report/footer.ts';
import { listed } from '../../report/listing.ts';
import { branchNote, nextWords, verdictSentence } from '../../report/review-words.ts';
import { changeEntries, findingEntries } from '../../report/tree-entries.ts';
import type { ReviewRecord } from '../../review/types.ts';

/** The files a run wrote, by what they hold, as the person named them. */
export interface WrittenFiles {
  /** The pull request comment's Markdown, when `--comment` named a file. */
  comment?: string;
  /** The review record's JSON, when `--record` named a file. */
  record?: string;
}

// What the review lists under its counts: the findings by table, the first ones and how many more
// there are; with no findings, the changes the same way; with neither, nothing. A danger the file
// accepts says so and where (an earlier entry's with a note), and one it nearly names has a note
// under its row
function listing(record: ReviewRecord, accepting: Accepting): Line[] {
  const findings = record.findings.length > 0;
  return findings
    ? listed(
        findingEntries(record.findings, {
          via: 'review',
          file: accepting.file,
          nearMisses: accepting.nearMisses
        }),
        SHOWN_FINDINGS,
        'finding'
      )
    : listed(changeEntries(record.changes), SHOWN_FINDINGS, 'change');
}

// What to do and where each finding is told: the next step on a failed review, with the entries
// to paste under it, and a link to the page that tells every finding when there is any
function advice(record: ReviewRecord, accepting: Accepting): Line[] {
  const next = nextWords(record, accepting.file, accepting.entries.length > 0);
  return [
    ...(next === undefined ? [] : [nextStep(next), ...entryBlock(accepting.entries)]),
    ...(record.findings.length > 0 ? [findingsLink()] : [])
  ];
}

// The verdict's label: failed in red, passed in green, and passed in yellow when dangers were
// accepted, as it is a pass someone should know the cost of
function verdictLabel(record: ReviewRecord): Label {
  if (record.outcome === 'failed') return { label: 'failed', tone: 'red' };
  return { label: 'passed', tone: record.counts.accepted > 0 ? 'yellow' : 'green' };
}

// The footer's facts: the tables left out, then the files written
function footer(record: ReviewRecord, written: WrittenFiles): Line[] {
  const files = [
    ...(written.comment === undefined
      ? []
      : [say`Wrote the comment to ${asPath(written.comment)}.`]),
    ...(written.record === undefined ? [] : [say`Wrote the record to ${asPath(written.record)}.`])
  ];
  return reportFooter(record.leftOut, files);
}

/**
 * Renders what a review found as a person reads it, on a terminal or in a pipe: the verdict line
 * (`bfloo review`, `failed` or `passed`, and one sentence), under it, each part moved in two
 * spaces and set apart by a blank line:
 *
 * - the direction: the base's name and the merge base's commit, an arrow, the head's name and
 *   commit, and a dim line saying the head branched off the base;
 * - the counts: the changes and each severity, a zero dim;
 * - the findings as a tree by table, the tables holding a danger first, then a warning, then only
 *   notes, and within a table the gravest first (the first {@link SHOWN_FINDINGS}, the rest
 *   counted); with no findings, the changes as a tree by table, each with a sign;
 * - a danger the project's file accepts ends its row with `(accepted, <file>:<line>)`, or
 *   `(accepted earlier, <file>:<line>)` with a note under its row when the base's file already
 *   held the entry (as of 2026-11-23), and one it nearly names has a note under its row saying
 *   which entry and what to change;
 * - when it failed, the next step, saying to fix the dangers or accept them in the file, with the
 *   entries to paste under it, and when there is a finding, the link to the page that tells each;
 * - the footer, dim: the tables left out (the first `SHOWN_LEFT_OUT`, the rest counted), and
 *   where the files were written.
 *
 * A review that passed by accepting dangers is a yellow `passed`, as a pass someone should know
 * the cost of; one that failed is red, whatever else was accepted.
 *
 * No Markdown shows: a name is bold. The words the pull request comment shares (the verdict's
 * sentence, the next step, the note under the direction) are in `report/review-words.ts`; a
 * finding's words for the tree are `findingParts`'s.
 *
 * @param record - The review record (its base is the merge base of the ref it names and the head).
 * @param written - The files that were written.
 * @param headName - The name to show for the head, which is the current branch for a head given
 * as `HEAD`; left out, the head's ref as typed.
 * @param accepting - Where the accepted dangers' file is as a person is shown it, the entries to
 * paste and the near misses ({@link Accepting}); left out: the usual file and nothing more.
 * @returns The lines to print.
 */
export function renderReview(
  record: ReviewRecord,
  written: WrittenFiles,
  headName: string = record.head.ref,
  accepting: Accepting = NO_ACCEPTING
): Text {
  // 1. The verdict: red when it failed, yellow when it passed by accepting dangers, else green
  const verdict = verdictLine(
    'review',
    verdictLabel(record),
    verdictSentence(record, accepting.file)
  );

  // 2. Each part that has anything to say, under it
  return assembled(verdict, [
    directionLines({
      from: { name: record.base.ref, commit: shortCommit(record.base.commit) },
      to: { name: headName, commit: shortCommit(record.head.commit) },
      kind: 'change',
      note: branchNote(headName, record.base.ref)
    }),
    [recordCounts(record)],
    listing(record, accepting),
    advice(record, accepting),
    footer(record, written)
  ]);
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
