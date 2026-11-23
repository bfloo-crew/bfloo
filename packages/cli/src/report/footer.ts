// The facts a report ends with, dim: the warning of a repository with git submodules, which
// PostgreSQL it ran on, what was checked and what was not, the tables left out and the files
// written

import { asPath, say } from '@bfloo/words';

import { footerLines } from '../output/footer.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { SHOWN_LEFT_OUT } from './constants.ts';
import { leftOutName, leftOutReason } from './report-words.ts';
import { checkedWords, notCheckedWords, replayedWords, submodulesWords } from './scope-words.ts';

/**
 * The footer of a report: for a repository with git submodules, the warning that the replay does
 * not check them out (`⚠ this repository has git submodules; …`, as of 2026-11-23), once and
 * above the rest; the line that says which PostgreSQL it was replayed on, the two that say what was
 * checked and what was not (as of 2026-11-23), a line for each table left out (the first
 * {@link SHOWN_LEFT_OUT}, the rest counted), then a line for each file written, all dim but the
 * warning's mark.
 *
 * @param leftOut - The tables a record left out, with why.
 * @param files - What was written, as `Wrote the record to <path>.` lines.
 * @param postgresVersion - The version the replay ran on, as the server names it (`16.11`).
 * @param submodules - Whether the repository has git submodules (`ReviewRecord.submodules`).
 * @returns The lines: always the three of the replay and what was checked, as a report that was
 * made says them whatever its verdict, and the warning above them when there are submodules.
 */
export function reportFooter(
  leftOut: readonly SnapshotLeftOut[],
  files: readonly Line[],
  postgresVersion: string,
  submodules: boolean
): Line[] {
  // 1. The warning of submodules, then which PostgreSQL it ran on, and what was checked and what
  // was not, first: they hold for the whole report
  const warning: Line[] = submodules ? [[mark('warn'), ' ', ...submodulesWords()]] : [];
  const scope = [...warning, replayedWords(postgresVersion), checkedWords(), notCheckedWords()];

  // 2. A line for each table left out, and the rest counted
  const lines = leftOut
    .slice(0, SHOWN_LEFT_OUT)
    .map((item): Line => say`Not compared: ${asPath(leftOutName(item))} (${leftOutReason(item)})`);
  const more = leftOut.length - SHOWN_LEFT_OUT;
  if (more > 0) lines.push([`and ${more} more`]);

  // 3. The files written, after them
  return footerLines([...scope, ...lines, ...files]);
}
