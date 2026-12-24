// What `bfloo review` shows, pure: the verdict, which way the review looked, the counts, the
// findings as a tree by table (or, with none, the changes), what to do next, and the tables left
// out and the files written, each part under the verdict as the design draws it. The pieces it
// shares with `bfloo gate` are in `report/`. The unit spec checks it whole

import type { Label } from '@bfloo/terminal';
import { asPath, say } from '@bfloo/words';

import { type Accepting, NO_ACCEPTING } from '../../acceptance/accepting.ts';
import { directionLines } from '../../output/direction.ts';
import type { ExitCode, Line, Text } from '../../output/types.ts';
import { verdictLine } from '../../output/verdict.ts';
import { acceptingAdvice, uncommittedNote } from '../../report/accepting.ts';
import { assembled, type FlushLine } from '../../report/assemble.ts';
import { schemaTypoLines } from '../../report/config-notes.ts';
import { SHOWN_FINDINGS } from '../../report/constants.ts';
import { recordCounts } from '../../report/counts.ts';
import { emptyBaseLines } from '../../report/empty-base.ts';
import { findingsLink } from '../../report/findings-link.ts';
import { type FooterNotes, reportFooter } from '../../report/footer.ts';
import { listed } from '../../report/listing.ts';
import { mergedMigrationsClause, mergedMigrationsLines } from '../../report/merged-migrations.ts';
import { placeOf } from '../../report/place.ts';
import { reviewReferencesLines } from '../../report/references-lines.ts';
import { branchNote, verdictSentence } from '../../report/review-words.ts';
import { schemasLines } from '../../report/schemas-block.ts';
import { changeEntries, findingEntries } from '../../report/tree-entries.ts';
import type { ReviewRecord } from '../../review/types.ts';

/** The files a run wrote, by what they hold, as the person named them. */
export interface WrittenFiles {
  /** The pull request comment's Markdown, when `--comment` named a file. */
  comment?: string;
  /** The comment's whole text, when `--summary` named a file (as of 2026-11-30). */
  summary?: string;
  /** The review record's JSON, when `--record` named a file. */
  record?: string;
}

// What the review lists under its counts: the findings by table, the first ones and how many more
// there are; with no findings, the changes the same way; with neither, nothing. A danger the file
// accepts says so and where (an earlier entry's with a note), and one it nearly names has a note
// under its row. When the run writes the record, the line for the rest says it holds them
// (as of 2026-12-23)
function listing(record: ReviewRecord, accepting: Accepting, recorded: boolean): Line[] {
  const findings = record.findings.length > 0;
  return findings
    ? listed(
        findingEntries(record.findings, {
          via: 'review',
          file: accepting.file,
          nearMisses: accepting.nearMisses,
          skipped: accepting.skipped,
          removed: accepting.removed
        }),
        SHOWN_FINDINGS,
        'finding',
        recorded
      )
    : listed(changeEntries(record.changes), SHOWN_FINDINGS, 'change', recorded);
}

// What to do and where each finding is told: on a failed review the next step, the entries to
// paste under it and the link to how to accept a danger (`acceptingAdvice`), and a link to the
// page that tells every finding when there is any
function advice(record: ReviewRecord, accepting: Accepting): (Line | FlushLine)[] {
  const refused = record.counts.danger - record.counts.accepted;
  return [
    ...(record.outcome === 'failed'
      ? acceptingAdvice('review', refused, accepting, record.bflooVersion)
      : []),
    ...(record.findings.length > 0 ? [findingsLink(record.bflooVersion)] : [])
  ];
}

// The verdict: failed in red, with what blocks; passed in green; and passed in yellow when dangers
// were accepted, or a merged migration was removed or edited, which the sentence then ends with
// (as of 2026-12-23), as it is a pass someone should know the cost of
function verdict(record: ReviewRecord): Line {
  // 1. A failure says what blocks, and nothing else
  const sentence = verdictSentence(record);
  if (record.outcome === 'failed') {
    return verdictLine('review', { label: 'failed', tone: 'red' }, sentence);
  }

  // 2. A pass, and what there is to know of it
  const merged = mergedMigrationsClause(record.run);
  const label: Label = {
    label: 'passed',
    tone: record.counts.accepted > 0 || merged !== '' ? 'yellow' : 'green'
  };
  return verdictLine('review', label, merged === '' ? sentence : [...sentence, merged]);
}

// The footer's facts, in its order: the warning of git submodules when there are any, the
// PostgreSQL it ran on and where its major came from, the references not checked (the ones the
// change adds, the rest counted), the tables left out, what was checked, then the files written
function footer(record: ReviewRecord, written: WrittenFiles, notes: FooterNotes): Line[] {
  const files = [
    ...(written.comment === undefined
      ? []
      : [say`Wrote the comment to ${asPath(written.comment)}.`]),
    ...(written.summary === undefined
      ? []
      : [say`Wrote the summary to ${asPath(written.summary)}.`]),
    ...(written.record === undefined ? [] : [say`Wrote the record to ${asPath(written.record)}.`])
  ];
  return reportFooter(
    record.leftOut,
    files,
    record.engineVersion,
    record.submodules,
    reviewReferencesLines(record.references),
    record.bflooVersion,
    notes
  );
}

