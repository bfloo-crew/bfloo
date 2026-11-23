// The facts a report ends with, dim: what was checked and what was not, the tables left out and the
// files written

import { asPath, say } from '@bfloo/words';

import { footerLines } from '../output/footer.ts';
import type { Line } from '../output/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { SHOWN_LEFT_OUT } from './constants.ts';
import { leftOutName, leftOutReason } from './report-words.ts';
import { checkedWords, notCheckedWords } from './scope-words.ts';

/**
 * The footer of a report: the two lines that say what was checked and what was not (as of
 * 2026-11-23), a line for each table left out (the first {@link SHOWN_LEFT_OUT}, the rest
 * counted), then a line for each file written, all dim.
 *
 * @param leftOut - The tables a record left out, with why.
 * @param files - What was written, as `Wrote the record to <path>.` lines.
 * @returns The lines: always the two of what was checked, as a report that was made says them
 * whatever its verdict.
 */
export function reportFooter(leftOut: readonly SnapshotLeftOut[], files: readonly Line[]): Line[] {
  // 1. What was checked and what was not, first: they hold for the whole report
  const scope = [checkedWords(), notCheckedWords()];

  // 2. A line for each table left out, and the rest counted
  const lines = leftOut
    .slice(0, SHOWN_LEFT_OUT)
    .map((item): Line => say`Not compared: ${asPath(leftOutName(item))} (${leftOutReason(item)})`);
  const more = leftOut.length - SHOWN_LEFT_OUT;
  if (more > 0) lines.push([`and ${more} more`]);

  // 3. The files written, after them
  return footerLines([...scope, ...lines, ...files]);
}
