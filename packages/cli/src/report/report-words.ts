// How a table a snapshot left out is told in short words for the terminal's footer (`leftOutName`,
// `leftOutReason`); the pull request comment words it in its own part (`comment-checked.ts`, as of
// 2026-11-30). The rest of what the texts say, the verdict, the direction note and the next step, is
// in `review-words.ts` (as of 2026-11-22)

import { tableText } from '../review/names.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';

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
 * `created by the extension postgis`, `the Bfloo CLI's own table`. A name that several tools share
 * is told as `a migration tool's own table` and names none of them (as of 2026-12-23): the
 * terminal's line stays short, and the JSON record keeps the names (`SnapshotLeftOut.tool`).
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
      // `tool` is one string, naming every tool that shares the table's name: several are told
      // without a name, as bfloo cannot tell which of them wrote it
      return /, | and /.test(item.tool)
        ? "a migration tool's own table"
        : `${item.tool}'s own table`;
  }
}
