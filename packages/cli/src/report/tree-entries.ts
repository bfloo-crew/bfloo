// The rows of a report's tree: each finding, change or difference with where it sits, its mark or
// sign and its words, in the order the terminal shows them

import { asKey, asName, asPath } from '@bfloo/words';

import { ACCEPTED_DANGERS_FILE } from '../acceptance/constants.ts';
import type { NearMiss } from '../acceptance/match.ts';
import type { Change } from '../diff/types.ts';
import type { Finding, FindingSeverity } from '../findings/types.ts';
import type { Line, MarkName } from '../output/types.ts';
import { acceptedFinding, isSameFinding } from '../review/accepted.ts';
import { changeParts } from '../review/change-parts.ts';
import { SEVERITIES } from '../review/constants.ts';
import { driftParts } from '../review/drift-parts.ts';
import { type Marks, PLAIN_MARKS } from '../review/finding-marks.ts';
import { findingParts } from '../review/finding-parts.ts';
import type { AcceptedFinding } from '../review/types.ts';
import { ACCEPT_DANGER_FLAG } from './constants.ts';
import type { TreeEntry } from './grouped-tree.ts';

// The mark of each severity: a danger fails, a warning warns, a note is information
const MARK_OF: Record<FindingSeverity, MarkName> = {
  danger: 'fail',
  warning: 'warn',
  note: 'note'
};

// How grave a severity is: its place in `SEVERITIES`, the gravest first
function rankOf(severity: FindingSeverity): number {
  return SEVERITIES.indexOf(severity);
}

// A finding as a row with the place it sits and its rank
interface RankedEntry {
  entry: TreeEntry;
  rank: number;
  at: number;
}

// A group of rows: where it first appeared, and its gravest row's rank
interface RankedGroup {
  rows: RankedEntry[];
  rank: number;
  at: number;
}

/** What {@link findingEntries} tells of the findings beside their words. */
export interface FindingRows {
  /**
   * The findings that were accepted, with how (a record's `accepted`): a row's text ends with
   * `(accepted, bfloo/accepted-dangers.yaml:5)` for one the file accepted, `(accepted,
   * --accept-danger)` for one the flag did; left out: none.
   */
  accepted?: readonly AcceptedFinding[];
  /**
   * The path of the file that accepted them as a person is shown it, from where bfloo runs, which
   * the rows name; left out: the path the entry holds, from the repository's root.
   */
  file?: string;
  /**
   * The near misses of the dangers no entry accepts: the row of each that is not accepted has a
   * note under it saying which entry nearly names it; left out: none.
   */
  nearMisses?: readonly NearMiss[];
  /**
   * How the names inside each row's words are shown; left out: as plain text, for the terminal
   * (the comment passes its code spans).
   */
  marks?: Marks;
}

// The words that end an accepted finding's row: that it was accepted, and how
function acceptedWords(accepted: AcceptedFinding, file: string | undefined): Line {
  return accepted.by === 'file'
    ? [' (accepted, ', asPath(`${file ?? accepted.entry.path}:${accepted.entry.line}`), ')']
    : [' (accepted, ', asKey(ACCEPT_DANGER_FLAG), ')'];
}

// The note under a row whose danger an entry nearly names: where the entry is, what it wrote and
// what the finding has
function nearMissNote({ entry, written, found }: NearMiss, file: string): Line {
  return [
    asPath(`${file}:${entry.line}`),
    ' names ',
    asName(written),
    ': did you mean ',
    asName(found),
    '?'
  ];
}

/**
 * The rows of the findings, in the order the terminal shows them: grouped by table (an enum
 * type's findings under the type), the tables holding a danger first, then a warning, then those
 * with only notes, and within a table the gravest first; ties keep the diff's order, which is the
 * findings' own.
 *
 * @param findings - The findings of a record, in the diff's order.
 * @param rows - What is told of them besides their words ({@link FindingRows}); left out: nothing.
 * @returns The rows, each group's rows together.
 */
export function findingEntries(
  findings: readonly Finding[],
  { accepted = [], file, nearMisses = [], marks = PLAIN_MARKS }: FindingRows = {}
): TreeEntry[] {
  // 1. Each finding as a row, in its group
  const groups = new Map<string, RankedGroup>();
  findings.forEach((finding, at) => {
    const { group, object, predicate } = findingParts(finding, marks);
    const way = acceptedFinding(accepted, finding);
    const miss =
      way === undefined
        ? nearMisses.find((near) => isSameFinding(near.finding, finding))
        : undefined;
    const entry: TreeEntry = {
      group,
      object,
      mark: MARK_OF[finding.severity],
      text: way === undefined ? [predicate] : [predicate, ...acceptedWords(way, file)],
      code: finding.code,
      ...(miss === undefined ? {} : { after: [nearMissNote(miss, file ?? ACCEPTED_DANGERS_FILE)] })
    };
    const ranked: RankedEntry = { entry, rank: rankOf(finding.severity), at };
    const key = `${group.kind}:${group.name}`;
    const known = groups.get(key);
    if (known === undefined) {
      groups.set(key, { rows: [ranked], rank: ranked.rank, at });
    } else {
      known.rows.push(ranked);
      known.rank = Math.min(known.rank, ranked.rank);
    }
  });

  // 2. The groups with the gravest first, and the rows in each the same way; the sort is stable,
  // so what is equally grave stays in the diff's order
  return [...groups.values()]
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .flatMap(({ rows }) =>
      [...rows].sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ entry }) => entry)
    );
}

/**
 * The rows of the changes, in the diff's order, each with its sign and a few words.
 *
 * @param changes - The changes of a record.
 * @param marks - How the names inside each row's words are shown; left out: as plain text, for the
 * terminal (the comment passes its code spans).
 * @returns The rows.
 */
export function changeEntries(changes: readonly Change[], marks: Marks = PLAIN_MARKS): TreeEntry[] {
  return changes.map((change) => {
    const { group, object, sign, text } = changeParts(change, marks);
    return { group, object, sign, text: [text] };
  });
}

/**
 * The rows of the gate's drift, in the diff's order, each with the mark of a failure and words
 * saying which side has what.
 *
 * @param drift - The drift of a gate record, from what the base makes to the target.
 * @param target - What the target is called: the environment's name.
 * @returns The rows.
 */
export function driftEntries(drift: readonly Change[], target: string): TreeEntry[] {
  return drift.map((change) => {
    const { group, object, text } = driftParts(change, target);
    return { group, object, mark: 'fail', text: [text] };
  });
}
