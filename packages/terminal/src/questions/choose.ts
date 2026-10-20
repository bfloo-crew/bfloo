// A question answered by picking one of a few choices, each shown on a numbered row, its number
// typed, Enter alone taking the default

import { HANG } from '../constants.ts';
import type { LookLine, Question } from '../types.ts';

/**
 * One choice, as shown on its row and as given back.
 *
 * @typeParam Value - What picking it answers.
 */
export interface Choice<Value> {
  /** What its row shows after its number, one line, each span in its look. */
  label: LookLine;
  /** What picking it answers. */
  value: Value;
}

/**
 * What a choice question asks, and what it offers.
 *
 * @typeParam Value - What picking a choice answers.
 */
export interface ChooseOptions<Value> {
  /** The question, one line, such as `Which address should bfloo read?`. */
  text: string;
  /** The choices, at least one, in the order their rows show, numbered from 1. */
  choices: readonly Choice<Value>[];
  /** The choice Enter alone picks, by its place in `choices` from 0; left out: the first. */
  default?: number;
  /** Lines shown above the question the first time, such as why it is asked; left out: none. */
  above?: readonly LookLine[];
}

/**
 * Makes a question answered by picking a choice: its number typed, or Enter alone for the
 * default, shown as the hint. Rows are numbered from 1, the numbers lined up; anything but a
 * number shown is asked again, with the numbers there are.
 *
 * @typeParam Value - What picking a choice answers.
 * @param options - What it asks, and what it offers ({@link ChooseOptions}).
 * @returns The question, for a prompter's `ask`.
 * @throws {Error} When there are no choices, or the default isn't one of them: a bug in the
 * caller.
 */
export function chooseQuestion<Value>(options: ChooseOptions<Value>): Question<Value> {
  // 1. The choices, and the default among them
  const { choices } = options;
  const picked = options.default ?? 0;
  const fallback = choices[picked];
  if (fallback === undefined) {
    throw new Error(
      `A choice question needs choices, its default among them: ${picked} of ${choices.length}.`
    );
  }

  // 2. The rows, each number padded to the widest, so the labels line up, a label's continuation
  // lines under it
  const width = String(choices.length).length;
  const rows = choices.map(({ label }, index): LookLine => [
    `${String(index + 1).padStart(width)}  `,
    HANG,
    ...label
  ]);

  return {
    text: options.text,
    hint: String(picked + 1),
    rows,
    ...(options.above === undefined ? {} : { above: options.above }),
    read: (line) => {
      // 3. Enter alone, the default; a number shown, its choice; anything else asked again
      const typed = line.trim();
      const choice =
        typed === '' ? fallback : /^\d+$/.test(typed) ? choices[Number(typed) - 1] : undefined;
      return choice === undefined
        ? {
            problem: `Type a number from 1 to ${choices.length}, or press Enter for ${picked + 1}.`
          }
        : { answer: choice.value };
    }
  };
}
