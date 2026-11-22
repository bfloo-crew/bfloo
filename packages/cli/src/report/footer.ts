// The facts a report ends with, dim: the tables left out and the files written

import { asPath, say } from '@bfloo/words';

import { footerLines } from '../output/footer.ts';
import type { Line } from '../output/types.ts';
import { SHOWN_LEFT_OUT } from '../review/constants.ts';
import { leftOutName, leftOutReason } from '../review/report-words.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';

/**
 * The footer of a report: a line for each table left out (the first {@link SHOWN_LEFT_OUT}, the
 * rest counted), then a line for each file written, all dim.
 *
 * @param leftOut - The tables a record left out, with why.
 * @param files - What was written, as `Wrote the record to <path>.` lines.
 * @returns The lines; none when there is nothing to say.
 */
export function reportFooter(leftOut: readonly SnapshotLeftOut[], files: readonly Line[]): Line[] {
  // 1. A line for each table left out, and the rest counted
  const lines = leftOut
    .slice(0, SHOWN_LEFT_OUT)
    .map((item): Line => say`Not compared: ${asPath(leftOutName(item))} (${leftOutReason(item)})`);
  const more = leftOut.length - SHOWN_LEFT_OUT;
  if (more > 0) lines.push([`and ${more} more`]);

  // 2. The files written, after them
  return footerLines([...lines, ...files]);
}
