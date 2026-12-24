// The rows of a report's tree: each finding, change or difference with where it sits, its mark or
// sign and its words, in the order the terminal shows them

import { asKey, asName, asPath, type Words } from '@bfloo/words';

import { ACCEPTED_DANGERS_FILE, TYPE_AFTER_KEY, TYPE_BEFORE_KEY } from '../acceptance/constants.ts';
import type { NearMiss, RemovedMatch, SkippedMatch } from '../acceptance/match.ts';
import type { Change } from '../diff/types.ts';
import type { FindingSeverity } from '../findings/types.ts';
import type { Line, MarkName } from '../output/types.ts';
import type { Marks } from '../review/finding-marks.ts';
import { tableText } from '../review/names.ts';
import { partitionPieces, partitionsPhrase } from '../review/partition-words.ts';
import type { AcceptedWay, RecordFinding } from '../review/types.ts';
import { changeParts } from './change-parts.ts';
import { ACCEPT_DANGER_FLAG, SEVERITIES } from './constants.ts';
import { driftParts } from './drift-parts.ts';
import { findingParts } from './finding-parts.ts';
import type { TreeEntry } from './grouped-tree.ts';
import { PLAIN_MARKS } from './plain-marks.ts';
import {
  deployedNameWords,
  earlierNoteWords,
  nearMissWords,
  removedWords,
  skippedWords
} from './review-words.ts';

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
   * Whose terminal text the rows are for, which tells how a finding's `accepted` is shown: a
   * row's text ends with `(accepted, bfloo/accepted-dangers.yaml:5)` for one a new entry of the
   * file accepted, `(accepted earlier, bfloo/accepted-dangers.yaml:5)` with a note under it
   * (`earlierNoteWords`, worded by `via`) for one an earlier entry accepted, and `(accepted,
   * --accept-danger)` for one the flag did; a type change an entry matched by its final type alone
   * reads `(accepted by its final type, bfloo/accepted-dangers.yaml:2; the entry says from
   * bigint)`, with `accepted earlier by its final type` for an earlier entry (as of 2026-11-23);
   * left out: the rows say nothing of acceptance, as the pull request comment tells it in its own
   * words.
   */
  via?: 'review' | 'gate';
  /**
   * The path of the file that accepted them as a person is shown it, from where bfloo runs, which
   * the rows name; left out: the path the entry holds, from the repository's root.
   */
  file?: string;
  /**
   * The near misses of the dangers no entry accepts, by the finding's place in the list given
   * (`NearMiss.at`): the row of each that is not accepted has a note under it saying which entry
   * nearly names it; left out: none.
   */
  nearMisses?: readonly NearMiss[];
  /**
   * The commit deployed as the report names it (`commitWords`), which a gate's near miss on a name
   * says the finding's name belongs to (as of 2026-11-23); left out: every near miss is worded as
   * a review's, a typo (`via` is `review` or absent).
   */
  deployed?: string;
  /**
   * The dangers no entry accepts that an entry for another database names, on every key the run
   * compares, by the finding's place as `nearMisses` are (as of 2026-11-23): the row of each has
   * a note under it saying which entry, for which database, and which database the run is on;
   * left out: none.
   */
  skipped?: readonly SkippedMatch[];
  /**
   * The dangers no entry accepts that an entry the base branch has removed names, by the finding's
   * place as `nearMisses` are (as of 2026-12-24): the row of each has a note under it saying the
   * entry accepts nothing now; left out: none.
   */
  removed?: readonly RemovedMatch[];
  /**
   * How the names inside each row's words are shown; left out: as plain text, for the terminal
   * (the comment passes its code spans).
   */
  marks?: Marks;
  /**
   * Leave out the note that names a finding's partitions (`partitionNote`), which the comment puts
   * first under its item itself (as of 2026-12-18); left out: the note is the row's first.
   */
  withoutPartitionNote?: boolean;
}

// The words that end an accepted finding's row: that it was accepted, by what, for an entry that
// was there before, that it is earlier, and for an entry that matched a type change by its final
// type, that, with the type the entry says it went from
function acceptedSuffix(accepted: AcceptedWay, file: string | undefined): Line {
  if (accepted.by === 'flag') return [' (accepted, ', asKey(ACCEPT_DANGER_FLAG), ')'];
  const { entry, match } = accepted;
  const at = asPath(`${file ?? entry.path}:${entry.line}`);
  const when = entry.new ? 'accepted' : 'accepted earlier';
  if (match === 'final_type' && entry.from !== undefined) {
    return [
      ` (${when} by its final type, `,
      at,
      '; the entry says ',
      asKey(TYPE_BEFORE_KEY),
      ' ',
      asName(entry.from),
      ')'
    ];
  }
  return [` (${when}, `, at, ')'];
}

