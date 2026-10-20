// Text in a look, as a stream shows it in its colours: the one painter of the looks, for the
// spinner's lines and a question's here, and a command's output in the CLI

import { styleText } from 'node:util';

import { LOOKS } from './constants.ts';
import { printable } from './printable.ts';
import type { Colours, Look, LookLine } from './types.ts';

/**
 * Paints text in a look, as a stream of so many colours shows it ({@link LOOKS}): plain with none,
 * the look's basic colour or style with 16, and its shade where it has one with 256; empty text
 * stays empty, with no codes around it. The text is written as given: making it safe is the
 * caller's, as {@link paintLine} does.
 *
 * @param text - The text.
 * @param look - The look.
 * @param colours - How many colours the stream shows (`coloursOf`).
 * @returns The text, wrapped in the look's escape codes where the stream is in colour.
 */
export function paint(text: string, look: Look, colours: Colours): string {
  // 1. Plain where the stream has no colour, and no codes around no text
  if (colours === 0 || text === '') {
    return text;
  }

  // 2. The look's shade where the stream has 256 colours and the look has one, ended with the
  // default colour's code, as the basic colours end
  const shown = LOOKS[look];
  if (colours === 256 && 'shade' in shown) {
    return `\x1b[38;5;${shown.shade}m${text}\x1b[39m`;
  }

  // 3. Otherwise its basic colour or style. The stream was judged by coloursOf already:
  // styleText's own check would read process.stdout, whichever stream the text is for
  return styleText(shown.basic, text, { validateStream: false });
}

/**
 * Paints a line of spans ({@link LookLine}), each span's text made safe first, so text a person or
 * a file wrote can't recolour or rewrite the terminal.
 *
 * @param line - The line.
 * @param colours - How many colours the stream shows (`coloursOf`).
 * @param safe - How each span's text is made safe; left out: `printable`. A line whose columns
 * are counted takes `printableLine`.
 * @returns The line as written, without a line break.
 */
export function paintLine(
  line: LookLine,
  colours: Colours,
  safe: (text: string) => string = printable
): string {
  return line
    .map((span) =>
      typeof span === 'string' ? safe(span) : paint(safe(span.text), span.look, colours)
    )
    .join('');
}
