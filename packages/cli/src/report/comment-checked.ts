// The last dropdown of the pull request comment, "What was checked" (as of 2026-11-30): a small
// title for each part with its count first and one name a line under it (the schemas compared, not
// found and not compared, the references and the tables not compared, what was checked and what
// was not) and how the review was run. Its closed line says how many of the database's schemas were
// compared and on which PostgreSQL

import { inlineCode } from '../review/inline-code.ts';
import { tableCode } from '../review/names.ts';
import type { ReviewRecord } from '../review/types.ts';
import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import type { SnapshotLeftOut, SnapshotScopeItem } from '../snapshot/types.ts';
import { foldLines, htmlText } from './comment-fold.ts';
import { moreLine } from './comment-more.ts';
import { type CommentPlace, notCheckedAnchor } from './comment-place.ts';
import { runLines, type RunWords } from './comment-run.ts';
import { wordFor } from './plural.ts';

// What the lines say of a repository that has git submodules, the last line of what was not checked
const SUBMODULES_LINE =
  'migrations inside a git submodule: the replay does not check submodules out';

/** How many names of each cut list "What was checked" shows. */
export interface CheckedShown {
  /** How many of the schemas not compared. */
  schemas: number;
  /** How many of the tables not compared. */
  tables: number;
}

// A title of a part, a level-4 heading with a blank line after it
function titled(title: string, lines: readonly string[]): string[] {
  return [`#### ${title}`, '', ...lines, ''];
}

// The title "Not checked" with the anchor the sentence of a pass with no change links to, on a line
// of its own with a blank line after it, so Markdown still reads the heading
function notCheckedTitled(lines: readonly string[], place: CommentPlace): string[] {
  return [`<a name="${notCheckedAnchor(place)}"></a>`, '', ...titled('Not checked', lines)];
}

// A count with its noun: `1 schema`, `5 schemas`
function counted(count: number, singular: string): string {
  return `${count} ${wordFor(count, singular)}`;
}

// The first names of a list as bullets, each in a code span, then the line that counts the rest
function namesLines(
  names: readonly string[],
  shown: number,
  runUrl: string | undefined,
  inSummary: boolean
): string[] {
  const count = Math.min(shown, names.length);
  return [
    ...names.slice(0, count).map((name) => `- ${inlineCode(name)}`),
    ...(count < names.length ? [moreLine(names.length - count, runUrl, inSummary)] : [])
  ];
}

// Why a table was left out, in a few words: the migration tool's own, the Bfloo CLI's own, or made
// by an extension (named in a code span)
function leftOutWhy(item: SnapshotLeftOut): string {
  switch (item.why) {
    case 'bfloo':
      return "the Bfloo CLI's own table";
    case 'extension':
      return `made by the extension ${inlineCode(item.extension)}`;
    case 'bookkeeping':
      return "a migration tool's own table";
  }
}

// What a list of the scope says, from the stable names the record holds: a bullet for each name,
// its word and what it covers from the snapshot's table of the kinds (`- views: views and
// materialized views, …`), or the name itself with no covers for one the table lacks (a record of
// another version). The covers are our own plain text, so nothing is escaped
function scopeLines(names: readonly string[], table: readonly SnapshotScopeItem[]): string[] {
  return names.map((name) => {
    const item = table.find((candidate) => candidate.name === name);
    return item === undefined ? `- ${name}` : `- ${item.word}: ${item.covers}`;
  });
}

// How many references the record lists and how many the change adds, as "What was checked" counts
// them: the total with the two parts under it
function referencesLines(record: ReviewRecord): string[] {
  // 1. Nothing to say when the compared schemas refer to nothing outside
  const total = record.references.length;
  if (total === 0) return [];

  // 2. The new ones, listed in the dropdown above, and the rest
  const added = record.references.filter((reference) => reference.added === true).length;
  const unchanged = total - added;
  return titled(`${counted(total, 'reference')} into schemas not compared`, [
    added === 0
      ? '- none new in this change'
      : `- ${added} new in this change, listed in the dropdown above`,
    ...(unchanged === 0 ? [] : [`- ${unchanged} unchanged`])
  ]);
}

