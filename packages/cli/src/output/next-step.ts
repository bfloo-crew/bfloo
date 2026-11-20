// What to do next, said last and exactly: a `Next:` line with the words, or a numbered `Next` list
// of commands and what each does

import { displayWidth, padTo, printableLine } from '@bfloo/terminal';
import { asCommand } from '@bfloo/words';

import { COLUMN_GAP, NEXT_WORD } from './constants.ts';
import { columnLine, hung } from './layout.ts';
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

/**
 * A numbered list of commands to run in turn: the word `Next`, then `1. bfloo env    where each
 * variable comes from`, a line for each, the commands bold and padded to the longest so what each
 * does lines up. The numbers are padded too, past nine commands.
 *
 * @param steps - The steps, in the order to run them.
 * @returns The lines. None for no steps.
 */
export function nextSteps(steps: readonly NextCommand[]): Line[] {
  // 1. Nothing to say for no steps
  if (steps.length === 0) {
    return [];
  }

  // 2. The columns: the widest number, and the widest command
  const numberWidth = `${steps.length}.`.length;
  const commandWidth = Math.max(
    ...steps.map(({ command }) => displayWidth(printableLine(command)))
  );

  // 3. The word, then each step: its number, its command, and its meaning in a column
  return [
    [{ text: NEXT_WORD, style: 'heading' }],
    ...steps.map(({ command, meaning }, index) =>
      columnLine(
        [padTo(`${index + 1}.`, numberWidth), ' ', asCommand(command)],
        numberWidth + 1 + commandWidth + COLUMN_GAP,
        meaning
      )
    )
  ];
}