// The note under an accepted finding's row, if it needs one: an earlier entry's reason is to be
// checked again; none for a new entry or the flag
function acceptedNote(accepted: AcceptedWay, via: 'review' | 'gate'): Words[] {
  return accepted.by === 'file' && !accepted.entry.new ? [earlierNoteWords(via)] : [];
}

// The note under a row whose danger an entry nearly names: where the entry is, what it wrote and
// what the finding has. At the gate, a name that differs (every key but `to`; `from` is not
// compared there) is told as the name the commit deployed has, not as a typo
function nearMissNote(
  { entry, key, written, found }: NearMiss,
  file: string,
  gate: { deployed: string } | undefined
): Words {
  const at = `${file}:${entry.line}`;
  if (gate === undefined || key === TYPE_AFTER_KEY) return nearMissWords(at, written, found);
  return deployedNameWords(at, written, gate.deployed, found);
}

// The note under a row whose danger an entry for another database names, on every key the run
// compares: where the entry is, the database it is for and the one the run is on
function skippedNote(skip: SkippedMatch, file: string): Words {
  return skippedWords(`${file}:${skip.entry.line}`, skip.entryDatabase, skip.runDatabase);
}

/**
 * The note that names the partitions a finding also holds for (`Finding.partitions`): for a table
 * dropped, whose predicate counts them, their names alone; for any other finding, `also in its 3
 * partitions:` and the names. At most three are named, the rest counted. Each name is a marked
 * word, which the terminal paints as a name and the comment writes in a code span.
 *
 * @param finding - The finding.
 * @returns The note; `undefined` for a finding with no partitions.
 */
export function partitionNote(finding: RecordFinding): Words | undefined {
  // 1. A finding with no partitions has no note
  if (finding.partitions.length === 0) return undefined;

  // 2. The names, marked as names, and for any finding but a drop the count before them
  const names = partitionPieces(finding.partitions, (table) => asName(tableText(table)));
  const dropped = finding.code === 'table-dropped';
  return dropped
    ? names
    : [`also in its ${partitionsPhrase(finding.partitions.length)}: `, ...names];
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
  findings: readonly RecordFinding[],
  {
    via,
    file,
    nearMisses = [],
    deployed,
    skipped = [],
    removed = [],
    marks = PLAIN_MARKS,
    withoutPartitionNote = false
  }: FindingRows = {}
): TreeEntry[] {
  // 1. Each finding as a row, in its group; the file its notes name is the same for every row
  const groups = new Map<string, RankedGroup>();
  const where = file ?? ACCEPTED_DANGERS_FILE;
  const gate = via === 'gate' && deployed !== undefined ? { deployed } : undefined;
  findings.forEach((finding, at) => {
    const { group, object, predicate } = findingParts(finding, marks);
    const way = finding.accepted;
    const told = via === undefined || way === null ? undefined : { way, via };
    const miss = way === null ? nearMisses.find((near) => near.at === at) : undefined;
    const skip = way === null ? skipped.find((one) => one.at === at) : undefined;
    const gone = way === null ? removed.find((one) => one.at === at) : undefined;
    const partitions = withoutPartitionNote ? undefined : partitionNote(finding);
    const notes = [
      ...(partitions === undefined ? [] : [partitions]),
      ...(told === undefined ? [] : acceptedNote(told.way, told.via)),
      ...(gone === undefined ? [] : [removedWords(`${where}:${gone.entry.line}`)]),
      ...(skip === undefined ? [] : [skippedNote(skip, where)]),
      ...(miss === undefined ? [] : [nearMissNote(miss, where, gate)])
    ];
    const entry: TreeEntry = {
      group,
      object,
      mark: MARK_OF[finding.severity],
      text: told === undefined ? [predicate] : [predicate, ...acceptedSuffix(told.way, file)],
      code: finding.code,
      finding,
      ...(notes.length === 0 ? {} : { after: notes })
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
 * @param drift - The drift of a gate record, from what the deployed commit makes to the
 * target.
 * @param target - What the target is called: the environment's name.
 * @returns The rows.
 */
export function driftEntries(drift: readonly Change[], target: string): TreeEntry[] {
  return drift.map((change) => {
    const { group, object, text } = driftParts(change, target);
    return { group, object, mark: 'fail', text: [text] };
  });
}
