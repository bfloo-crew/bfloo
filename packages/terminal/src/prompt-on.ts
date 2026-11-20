// A prompter on a terminal as it is, in one line: lines read from a stream such as stdin, which is
// touched only once the first question is asked and read only while one waits, and questions
// shown on another, such as stderr

import { createInterface, type Interface } from 'node:readline';
import type { Readable } from 'node:stream';

import { coloursOf } from './capabilities.ts';
import { TYPED_AHEAD_MS } from './constants.ts';
import { createPrompter, type LineInput, type Prompter, type TypedLine } from './prompt.ts';

/** A stream questions are shown on, as `process.stderr` is one. */
export interface PromptStream {
  /** Writes text to it. */
  write: (text: string) => unknown;
  /** Whether it is a terminal; left out or false: a pipe or a file. */
  isTTY?: boolean;
  /** Its width, in columns, as a terminal gives it; left out or 0 when it gives none. */
  columns?: number;
}

/**
 * Makes a prompter reading lines from one stream and showing questions on another, in as many
 * colours as `coloursOf` says it shows, each line wrapped to its width as it is when shown
 * (`widthOf`). Whether to ask at all is `wantsQuestions`' to say.
 *
 * **The input:**
 * - Read from the first question on, so a run that asks nothing leaves it alone.
 * - Read only while a question waits: what is typed after an answer stays with the terminal, and
 *   reaches the shell once the run ends, as it would without bfloo.
 * - Held by the process until the prompter is closed, which the run does as it ends.
 * - Ended, for every question after, when it ends or fails to be read.
 *
 * Lines are read as the terminal hands them over, once Enter is pressed: the terminal edits the
 * line and echoes it, and Ctrl+C reaches the process as a signal, not as input. A line that
 * arrives within `TYPED_AHEAD_MS` of its question being shown was typed before it.
 *
 * @param input - Where answers are typed, such as `process.stdin`, or any stream of lines.
 * @param output - Where questions are shown, such as `process.stderr`.
 * @param env - The process's environment, for the colour switches (`NO_COLOR`, `FORCE_COLOR`,
 * `CLICOLOR_FORCE`), `TERM` and `CI`.
 * @param now - The clock a line's arrival is timed on, in milliseconds; left out:
 * `performance.now`. A spec gives one it moves itself.
 * @returns The prompter.
 */
export function promptOn(
  input: Readable,
  output: PromptStream,
  env: Readonly<Record<string, string | undefined>>,
  now: () => number = () => performance.now()
): Prompter {
  return createPrompter(lineInput(input, now), {
    write: (text) => {
      output.write(text);
    },
    colours: coloursOf({ isTTY: output.isTTY === true, env }),
    columns: () => output.columns
  });
}

// Lines read from a stream: a reader made on the first line asked for and paused between them,
// the lines that came together kept in order, and none once the stream ends, fails or is let go;
// when a line came, read on the clock given
function lineInput(stream: Readable, now: () => number): LineInput {
  // 1. The reader, once made; the lines that came before one was asked for; who waits for the
  // next, and since when; and whether the input has ended
  let reader: Interface | undefined;
  const typed: string[] = [];
  let waiter: { since: number; take: (line: TypedLine | undefined) => void } | undefined;
  let ended = false;

  // 2. A line, or the end, handed to who waits for it; the reader paused once a line is handed,
  // so nothing more is read until the next question (an ended one is closed, and can't be)
  const hand = (text: string | undefined) => {
    const waiting = waiter;
    waiter = undefined;
    if (text === undefined) {
      waiting?.take(undefined);
      return;
    }
    reader?.pause();
    waiting?.take({ text, early: now() - waiting.since < TYPED_AHEAD_MS });
  };

  // 3. The reader made: each line to who waits for it, or kept when none does, as when several
  // came at once; the stream's end, or a failure to read it, the end of the input
  const start = () => {
    reader = createInterface({ input: stream, terminal: false, crlfDelay: Infinity });
    reader.on('line', (line) => {
      if (waiter === undefined) {
        typed.push(line);
      } else {
        hand(line);
      }
    });
    const end = () => {
      ended = true;
      hand(undefined);
    };
    reader.on('close', end);
    reader.on('error', end);
  };

  return {
    next: () => {
      // 4. A line that came before it was asked for, typed ahead; none once ended
      const ahead = typed.shift();
      if (ahead !== undefined) {
        return Promise.resolve({ text: ahead, early: true });
      }
      if (ended) {
        return Promise.resolve(undefined);
      }

      // 5. Otherwise the next to come, the reader made or woken for it
      return new Promise((take) => {
        waiter = { since: now(), take };
        if (reader === undefined) {
          start();
        } else {
          reader.resume();
        }
      });
    },

    close: () => {
      // 6. Ended, the reader let go of the stream, and who waits given no line
      ended = true;
      reader?.close();
      hand(undefined);
    }
  };
}
