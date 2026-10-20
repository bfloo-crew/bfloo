// How a line is laid out on a terminal, said where it is built: where its continuation lines
// start when it is wrapped (after a mark, a padded label or a number), and a line to copy, never
// wrapped. `render` wraps each line by these marks (`wrapLine`, in `@bfloo/terminal`)

import { displayWidth, HANG, VERBATIM } from '@bfloo/terminal';

import type { Line, Span } from './types.ts';

/**
 * A line whose continuation lines, when it is wrapped, start under its text: what comes before
 * stays on the first line, as a mark (`✓ `) or a number (`1. `) does.
 *
 * @param before - What starts the line, kept on its first line.
 * @param after - The text, carrying on under its own start.
 * @returns The line.
 */
export function hung(before: Line, after: Line): Line {
  return [...before, HANG, ...after];
}

/**
 * A row of two columns: its label padded to a width, so the values of rows above and below start
 * in line, and its value, carrying on under its own start when it is wrapped.
 *
 * @param label - The label, its indent included: `['  ', 'engine']`.
 * @param width - The columns the label is padded to, its indent included.
 * @param value - The value.
 * @returns The line.
 */
export function columnLine(label: Line, width: number, value: Line): Line {
  // The label's columns, as the terminal draws its text
  const used = label.reduce((sum, span) => sum + displayWidth(textOf(span)), 0);
  return hung([...label, ' '.repeat(Math.max(0, width - used))], value);
}

/**
 * A line never wrapped, as text to copy, such as a fix to write in a file, is: shown whole, past
 * the edge where it must be.
 *
 * @param line - The line.
 * @returns The line, marked.
 */
export function verbatim(line: Line): Line {
  return [...line, VERBATIM];
}

// A span's text: its own, or none for a layout mark
function textOf(span: Span): string {
  return typeof span === 'string' ? span : 'text' in span ? span.text : '';
}
