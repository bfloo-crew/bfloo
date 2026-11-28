// The spans every output is drawn from, each marked by what it is, never by its colour: a code,
// secondary text, secondary text kept whole, plain text kept whole, and one of the five marks (a
// name is `@bfloo/words`' `asName`). The look of each is `output/terminal.ts`'s

import { OUTPUT_MARKS } from './constants.ts';
import type { MarkName, StyledSpan } from './types.ts';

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
 * Marks plain text that wrapping keeps whole, such as an exit code with its meaning: it has no
 * look, and moves to the next line as one word, its spaces ordinary ones a pipe or `grep` reads.
 *
 * @param text - The text, as shown.
 * @returns The marked span.
 */
export function asTogether(text: string): StyledSpan {
  return { text, style: 'together' };
}

/**
 * Marks text as secondary that wrapping keeps whole, such as one item of a dim list: dim, and a
 * line that must break goes to the next line before it rather than inside it.
 *
 * @param text - The text, as shown.
 * @returns The marked span.
 */
export function asDimTogether(text: string): StyledSpan {
  return { text, style: 'dim-together' };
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
