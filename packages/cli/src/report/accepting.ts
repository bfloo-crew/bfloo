// How a text of `bfloo review` or `bfloo gate` shows what the run tells of the project's accepted
// dangers (`Accepting`, made by `acceptance/accepting.ts`): the entries to paste as the block under
// a next step, and the hint of changes not committed

import type { Accepting } from '../acceptance/accepting.ts';
import { hung, verbatim } from '../output/layout.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import { uncommittedWords } from './review-words.ts';

/**
 * The entries to paste, as the block under a next step (as of 2026-11-23): a blank line, each
 * line as it is, never wrapped, and a blank line. The lines are indented by the report's
 * assembling (two spaces), which is also where an entry sits under `dangers:` in the file the
 * manual shows, so they paste with no change and no bar to take off.
 *
 * @param entries - The lines of the entries (`entryLines`).
 * @returns The lines of the block; none for no entries.
 */
export function entryBlock(entries: readonly string[]): Line[] {
  if (entries.length === 0) return [];
  return [[], ...entries.map((entry) => verbatim([entry])), []];
}

/**
 * The note that the project's file has changes the run does not read (as of 2026-11-23), a line
 * for the text of a review or a gate, above its next step.
 *
 * @param accepting - What the run tells of the accepted dangers.
 * @param via - `review` or `gate`.
 * @param head - The head as the report names it.
 * @param commit - The head's commit, as the report shows it.
 * @returns The line, marked as a note; none when the file has nothing uncommitted.
 */
export function uncommittedNote(
  accepting: Accepting,
  via: 'review' | 'gate',
  head: string,
  commit: string
): Line[] {
  if (!accepting.uncommitted) return [];
  return [hung([mark('note'), ' '], uncommittedWords(accepting.file, via, head, commit))];
}
