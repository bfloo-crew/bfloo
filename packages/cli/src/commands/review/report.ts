// What `bfloo review` shows, pure: the verdict, which way the review looked, the counts, the
// findings as a tree by table (or, with none, the changes), what to do next, and the tables left
// out and the files written, each part under the verdict as the design draws it. The unit spec
// checks it whole

import { asCommand, asPath, say } from '@bfloo/words';

import { shortCommit } from '../../lib/git.ts';
import { countsLine } from '../../output/counts.ts';
import { directionLines } from '../../output/direction.ts';
import { footerLines } from '../../output/footer.ts';
import { indented } from '../../output/layout.ts';
import { urlLink } from '../../output/links.ts';
import { nextStep } from '../../output/next-step.ts';
import { asDim } from '../../output/spans.ts';
import { tree } from '../../output/tree.ts';
import type { ExitCode, Line, Text } from '../../output/types.ts';
import { verdictLine } from '../../output/verdict.ts';
import { FINDINGS_DOCS, SHOWN_LEFT_OUT } from '../../review/constants.ts';
import { leftOutName, leftOutReason } from '../../review/report-words.ts';
import type { ReviewRecord } from '../../review/types.ts';
import { SHOWN_FINDINGS } from './constants.ts';
import { groupedTree } from './grouped-tree.ts';
import { changeEntries, findingEntries } from './tree-entries.ts';

/** The files a run wrote, by what they hold, as the person named them. */
export interface WrittenFiles {
  /** The pull request comment's Markdown, when `--comment` named a file. */
  comment?: string;
  /** The review record's JSON, when `--record` named a file. */
  record?: string;
}

// How many of a kind, in words: `2 warnings`, `1 note`
function howMany(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

// The sentence of the verdict: what blocks the pull request, or what is left to read, or why there
// is nothing to
function verdictSentence(record: ReviewRecord): string {
  // 1. A failed review: the dangers that block, in the singular or the plural of the verb
  const { danger, warning, note } = record.counts;
  if (record.outcome === 'failed') {
    return `${danger} ${danger === 1 ? 'danger blocks' : 'dangers block'} this pull request`;
  }

  // 2. A pass with findings: the kinds there are to read, only those
  if (record.findings.length > 0) {
    const kinds = [
      ...(warning > 0 ? [howMany(warning, 'warning')] : []),
      ...(note > 0 ? [howMany(note, 'note')] : [])
    ];
    return `no dangers; ${kinds.join(' and ')} to read`;
  }

  // 3. A pass with none: changes that hold nothing risky, or no changes
  return record.changes.length === 0 ? 'no schema changes' : 'no destructive or risky steps';
}

// The counts: the changes and each severity, a zero dim
function countsOf(record: ReviewRecord): Line {
  return countsLine([
    { count: record.changes.length, singular: 'change' },
    { mark: 'fail', count: record.counts.danger, singular: 'danger' },
    { mark: 'warn', count: record.counts.warning, singular: 'warning' },
    { mark: 'note', count: record.counts.note, singular: 'note' }
  ]);
}

// What the review lists under its counts: the findings by table, the first ones and how many more
// there are; with no findings, the changes the same way; with neither, nothing
function listing(record: ReviewRecord): Line[] {
  // 1. The findings, gravest first, or else the changes in the diff's order
  const findings = record.findings.length > 0;
  const entries = findings ? findingEntries(record.findings) : changeEntries(record.changes);
  if (entries.length === 0) return [];

  // 2. The first ones as a tree, and a dim line for the rest, which the record holds
  const lines = tree(groupedTree(entries.slice(0, SHOWN_FINDINGS)));
  const more = entries.length - SHOWN_FINDINGS;
  if (more > 0) {
    const noun = findings ? 'finding' : 'change';
    lines.push([asDim(`and ${more} more ${more === 1 ? noun : `${noun}s`} in the record`)]);
  }
  return lines;
}

// What to do and where each finding is told: the next step on a failed review, and a link to the
// page that tells every finding when there is any
function advice(record: ReviewRecord): Line[] {
  const dangers = record.counts.danger;
  return [
    ...(record.outcome === 'failed'
      ? [
          nextStep(
            say`fix the ${dangers === 1 ? 'danger' : 'dangers'}, or have a person accept ${dangers === 1 ? 'it' : 'them'} at deploy (${asCommand('bfloo gate --accept-danger')}).`
          )
        ]
      : []),
    ...(record.findings.length > 0
      ? [['What each finding means: ', urlLink(FINDINGS_DOCS)] satisfies Line]
      : [])
  ];
}

// The footer's facts: the tables left out, the first ones and how many more there are, then the
// files written
function footer(record: ReviewRecord, written: WrittenFiles): Line[] {
  // 1. A line for each table left out, and the rest counted
  const leftOut = record.leftOut
    .slice(0, SHOWN_LEFT_OUT)
    .map((item): Line => say`Not compared: ${asPath(leftOutName(item))} (${leftOutReason(item)})`);
  const more = record.leftOut.length - SHOWN_LEFT_OUT;
  if (more > 0) leftOut.push([`and ${more} more`]);

  // 2. Where the files were written
  const files = [
    ...(written.comment === undefined
      ? []
      : [say`Wrote the comment to ${asPath(written.comment)}.`]),
    ...(written.record === undefined ? [] : [say`Wrote the record to ${asPath(written.record)}.`])
  ];
  return footerLines([...leftOut, ...files]);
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
 * - when it failed, the next step, and when there is a finding, the link to the page that tells
 *   each;
 * - the footer, dim: the tables left out (the first {@link SHOWN_LEFT_OUT}, the rest counted), and
 *   where the files were written.
 *
 * No Markdown shows: a name is bold. The sentences the comment shares are in
 * `review/report-words.ts`; a finding's words for the tree are `findingParts`'s.
 *
 * @param record - The review record (its base is the merge base of the ref it names and the head).
 * @param written - The files that were written.
 * @param headName - The name to show for the head, which is the current branch for a head given
 * as `HEAD`; left out, the head's ref as typed.
 * @returns The lines to print.
 */
export function renderReview(
  record: ReviewRecord,
  written: WrittenFiles,
  headName: string = record.head.ref
): Text {
  // 1. The verdict, then each part that has anything to say, moved in under it
  const verdict = verdictLine(
    'review',
    record.outcome === 'failed'
      ? { label: 'failed', tone: 'red' }
      : { label: 'passed', tone: 'green' },
    [verdictSentence(record)]
  );
  const parts: Line[][] = [
    directionLines({
      from: { name: record.base.ref, commit: shortCommit(record.base.commit) },
      to: { name: headName, commit: shortCommit(record.head.commit) },
      kind: 'change',
      note: `from where ${headName} branched off ${record.base.ref}`
    }),
    [countsOf(record)],
    listing(record),
    advice(record),
    footer(record, written)
  ].filter((part) => part.length > 0);

  // 2. A blank line before each part
  return [verdict, ...parts.flatMap((part) => [[], ...part.map((line) => indented(line, 2))])];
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
