// How a run's text reaches a terminal: each span in the look of what it is, from one table, each
// line wrapped to the terminal's width, and nothing in it able to recolour or rewrite the
// terminal. How many colours the stream shows and how wide a line may be are `coloursOf`'s and
// `widthOf`'s, and the wrapping and painting `paintWrapped`'s, in `@bfloo/terminal`

import { type Colours, type Look, type LookLine, MARKS, paintWrapped } from '@bfloo/terminal';

import type { Line, Style, Text } from './types.ts';

// How a style is shown: its look, and whether wrapping never breaks inside it (`whole`)
interface StyleLook {
  look: Look;
  whole?: true;
}

// The one table of colours: paths cyan, variables purple, keys and headings bold, commands and
// names bold and never broken across lines, each mark in the spinner's colour for it, notes, a
// skipped step's words and the marks' secondary text grey or dim, and a finding's code dim; plain
// text kept whole has no look of its own (`TOGETHER`, not in this table, as no `Look` is plain)
const LOOK_OF: Readonly<Record<Exclude<Style, 'together'>, StyleLook>> = {
  path: { look: 'cyan' },
  variable: { look: 'purple' },
  command: { look: 'bold', whole: true },
  key: { look: 'bold' },
  heading: { look: 'bold' },
  succeed: { look: MARKS.succeed.colour },
  warn: { look: MARKS.warn.colour },
  fail: { look: MARKS.fail.colour },
  skip: { look: MARKS.skip.colour },
  skipped: { look: 'gray' },
  note: { look: 'gray' },
  name: { look: 'bold', whole: true },
  code: { look: 'dim' },
  dim: { look: 'dim' },
  'dim-together': { look: 'dim', whole: true }
};

// What plain text kept whole is shown in: no look at all, and never broken by wrapping
const TOGETHER = { look: [], whole: true } as const;

/**
 * Renders text for a stream, each line wrapped to the width and ending with a line break
 * (`paintWrapped`): broken at spaces, its continuation lines under its text or at its `HANG`, a
 * word never cut, a `VERBATIM` line left whole.
 *
 * Text can carry what a person or a file wrote, such as a key's name, so each span is shown as
 * `printable` makes it (`printableLine`, a tab a space, where lines are wrapped), a character the
 * terminal would act on written as its code: nothing printed can recolour or rewrite the terminal.
 *
 * @param text - The lines to render.
 * @param colours - How many colours the stream shows (`coloursOf`): styled spans get their look's
 * escape codes, or are written as plain text for none.
 * @param width - How wide a line may be, in columns (`widthOf`); left out, `Infinity`: lines are
 * never wrapped, as for a pipe or a file.
 * @param links - Whether the stream shows clickable links (`wantsLinks`); left out: no. A link
 * span is written as its text alone where the stream doesn't.
 * @returns The text to write. Empty for no lines.
 */
export function render(text: Text, colours: Colours, width = Infinity, links = false): string {
  return text
    .flatMap((line) => paintWrapped(looks(line), colours, width, undefined, links))
    .map((line) => `${line}\n`)
    .join('');
}

/**
 * Gives each styled span of a line the look of what it is, for `@bfloo/terminal` to paint, its
 * layout marks as they are: as {@link render} shows a line, and for a line a question shows above
 * it (`Question.above`).
 *
 * @param line - The line, its spans styled by what they are.
 * @returns The line, its spans by look.
 */
export function looks(line: Line): LookLine {
  return line.map((span) =>
    typeof span === 'string' || !('style' in span)
      ? span
      : { text: span.text, ...(span.style === 'together' ? TOGETHER : LOOK_OF[span.style]) }
  );
}

/**
 * The look text of a style is shown in, for a piece `@bfloo/terminal` shows on its own, such as a
 * question's default (`TextOptions.defaultLook`).
 *
 * @param style - What the text is: any but `together`, which has no look.
 * @returns Its look.
 */
export function lookOf(style: Exclude<Style, 'together'>): Look {
  return LOOK_OF[style].look;
}
