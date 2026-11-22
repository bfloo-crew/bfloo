// What to do next, said last and exactly: a `Next:` line with the words, or a numbered `Next` list
// of commands and what each does, and other steps, such as a line to add to a file

import { displayWidth, padTo, printableLine } from '@bfloo/terminal';
import { asCommand } from '@bfloo/words';

import { COLUMN_GAP, NEXT_WORD } from './constants.ts';
import { columnLine, hung, verbatim } from './layout.ts';
import type { Line } from './types.ts';

/** One step of a numbered list: a command to run and what it does. */
export interface NextCommand {
  /** The command, as typed: `bfloo env`. Shown bold, never broken. */
  command: string;
  /** What it does, which wraps under itself. */
  meaning: Line;
}

/**
 * The line that says what to do: `Next: ` and the words, which carry on under themselves where
 * they wrap. A command in the words is marked as one (`asCommand`), so it shows bold and whole.
 *
 * @param words - What to do, as a line.
 * @returns The line.
 */
export function nextStep(words: Line): Line {
  return hung([`${NEXT_WORD}: `], words);
}

/** One step of a numbered list that is not a command: what to do, and a line to copy under it. */
export interface NextAction {
  /** What to do, which wraps under itself. */
  action: Line;
  /** A line to copy, shown under it, never wrapped; left out: none. */
  copy?: Line;
}

/** One step of a numbered list: a command to run, or something else to do. */
export type NextStep = NextCommand | NextAction;

// The heading of a list: the word `Next`, bold
const NEXT_HEADING: Line = [{ text: NEXT_WORD, style: 'heading' }];

/**
 * A numbered list of steps to take in turn: a heading, then `1. bfloo env    where each variable
 * comes from`, a line for each, the commands bold and padded to the longest so what each does
 * lines up; a step that is not a command is its words after its number, and the line to copy
 * under them, if it has one. The numbers are padded too, past nine steps.
 *
 * @param steps - The steps, in the order to take them.
 * @param heading - The heading line; left out: the word `Next`.
 * @returns The lines. None for no steps.
 */
export function nextSteps(steps: readonly NextStep[], heading: Line = NEXT_HEADING): Line[] {
  // 1. Nothing to say for no steps
  if (steps.length === 0) {
    return [];
  }

  // 2. The columns: the widest number, and the widest command
  const numberWidth = `${steps.length}.`.length;
  const commandWidth = Math.max(
    0,
    ...steps.flatMap((step) =>
      'command' in step ? [displayWidth(printableLine(step.command))] : []
    )
  );

  // 3. The heading, then each step: its number, then its command and its meaning in a column, or
  // its words and the line to copy under them
  return [
    heading,
    ...steps.flatMap((step, index): Line[] => {
      const number = padTo(`${index + 1}.`, numberWidth);
      if ('command' in step) {
        return [
          columnLine(
            [number, ' ', asCommand(step.command)],
            numberWidth + 1 + commandWidth + COLUMN_GAP,
            step.meaning
          )
        ];
      }
      return [
        hung([number, ' '], step.action),
        ...(step.copy === undefined ? [] : [verbatim([' '.repeat(numberWidth + 1), ...step.copy])])
      ];
    })
  ];
}
