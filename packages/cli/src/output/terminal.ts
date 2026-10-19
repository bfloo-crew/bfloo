// How a run's text reaches a terminal: the text rendered for a stream, nothing in it able to
// recolour or rewrite the terminal. Whether the stream is in colour is `wantsColour`'s, in
// `@bfloo/terminal`

import { styleText } from 'node:util';

import { printable } from '@bfloo/terminal';

import type { Span, Text } from './types.ts';

/**
 * Renders text for a stream, each line ending with a line break.
 *
 * Text can carry what a person or a file wrote, such as a key's name, so each span is shown as
 * `printable` makes it, a character the terminal would act on written as its code: nothing
 * printed can recolour or rewrite the terminal.
 *
 * @param text - The lines to render.
 * @param colour - Whether the stream is in colour (`wantsColour`): styled spans get their escape
 * codes, or are written as plain text.
 * @returns The text to write. Empty for no lines.
 */
export function render(text: Text, colour: boolean): string {
  return text.map((line) => `${line.map((span) => paint(span, colour)).join('')}\n`).join('');
}

// One span as the stream gets it: every control made visible, and its style's escape codes when
// the stream is in colour
function paint(span: Span, colour: boolean): string {
  // Plain text only has its controls made visible
  if (typeof span === 'string') {
    return printable(span);
  }

  // Styled text, in colour or plain. The stream was judged by wantsColour already: styleText's own
  // check would read process.stdout, whichever stream the text is for
  return colour
    ? styleText(span.style, printable(span.text), { validateStream: false })
    : printable(span.text);
}
