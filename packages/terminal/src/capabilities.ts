// What a stream can show: colour, and how many colours, and motion, a line redrawn in place as a
// spinner is; how wide a line may be; and whether a person is there to be asked a question

import { WriteStream } from 'node:tty';

import { FALLBACK_WIDTH, MAX_WIDTH } from './constants.ts';
import type { Colours } from './types.ts';

// The variables that turn colour on or off, or force a depth, which `getColorDepth` would read:
// whether colour is on is wantsColour's alone, so they are left out when the terminal's own
// variables tell how many colours it shows
const COLOUR_SWITCHES = new Set(['NO_COLOR', 'FORCE_COLOR', 'NODE_DISABLE_COLORS']);

/** The facts about one output stream that decide what it can show. */
export interface StreamFacts {
  /** Whether the stream is a terminal. A pipe or a file is not. */
  isTTY: boolean;
  /**
   * The process's environment: `NO_COLOR` and `TERM`, and the terminal's other variables
   * (`COLORTERM`, `TERM_PROGRAM`, `TMUX`) for how many colours it shows.
   */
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

/**
 * How many colours a stream shows ({@link Colours}): none where {@link wantsColour} says no; else
 * 256 where the terminal shows them, and 16 otherwise, every terminal's colours. `FORCE_COLOR`
 * changes nothing here either.
 *
 * A terminal shows 256 when its `TERM` ends in `-256color` (`screen-256color`, `tmux-256color`,
 * over ssh too), or when the runtime's `getColorDepth` reads 8 bits or more from its variables
 * (`TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM`, `TMUX`). `getColorDepth`, Node's
 * and Bun's alike, reads only an `xterm-256color` `TERM` as 256 colours, the reason for the first
 * test (as of 2026-10-20, Bun 1.4.3).
 *
 * @param facts - The stream's facts.
 * @returns `0`, `16` or `256`.
 */
export function coloursOf(facts: StreamFacts): Colours {
  // 1. None where the stream isn't in colour
  if (!wantsColour(facts)) {
    return 0;
  }

  // 2. A `TERM` that says 256 colours outright
  if (facts.env.TERM?.endsWith('-256color') === true) {
    return 256;
  }

  // 3. Then the runtime's reading of the terminal's variables, without the switches: 8 bits or
  // more of depth is 256 colours
  const terminal = Object.fromEntries(
    Object.entries(facts.env).filter(([name]) => !COLOUR_SWITCHES.has(name))
  );
  return WriteStream.prototype.getColorDepth(terminal) >= 8 ? 256 : 16;
}

/**
 * Whether a stream can show motion: a spinner redrawn in place, which takes a terminal that moves
 * its cursor. A pipe, a file, CI's log and `TERM=dumb` can't, and get each line once instead.
 * `NO_COLOR` turns colour off, never motion.
 *
 * @param facts - The stream's facts.
 * @returns `true` when the stream can show motion.
 */
export function wantsMotion({ isTTY, env }: StreamFacts): boolean {
  return isTTY && env.TERM !== 'dumb';
}

/** The facts about one output stream that decide how wide its lines may be. */
export interface WidthFacts {
  /** Whether the stream is a terminal. A pipe or a file is not. */
  isTTY: boolean;
  /** The terminal's width, in columns, as it gives it; left out, or 0, when it gives none. */
  columns?: number | undefined;
}

/**
 * How wide a line written to a stream may be, in columns, before it is wrapped (`wrapLine`): a
 * terminal's width, at most {@link MAX_WIDTH}, or {@link FALLBACK_WIDTH} for one that gives none;
 * no limit for a pipe or a file, so a script or `grep` reads each line whole.
 *
 * @param facts - The stream's facts.
 * @returns The width, in columns; `Infinity` for no limit.
 */
export function widthOf({ isTTY, columns }: WidthFacts): number {
  // A pipe or a file: no limit
  if (!isTTY) {
    return Infinity;
  }

  // A terminal: its width, or the fallback, capped
  const given = columns !== undefined && columns > 0 ? columns : FALLBACK_WIDTH;
  return Math.min(given, MAX_WIDTH);
}

/** The facts that decide whether a person can be asked a question. */
export interface QuestionFacts {
  /** Whether answers would be typed at a terminal: the input, such as stdin, is one. */
  inputIsTTY: boolean;
  /** Whether questions would be shown on a terminal: the output, such as stderr, is one. */
  outputIsTTY: boolean;
  /** The process's environment, for `CI`. */
  env: Readonly<Record<string, string | undefined>>;
}

/**
 * Whether a person can be asked a question: only where someone sits at a terminal to read it and
 * type the answer. A pipe on either side means a script or an agent, and CI has no one at all, so
 * none of them ever meets a question; they give their answers as options instead.
 *
 * - Both the input and the output must be terminals.
 * - `CI` set to anything but the empty string, `0` or `false` is CI, as CI services set it.
 *
 * @param facts - The input's and the output's facts, and the environment.
 * @returns `true` when a question can be asked.
 */
export function wantsQuestions({ inputIsTTY, outputIsTTY, env }: QuestionFacts): boolean {
  // A terminal on both ends can still be CI's, as some services give their steps one: `CI` is the
  // word that tells, and `0` or `false` is how a person turns it off by hand
  return inputIsTTY && outputIsTTY && ['', '0', 'false', undefined].includes(env.CI);
}
