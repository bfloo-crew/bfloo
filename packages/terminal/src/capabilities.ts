// What an output stream can show: colour, and motion, a line redrawn in place as a spinner is

/** The facts about one output stream that decide what it can show. */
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