/**
 * Renders what a review found as a person reads it, on a terminal or in a pipe: the verdict line
 * (`bfloo review`, `failed` or `passed`, and one sentence), under it, each part moved in two
 * spaces and set apart by a blank line:
 *
 * - the direction: the base's name and the merge base's commit, an arrow, the head's name and
 *   commit, and a dim line saying the head branched off the base;
 * - when the base has no migrations yet and was taken as an empty database, a note line
 *   (`emptyBaseLines`, as of 2026-12-23): `• main has no migrations yet: compared with an empty
 *   database`, outside the counts;
 * - the Schemas block (`schemasLines`, as of 2026-11-28): the schemas compared, in the config's
 *   order, and the ones not compared, dim, in byte order, each list whole; a listed schema that is
 *   in no database is marked on its row and has a line of its own under the block
 *   (`schemaTypoLines`), outside the counts;
 * - the merged migrations the head removed or edited, a warning for each of the two with their
 *   files and what to do (`mergedMigrationsLines`, as of 2026-12-23), outside the counts;
 * - the counts: the changes and each severity, a zero dim;
 * - the findings as a tree by table, the tables holding a danger first, then a warning, then only
 *   notes, and within a table the gravest first (the first {@link SHOWN_FINDINGS}, the rest
 *   counted: `and 2 more findings: --record <file> writes them all`, or, when the run writes the
 *   record, `and 2 more findings: the record holds them all`, as of 2026-12-23); with no findings,
 *   the changes as a tree by table, each with a sign, cut and counted the same way;
 * - a danger the project's file accepts ends its row with `(accepted, <file>:<line>)`, or
 *   `(accepted earlier, <file>:<line>)` with a note under its row when the base's file already
 *   held the entry (as of 2026-11-23), and one it nearly names has a note under its row saying
 *   which entry and what to change;
 * - a danger no entry accepts that an entry for another database names exactly has a note under
 *   its row saying which entry, for which database, and that the run named no database or checks
 *   another (as of 2026-11-23);
 * - when the head is the commit checked out and the file in the working folder differs from the
 *   commit's, a note line above the next step, or the link, saying the review reads the commit
 *   (as of 2026-11-23);
 * - when it failed, the next step, saying to fix the dangers or accept them: add the entries to the
 *   file, or, when the head commit has none, create it with these lines (as of 2026-11-24); then,
 *   after a blank line, between two dim rules, the entries exactly as the file holds them (two
 *   spaces in, no bars, never wrapped, and `dangers:` first at column 0 for a new file), a blank
 *   line, the link to how to accept a danger, and when there is a finding, the link to the page
 *   that tells each. A review never names `--accept-danger`;
 * - the footer, dim, in groups a blank line apart with no title over any (as of 2026-11-28): for a
 *   repository with git submodules, once, the warning `⚠ this repository has git submodules; the
 *   replay does not check them out, so migrations inside one are not run` (as of 2026-11-23),
 *   and which PostgreSQL the replay ran on (`Replayed on PostgreSQL 16.11.`); the references not
 *   checked, a heading with the counts (`reviewReferencesLines`: the ones the change adds, drawn
 *   as a tree for each schema they point into outside the dim, and how many more are
 *   unchanged); the tables left out (the first `SHOWN_LEFT_OUT`, the rest counted); what was
 *   checked and what was not (`checkedWords` and `notCheckedWords`: the words of the snapshot's two
 *   lists, as of 2026-12-04; the second names four kinds, counts the other 25 and ends with the
 *   link to the manual's list of them all, as of 2026-12-23); and where the files were written.
 *
 * A review that passed by accepting dangers is a yellow `passed`, as a pass someone should know
 * the cost of, and so is one of a merged migration removed or edited, whose sentence ends with how
 * many (`mergedMigrationsClause`); one that failed is red, whatever else was accepted.
 *
 * No Markdown shows: a name is bold. The words of the verdict's sentence, the next step and the
 * note under the direction are in `report/review-words.ts`; a finding's words for the tree are
 * `findingParts`'s.
 *
 * @param record - The review record (its base is the merge base of the ref it names and the head).
 * @param written - The files that were written.
 * @param headName - The name to show for the head, which is the current branch for a head given
 * as `HEAD`; left out, the head's ref as typed.
 * @param accepting - What is told of the accepted dangers, see {@link Accepting}; left out: the
 * usual file and nothing more.
 * @param notes - What the run adds to the footer beyond the record (as of 2026-11-25): where the
 * PostgreSQL major came from when the option, the config or the database given chose it,
 * `(--engine-version)`, `(bfloo/config.yaml)` or `(BFLOO_REPLAY_DATABASE_URL)`, after the
 * version; left out: none.
 * @returns The lines to print.
 */
export function renderReview(
  record: ReviewRecord,
  written: WrittenFiles,
  headName: string = record.head.ref,
  accepting: Accepting = NO_ACCEPTING,
  notes: FooterNotes = {}
): Text {
  // The verdict, then each part that has anything to say, under it
  const base = placeOf(record.base.ref, record.base.commit);
  return assembled(verdict(record), [
    directionLines({
      from: base,
      to: placeOf(headName, record.head.commit),
      kind: 'change',
      note: branchNote(headName, record.base.ref)
    }),
    emptyBaseLines(record.run, base.name),
    schemasLines(record.schemas),
    schemaTypoLines(record.schemas.notFound, record.bflooVersion),
    mergedMigrationsLines(record.run, base.name, 'review'),
    [recordCounts(record)],
    listing(record, accepting, written.record !== undefined),
    uncommittedNote(accepting, 'review', headName, record.head.commit),
    advice(record, accepting),
    footer(record, written, notes)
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
