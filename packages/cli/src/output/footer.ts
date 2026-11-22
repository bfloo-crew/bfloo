// What a report says last and quietly: secondary facts, such as the tables left out or the files
// written, each on a line of its own, dim

import { asDim } from './spans.ts';
import type { Line } from './types.ts';

/**
 * The footer of a report: each fact on its own line, its plain text dim. A word marked as a path, a
 * variable or a command keeps its own look, so a name in a footer is still found by the eye.
 *
 * @param facts - The facts, one line each, in the order to show them.
 * @returns The lines. None for no facts.
 */
export function footerLines(facts: readonly Line[]): Line[] {
  return facts.map((fact) => fact.map((span) => (typeof span === 'string' ? asDim(span) : span)));
}
