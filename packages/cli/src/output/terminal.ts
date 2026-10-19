// How a run's text reaches a terminal: whether a stream is shown in colour, and the text rendered
// for it, nothing in it able to recolour or rewrite the terminal

import { styleText } from 'node:util';

import type { Span, Text } from './types.ts';

/** The facts about one output stream that decide whether it is shown in colour. */
export interface StreamFacts {
  /** Whether the stream is a terminal. A pipe or a file is not. */
  isTTY: boolean;
  /** The process's environment, for `NO_COLOR` and `TERM`. */
  env: Readonly<Record<string, string | undefined>>;
}

/**
 * Whether a stream is shown in colour: only a terminal that can show it, and only when the person
 * hasn't turned colour off.
 *
 * - `NO_COLOR` set to anything but the empty string turns colour off (no-color.org).
 * - `TERM=dumb` is a terminal that can't show colour.
 * - A pipe or a file gets plain text, so a log or another program never reads escape codes.
 * - `FORCE_COLOR` changes nothing either way.
 *
 * @param facts - The stream's facts.
 * @returns `true` when the stream gets colour.
 */
export function wantsColour({ isTTY, env }: StreamFacts): boolean {
  // The person's word first: colour turned off is off everywhere
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') {
    return false;
  }

  // Then only a terminal that can show it
  return isTTY && env.TERM !== 'dumb';
}

// Characters a terminal acts on rather than shows: the C0 and C1 controls but the tab (escape
// codes, a carriage return that overwrites the line, a line break inside a line), DEL, and the
// bidirectional controls that make text read in another order than it is written
// eslint-disable-next-line no-control-regex -- the control characters are what it matches
const CONTROLS = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/g;

/**
 * Renders text for a stream, each line ending with a line break.
 *
 * Text can carry what a person or a file wrote, such as a key's name, so a character the terminal
 * would act on instead of show (an escape code, a carriage return, a bidirectional control) is
 * written as its code, `\u001b`: nothing printed can recolour or rewrite the terminal.
 *
 * @param text - The lines to render.
 * @param colour - Whether the stream is in colour ({@link wantsColour}): styled spans get their
 * escape codes, or are written as plain text.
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
    return visible(span);
  }

  // Styled text, in colour or plain. The stream was judged by wantsColour already: styleText's own
  // check would read process.stdout, whichever stream the text is for
  return colour
    ? styleText(span.style, visible(span.text), { validateStream: false })
    : visible(span.text);
}

// Text with each control written as its code, `\u001b`, for the terminal to show, not act on
function visible(text: string): string {
  return text.replace(
    CONTROLS,
    (control) => `\\u${control.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}
