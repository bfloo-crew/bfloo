// How the words of a finding, and of a change, mark what a team wrote: in a code span for the
// comment and the record's sentence, as plain text for the terminal's tree, which shows a name in
// bold itself and never shows a backtick

import type { TableName } from '../diff/types.ts';
import { inlineCode } from './inline-code.ts';
import { tableCode, tableText } from './names.ts';
import { shownDefinition, shownText } from './shown-definition.ts';

/** How the words of a finding or a change show what a team wrote. */
export interface Marks {
  /** Shows a table (or an enum type): `` `users` `` or `users`. */
  table: (table: TableName) => string;
  /** Shows a name, a type, a default or a label as written. */
  text: (text: string) => string;
  /** Shows a constraint's or index's definition, or a partition's bounds, cut to a length. */
  definition: (text: string) => string;
}

/** The marks of the comment and of a finding's `sentence`: every name in a Markdown code span. */
export const CODE_MARKS: Marks = {
  table: tableCode,
  text: inlineCode,
  definition: shownDefinition
};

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
