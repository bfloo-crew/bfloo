// The spans every output is drawn from, each marked by what it is, never by its colour: a name, a
// code, secondary text, and one of the five marks. The look of each is `output/terminal.ts`'s

import { OUTPUT_MARKS } from './constants.ts';
import type { MarkName, StyledSpan } from './types.ts';

/**
 * Marks text as a thing's name, such as a table, a column, an index, a branch or an environment:
 * bold, and never broken across lines.
 *
 * @param text - The name, as shown.
 * @returns The marked span.
 */
export function asName(text: string): StyledSpan {
  return { text, style: 'name' };
}

/**
 * Marks text as a code, such as a finding's, put at a line's right edge: dim.
 *
 * @param text - The code, as shown.
 * @returns The marked span.
 */
export function asCode(text: string): StyledSpan {
  return { text, style: 'code' };
}

/**
 * Marks text as secondary, such as a commit, a note under a line or a footer: dim.
 *
 * @param text - The text, as shown.
 * @returns The marked span.
 */
export function asDim(text: string): StyledSpan {
  return { text, style: 'dim' };
}

/**
 * One of the marks (`OUTPUT_MARKS`): its glyph, in the style that paints it. One mark has one
 * meaning in every command, which the table says; without colour, the glyph and the words around
 * it carry the meaning.
 *
 * @param name - Which mark.
 * @returns The span.
 */
export function mark(name: MarkName): StyledSpan {
  const { glyph, style } = OUTPUT_MARKS[name];
  return { text: glyph, style };
}
