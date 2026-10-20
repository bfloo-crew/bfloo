// How a run's text reaches a terminal: each span in the look of what it is, from one table, and
// nothing in it able to recolour or rewrite the terminal. How many colours the stream shows is
// `coloursOf`'s, and the painting `paintLine`'s, in `@bfloo/terminal`

import { type Colours, type Look, type LookLine, MARKS, paintLine } from '@bfloo/terminal';

import type { Line, Style, Text } from './types.ts';

// The look of each style: paths cyan, variables purple, commands, keys and headings bold, each
// mark in the spinner's colour for it, and a skipped step's words grey
const LOOK_OF: Readonly<Record<Style, Look>> = {
  path: 'cyan',
  variable: 'purple',
  command: 'bold',
  key: 'bold',
  heading: 'bold',
  succeed: MARKS.succeed.colour,
  warn: MARKS.warn.colour,
  fail: MARKS.fail.colour,
  skip: MARKS.skip.colour,
  skipped: 'gray'
};

/**
 * Renders text for a stream, each line ending with a line break.
 *
 * Text can carry what a person or a file wrote, such as a key's name, so each span is shown as
 * `printable` makes it, a character the terminal would act on written as its code: nothing
 * printed can recolour or rewrite the terminal.
 *
 * @param text - The lines to render.
 * @param colours - How many colours the stream shows (`coloursOf`): styled spans get their look's
 * escape codes, or are written as plain text for none.
 * @returns The text to write. Empty for no lines.
 */
export function render(text: Text, colours: Colours): string {
  return text.map((line) => `${paintLine(looks(line), colours)}\n`).join('');
}

/**
 * Gives each styled span of a line the look of what it is, for `@bfloo/terminal` to paint: as
 * {@link render} shows a line, and for a line a question shows above it (`Question.above`).
 *
 * @param line - The line, its spans styled by what they are.
 * @returns The line, its spans by look.
 */
export function looks(line: Line): LookLine {
  return line.map((span) =>
    typeof span === 'string' ? span : { text: span.text, look: lookOf(span.style) }
  );
}

/**
 * The look text of a style is shown in, for a piece `@bfloo/terminal` shows on its own, such as a
 * question's default (`TextOptions.defaultLook`).
 *
 * @param style - What the text is.
 * @returns Its look.
 */
export function lookOf(style: Style): Look {
  return LOOK_OF[style];
}
