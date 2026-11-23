// How a table a snapshot left out is told: in short words for the terminal's footer
// (`leftOutName`, `leftOutReason`) and as a sentence with every name in a code span for the pull
// request comment (`leftOutSentence`). The rest of what the two texts say, the verdict, the
// direction note and the next step, is in `review-words.ts` (as of 2026-11-22)

import { inlineCode } from '../review/inline-code.ts';
import { tableCode, tableText } from '../review/names.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';

/** The line over the tables a record left out, which the comment and the terminal both start with. */
export const LEFT_OUT_INTRO = 'bfloo did not compare these tables.';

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
