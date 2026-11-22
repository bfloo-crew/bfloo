// How a line is laid out on a terminal, said where it is built: where its continuation lines
// start when it is wrapped (after a mark, a padded label or a number), a line to copy, never
// wrapped, text behind an edge, and a line moved right. `render` wraps each line by these
// marks (`wrapLine`, in `@bfloo/terminal`)

import { continuation, displayWidth, HANG, printableLine, VERBATIM } from '@bfloo/terminal';

import { OUTPUT_EDGE } from './constants.ts';
import { asDim } from './spans.ts';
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
  const used = label.reduce((sum, span) => sum + displayWidth(printableLine(textOf(span))), 0);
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

/**
 * A line of text to copy, or a tool's own output, behind the block's dim edge (`OUTPUT_EDGE`):
 * never wrapped, the edge without its trailing space for an empty line.
 *
 * @param text - The text, as it is; one line.
 * @returns The line.
 */
export function edged(text: string): Line {
  return [asDim(text === '' ? OUTPUT_EDGE.trimEnd() : OUTPUT_EDGE), text, VERBATIM];
}

/**
 * A line moved right: spaces before it, and before what its continuation lines start with
 * (`continuation`), so a wrapped line keeps its place, and a tree's branch its column.
 *
 * @param line - The line.
 * @param columns - How many spaces to indent it by.
 * @returns The line, indented. A blank line stays blank.
 */
export function indented(line: Line, columns: number): Line {
  // 1. A blank line has nothing to move
  if (line.length === 0) {
    return line;
  }

  // 2. The spaces first, and the same spaces in front of each continuation prefix
  const spaces = ' '.repeat(columns);
  return [
    spaces,
    ...line.map((span) =>
      typeof span !== 'string' && 'prefix' in span ? continuation(`${spaces}${span.prefix}`) : span
    )
  ];
}

// A span's text: its own, a link's, or none for a layout mark. A label has none here: its badge
// is wider in colour than in a pipe, so a label is never part of a padded column's label
function textOf(span: Span): string {
  if (typeof span === 'string') {
    return span;
  }
  if ('text' in span) {
    return span.text;
  }
  return 'link' in span ? span.link : '';
}