/**
 * Draws "What was checked" as a closed dropdown. Its closed line is `What was checked: 5 of 14
 * schemas, on PostgreSQL 18.7`: the schemas really compared, of the compared and the not compared
 * together, and the version the replay ran on. Inside, in this order, each part with a level-4
 * title that has its count first and one name a line under it: the schemas compared; the schemas
 * not found (the config names them, no migration makes them); the schemas not compared; the
 * references into schemas not compared, with how many are new in this change and how many are
 * unchanged; the tables not compared, each with why; Checked, a bullet for each kind with its word
 * and what it covers (`- tables: plain and partitioned tables, and their partitions`; a name the
 * snapshot's table lacks, from a record of another version, as the name alone); Not checked, drawn
 * the same way, with an anchor before its title (`notCheckedAnchor`), which the verdict's
 * sentence for a pass with no change links to, and the git submodules line last when the
 * repository has some; and How it was run
 * (`runLines`). A schema, reference or table part with nothing in it is left out; Checked, Not
 * checked and How it was run are always drawn. The lists of schemas and tables not compared may be
 * cut to their first names, the rest counted in a closing line (`moreLine`); a title's count is
 * never cut.
 *
 * @param record - The review record.
 * @param words - What "How it was run" is told beyond the record ({@link RunWords}); its place is
 * the anchor's too.
 * @param shown - How many names of the two cut lists to show.
 * @param runUrl - The run's address, which a closing line links to; left out: plain words.
 * @param inSummary - Whether the text is the job summary's, whose closing lines only count; left
 * out: the comment's.
 * @returns The lines of the dropdown, ending with a blank line.
 */
export function checkedFold(
  record: ReviewRecord,
  words: RunWords,
  shown: CheckedShown,
  runUrl?: string,
  inSummary: boolean = false
): string[] {
  // 1. The closed line: the schemas compared of all the database has, and the PostgreSQL
  const { compared, notFound, notCompared } = record.schemas;
  const takenOff = record.schemas.removed ?? [];
  const taken =
    takenOff.length === 0 ? '' : ` (this pull request took ${takenOff.length} off the list)`;
  const summary = `What was checked: ${compared.length} of ${counted(compared.length + notCompared.length, 'schema')}${taken}, on PostgreSQL ${htmlText(record.engineVersion)}`;

  // 2. The parts that have something to say, in their order
  const parts = [
    ...(compared.length === 0
      ? []
      : titled(
          `${counted(compared.length, 'schema')} compared`,
          namesLines(compared, compared.length, undefined, inSummary)
        )),
    ...(notFound.length === 0
      ? []
      : titled(
          `${counted(notFound.length, 'schema')} not found`,
          namesLines(notFound, notFound.length, undefined, inSummary)
        )),
    ...(notCompared.length === 0
      ? []
      : titled(
          `${counted(notCompared.length, 'schema')} not compared`,
          namesLines(notCompared, shown.schemas, runUrl, inSummary)
        )),
    ...(takenOff.length === 0
      ? []
      : titled(
          `${counted(takenOff.length, 'schema')} taken off the list by this pull request`,
          namesLines(takenOff, takenOff.length, undefined, inSummary)
        )),
    ...referencesLines(record),
    ...(record.leftOut.length === 0
      ? []
      : titled(`${counted(record.leftOut.length, 'table')} not compared`, [
          ...record.leftOut
            .slice(0, shown.tables)
            .map((item) => `- ${tableCode(item)}, ${leftOutWhy(item)}`),
          ...(shown.tables < record.leftOut.length
            ? [moreLine(record.leftOut.length - shown.tables, runUrl, inSummary)]
            : [])
        ])),
    ...titled('Checked', scopeLines(record.checked, SNAPSHOT_CHECKED)),
    ...notCheckedTitled(
      [
        ...scopeLines(record.notChecked, SNAPSHOT_NOT_CHECKED),
        ...(record.submodules ? [`- ${SUBMODULES_LINE}`] : [])
      ],
      words.place
    ),
    ...titled('How it was run', runLines(record, words))
  ];

  // 3. The dropdown around them
  return foldLines(summary, parts);
}
