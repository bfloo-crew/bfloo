// The sentences of the pull request comment and the gate's terminal report, so each tells the same
// fact in the same words: what was compared, what fails the check, and what was left out. Its
// `comparedSentence` and `failsSentence` are the comment's alone, and its `findingsDocsLine` and
// `leftOutLines` the gate's terminal text alone (as of 2026-11-20, the review's text is built from
// the output pieces, and tells a left-out table in `leftOutName` and `leftOutReason`); the comment
// links each finding instead

import { shortCommit } from '../lib/git.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { FAILING_SEVERITIES, FINDINGS_DOCS } from './constants.ts';
import { inlineCode } from './inline-code.ts';
import { tableCode, tableText } from './names.ts';
import type { ReviewRecord } from './types.ts';

/** How a ref or a commit is marked in a sentence: the plain marker the specs use; the comment uses a code span. */
export type Marker = (text: string) => string;

/** The line over the tables a record left out, which the comment and the terminal both start with. */
export const LEFT_OUT_INTRO = 'bfloo did not compare these tables.';

/**
 * The terminal's lines for the tables a record left out: a blank line, the intro, the first
 * `shown` tables each indented by two spaces, then how many more there are.
 *
 * @param leftOut - The tables a record left out, with why.
 * @param shown - The most tables to list; the rest are counted.
 * @returns The lines, each a single plain span, or none when nothing was left out.
 */
export function leftOutLines(leftOut: readonly SnapshotLeftOut[], shown: number): string[][] {
  // 1. Nothing left out, nothing to say, not even the blank line
  if (leftOut.length === 0) return [];

  // 2. The blank line, the intro, and the first tables
  const lines = [[], [LEFT_OUT_INTRO]];
  for (const item of leftOut.slice(0, shown)) lines.push([`  ${leftOutSentence(item)}`]);

  // 3. The tables past the limit, counted
  const more = leftOut.length - shown;
  if (more > 0) lines.push([`  And ${more} more ${more === 1 ? 'table' : 'tables'}.`]);
  return lines;
}

/**
 * The sentence saying what two sides a review compared: the merge base's short commit and the ref
 * it was found from, then the head's ref and short commit. The review starts where the head
 * branched off the base, so the base is told as the merge base.
 *
 * @param record - The review record, whose base holds the merge base's commit.
 * @param mark - How each ref and commit is marked: as typed in a terminal, in a code span in the
 * comment.
 * @returns The sentence, such as `Compared 6d062a8 (merge base of HEAD~1) with HEAD (47b8b45).`
 */
export function comparedSentence(
  record: Pick<ReviewRecord, 'base' | 'head'>,
  mark: Marker
): string {
  const { base, head } = record;
  return `Compared ${mark(shortCommit(base.commit))} (merge base of ${mark(base.ref)}) with ${mark(head.ref)} (${mark(shortCommit(head.commit))}).`;
}

/**
 * The terminal's closing line after the findings: where the page that tells each finding is.
 *
 * @returns The line: `What each finding means: <the findings page's URL>`.
 */
export function findingsDocsLine(): string {
  return `What each finding means: ${FINDINGS_DOCS}`;
}

/**
 * The sentence saying a failed review fails the check, and until when.
 *
 * @returns The sentence: `The check fails until the danger findings are fixed.`
 */
export function failsSentence(): string {
  return `The check fails until the ${FAILING_SEVERITIES.join(' and ')} findings are fixed.`;
}

/**
 * Where a left-out table is, for the terminal's footer, as every other table is named: `users` in
 * `public`, `drizzle.__drizzle_migrations` in any other schema (`tableText`).
 *
 * @param item - The table a snapshot left out.
 * @returns The table's name, with its schema when that is not `public`.
 */
export function leftOutName(item: SnapshotLeftOut): string {
  return tableText({ namespace: item.namespace, name: item.name });
}

/**
 * Why a table was left out, in short words, for the terminal's footer: `Drizzle's own table`,
 * `created by the extension postgis`, `the Bfloo CLI's own table`.
 *
 * @param item - The table a snapshot left out, with why.
 * @returns The reason, without a stop and without a code span.
 */
export function leftOutReason(item: SnapshotLeftOut): string {
  switch (item.why) {
    case 'bfloo':
      return "the Bfloo CLI's own table";
    case 'extension':
      return `created by the extension ${item.extension}`;
    case 'bookkeeping':
      // `tool` is one string, naming every tool that shares the table's name: several are told as
      // the ones it may be (`Rails, dbmate or Ecto`), as bfloo cannot tell which of them wrote it
      return /, | and /.test(item.tool)
        ? `a migration tool's own table: ${item.tool.replace(/ and ([^,]*)$/, ' or $1')}`
        : `${item.tool}'s own table`;
  }
}

/**
 * A left-out table's words: where it is and why bfloo did not compare it. The table and the names
 * in it are in code spans, in the gate's text as in the comment, as the findings' sentences are.
 *
 * @param item - The table a snapshot left out, with why.
 * @returns The sentence, such as `` `users`: bfloo's own table. ``.
 */
export function leftOutSentence(item: SnapshotLeftOut): string {
  const table = tableCode(item);
  switch (item.why) {
    case 'bfloo':
      return `${table}: bfloo's own table.`;
    case 'extension':
      return `${table}: created by the extension ${inlineCode(item.extension)}.`;
    case 'bookkeeping':
      // `tool` is one string, naming every tool that shares the table's name
      return `${table}: named as a migration tool's own table (${inlineCode(item.tool)}).`;
  }
}
