// What a stream can show: colour, and how many colours, and motion, a line redrawn in place as a
// spinner is, and clickable links; how wide a line may be; and whether a person is there to be
// asked a question

import { WriteStream } from 'node:tty';

import { FALLBACK_WIDTH, FORCE_256, MAX_WIDTH, NO_WORDS } from './constants.ts';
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
   * The process's environment: the colour switches (`NO_COLOR`, `FORCE_COLOR`, `CLICOLOR_FORCE`),
   * `CI` and `TERM`, and the terminal's other variables (`COLORTERM`, `TERM_PROGRAM`, `TMUX`) for
   * how many colours it shows.
   */
  env: Readonly<Record<string, string | undefined>>;
}

// Whether a variable is set to a word that says yes: not unset, empty, or any of `off`
function isOn(value: string | undefined, off: readonly string[]): boolean {
  return value !== undefined && value !== '' && !off.includes(value);
}

/**
 * Whether a stream is shown in colour: a terminal that can show it, unless the person has turned
 * colour off, and any stream the person has forced it on for. In this order, the first that
 * applies decides:
 *
 * 1. `NO_COLOR` set to anything but the empty string: off, always (no-color.org).
 * 2. `FORCE_COLOR` set to `0` or `false`: off.
 * 3. `CLICOLOR_FORCE` set to anything but the empty string or `0`, or `FORCE_COLOR` set to anything
 *    but the empty string, `0` or `false`: on, even for a pipe, a file or `TERM=dumb`, so a CI's
 *    log can carry colour. Forcing colour never turns on motion (`wantsMotion`) or links
 *    (`wantsLinks`) for a stream that is not a terminal.
 * 4. Otherwise, a terminal whose `TERM` isn't `dumb`; a pipe or a file gets plain text, so a log or
 *    another program never reads escape codes.
 *
 * `CLICOLOR_FORCE=0` forces nothing, and `CLICOLOR` is not read.
 *
 * @param facts - The stream's facts.
 * @returns `true` when the stream gets colour.
 */
export function wantsColour({ isTTY, env }: StreamFacts): boolean {
  // 1. The person's word first: colour turned off is off everywhere, forced or not
  if (isOn(env.NO_COLOR, [])) {
    return false;
  }

  // 2. `FORCE_COLOR` set, and to no: off, though a terminal could show it
  if (env.FORCE_COLOR !== undefined && NO_WORDS.includes(env.FORCE_COLOR)) {
    return false;
  }

  // 3. Forced on, a pipe's too
  if (isOn(env.CLICOLOR_FORCE, ['0']) || isOn(env.FORCE_COLOR, NO_WORDS)) {
    return true;
  }

  // 4. Then only a terminal that can show it
  return isTTY && env.TERM !== 'dumb';
}

/**
 * How many colours a stream shows ({@link Colours}): none where {@link wantsColour} says no; else
 * 256 where the terminal shows them or `FORCE_COLOR` says so, and 16 otherwise, every terminal's
 * colours. A forced stream that is not a terminal gets 16 as well, unless its variables say 256.
 *
 * It shows 256 when `FORCE_COLOR` is `2` or `3`; when its `TERM` ends in `-256color`
 * (`screen-256color`, `tmux-256color`, over ssh too); or when the runtime's `getColorDepth` reads
 * 8 bits or more from its variables (`TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM`,
 * `TMUX`). `getColorDepth`, Node's and Bun's alike, reads only an `xterm-256color` `TERM` as 256
 * colours, the reason for the second test (as of 2026-10-20, Bun 1.4.3).
 *
 * @param facts - The stream's facts.
 * @returns `0`, `16` or `256`.
 */
export function coloursOf(facts: StreamFacts): Colours {
  // 1. None where the stream isn't in colour
  if (!wantsColour(facts)) {
    return 0;
  }

  // 2. `FORCE_COLOR` asking for 256 colours, or a `TERM` that says 256 outright
  if (
    FORCE_256.includes(facts.env.FORCE_COLOR ?? '') ||
    Boolean(facts.env.TERM?.endsWith('-256color'))
  ) {
    return 256;
  }

  // 3. Then the runtime's reading of the terminal's variables, without the switches: 8 bits or
  // more of depth is 256 colours
  const terminal = Object.fromEntries(
    Object.entries(facts.env).filter(([name]) => !COLOUR_SWITCHES.has(name))
  );
  return WriteStream.prototype.getColorDepth(terminal) >= 8 ? 256 : 16;
}

// Whether the environment says this is CI: `CI` set to anything but the empty string, `0` or
// `false`, as CI services set it
function inCi(env: StreamFacts['env']): boolean {
  return isOn(env.CI, NO_WORDS);
}

/**
 * Whether a stream can show motion: a spinner redrawn in place, which takes a terminal that moves
 * its cursor. A pipe, a file, `TERM=dumb` and CI (`CI` set to anything but the empty string, `0`
 * or `false`, as some services give their steps a terminal) can't, and get each line once instead.
 * `NO_COLOR` turns colour off, never motion, and forcing colour never turns motion on.
 *
 * @param facts - The stream's facts.
 * @returns `true` when the stream can show motion.
 */
export function wantsMotion({ isTTY, env }: StreamFacts): boolean {
  return isTTY && env.TERM !== 'dumb' && !inCi(env);
}

/**
 * Whether a stream can show clickable links (OSC 8): a terminal that shows colour. A pipe, a file,
 * `TERM=dumb`, and a stream with colour off get no clickable link, and forcing colour into a
 * pipe never makes one clickable. A link's text is still painted as a link wherever there is
 * colour (`paintLine`; as of 2026-11-22).
 *
 * @param facts - The stream's facts.
 * @returns `true` when the stream can show links.
 */
export function wantsLinks(facts: StreamFacts): boolean {
  return facts.isTTY && facts.env.TERM !== 'dumb' && wantsColour(facts);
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
  return inputIsTTY && outputIsTTY && !inCi(env);
}
