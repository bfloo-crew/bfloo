// A definition a finding's sentence shows: cut to a length one sentence can carry, in a code span

import { DEFINITION_MAX_CHARS } from './constants.ts';
import { inlineCode } from './inline-code.ts';

/**
 * Shows a definition as plain text, cut as {@link shownDefinition} cuts it, for the terminal's
 * tree, which marks no code span.
 *
 * @param text - The definition, as PostgreSQL prints it.
 * @returns The text, with an ellipsis at the end when it was cut.
 */
export function shownText(text: string): string {
  // 1. Short enough: shown whole
  const characters = [...text];
  if (characters.length <= DEFINITION_MAX_CHARS) return text;

  // 2. Cut, with the ellipsis after it
  return `${characters.slice(0, DEFINITION_MAX_CHARS).join('')}…`;
}

/**
 * Shows a constraint's or index's definition as an inline code span, cut to
 * `DEFINITION_MAX_CHARS` characters with an ellipsis at the end when it is longer. The cut is made
 * on the text a team wrote, by whole characters, before it is escaped, so no escape is split.
 *
 * @param text - The definition, as PostgreSQL prints it.
 * @returns The span, ready to put in a sentence.
 */
export function shownDefinition(text: string): string {
  // The same cut as the plain text's, with the ellipsis inside the span
  return inlineCode(shownText(text));
}
