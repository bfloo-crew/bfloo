// How the terminal's tree shows what a team wrote: as plain text, which the tree paints in bold
// itself and never shows a backtick for, and a sentence without its closing stop for a row. The
// code-span marks of the comment and of the record's sentence are `review/finding-marks.ts`'s

import type { Marks } from '../review/finding-marks.ts';
import { tableText } from '../review/names.ts';
import { shownText } from '../review/shown-definition.ts';

/** The marks of the terminal's tree: the text as it is, a definition cut to the same length. */
export const PLAIN_MARKS: Marks = {
  table: tableText,
  text: (text) => text,
  definition: shownText
};

/**
 * Takes the closing stop off a sentence, as a row of the tree has none.
 *
 * @param sentence - The sentence.
 * @returns The sentence without its last `.`, if it ends with one.
 */
export function unstopped(sentence: string): string {
  return sentence.endsWith('.') ? sentence.slice(0, -1) : sentence;
}
