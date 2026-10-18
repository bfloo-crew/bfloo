// What a run of `bfloo` hands back: the text for each stream, with the styles it may be shown in,
// and the code to exit with. All of it stays a value until main.ts prints it, so a unit test reads
// it as it is (docs/testing/unit.md, "Output and exit codes")

import { styleText } from 'node:util';

/**
 * The code `bfloo` exits with.
 *
 * | Code | Meaning                                                                 |
 * | ---- | ----------------------------------------------------------------------- |
 * | `0`  | It did what was asked                                                   |
 * | `1`  | It ran, and what it checked failed, or it couldn't look where it had to |
 * | `2`  | The call was wrong: an unknown command or option, or a value left out   |
 *
 * A script tells a wrong call from a failed check by the code alone. A crash, a bug in `bfloo`,
 * also ends with `1`, with Bun's report of it on stderr (as of 2026-10-18).
 */
export type ExitCode = 0 | 1 | 2;

/**
 * How a span of text is shown when its stream is in colour; without colour it is plain text.
 *
 * | Option | Used for            |
 * | ------ | ------------------- |
 * | `bold` | The help's headings |
 */
export type Style = 'bold';

/** A piece of a line: plain text, or text with a {@link Style}. */
export type Span = string | StyledSpan;

/** Text shown in a {@link Style} when its stream is in colour. */
export interface StyledSpan {
  /** The text, the same with colour or without. */
  text: string;
  /** How it is shown in colour. */
  style: Style;
}

/** One line of output, its spans in order, without the line break. `[]` is a blank line. */
export type Line = readonly Span[];

/** Text for one stream, a line at a time. Empty: nothing is written to the stream. */
export type Text = readonly Line[];

/** What a run of `bfloo` ended with: what to write to each stream, and the code to exit with. */
export interface Outcome {
  /** The code to exit with. */
  exitCode: ExitCode;
  /** What was asked for: the help, the version, a command's report, whether a project is here. */
  stdout: Text;
  /** What went wrong, and what to do about it. */
  stderr: Text;
}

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
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') {
    return false;
  }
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

function paint(span: Span, colour: boolean): string {
  if (typeof span === 'string') {
    return visible(span);
  }
  // The stream was judged by wantsColour already: styleText's own check would read
  // process.stdout, whichever stream the text is for
  return colour
    ? styleText(span.style, visible(span.text), { validateStream: false })
    : visible(span.text);
}

function visible(text: string): string {
  return text.replace(
    CONTROLS,
    (control) => `\\u${control.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}
