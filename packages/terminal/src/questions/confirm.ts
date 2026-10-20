// A yes-or-no question, `Write it? (Y/n)`, with other answers beside yes and no where a caller
// needs them, each typed as a word or its first letter, such as `e` for edit

import type { LookLine, Question } from '../types.ts';

/**
 * What a yes-or-no question asks, and what it takes.
 *
 * @typeParam Other - The other answers' words, such as `'edit'`.
 */
export interface ConfirmOptions<Other extends string> {
  /** The question, one line, such as `Write it?`. */
  text: string;
  /** What Enter alone answers: `true` for yes, shown as `Y/n`; `false` for no, shown as `y/N`. */
  default: boolean;
  /**
   * Answers besides yes and no, each a word in lowercase typed whole or as its first letter, and
   * given back as the word: `['edit']` takes `edit` or `e`, and shows `e to edit`. None may start
   * with `y` or `n`, or with another's letter. Left out: yes and no only.
   */
  others?: readonly Other[];
  /** Lines shown above the question the first time, such as what would be done; left out: none. */
  above?: readonly LookLine[];
  /**
   * Whether only a line typed once the question shows answers it, as for a yes that writes
   * something (`Question.fresh`); left out: any line answers it.
   */
  fresh?: boolean;
}

/**
 * Makes a yes-or-no question: `y` or `yes` answers `true`, `n` or `no` answers `false`, an other
 * answer's word or letter answers that word, and Enter alone the default; case is ignored.
 * Anything else is asked again, with what may be typed.
 *
 * @typeParam Other - The other answers' words.
 * @param options - What it asks, and what it takes ({@link ConfirmOptions}).
 * @returns The question, for a prompter's `ask`.
 * @throws {Error} When an other answer is no lowercase word, starts with `y` or `n`, or shares
 * its first letter with another: two answers typed alike, a bug in the caller.
 */
export function confirmQuestion<Other extends string = never>(
  options: ConfirmOptions<Other>
): Question<boolean | Other> {
  // 1. The other answers, each told apart by its first letter from yes, no and each other
  const others = options.others ?? [];
  const letters = ['y', 'n', ...others.map((word) => word.charAt(0))];
  if (others.some((word) => !/^[a-z]+$/.test(word)) || new Set(letters).size !== letters.length) {
    throw new Error(
      `Each other answer is a lowercase word with a first letter of its own: ${others.join(', ')}.`
    );
  }

  // 2. The hint, the default in capitals, and what a line that won't do is told
  const yesNo = options.default ? 'Y/n' : 'y/N';
  const extra = others.map((word) => `${word.charAt(0)} to ${word}`);
  const wrong = `Type ${listed(letters)}, or press Enter for ${options.default ? 'y' : 'n'}.`;

  return {
    text: options.text,
    hint: [yesNo, ...extra].join(', '),
    ...(options.above === undefined ? {} : { above: options.above }),
    ...(options.fresh === undefined ? {} : { fresh: options.fresh }),
    read: (line) => {
      // 3. Enter alone, yes, no, then an other answer, by its word or its letter
      const typed = line.trim().toLowerCase();
      if (typed === '') {
        return { answer: options.default };
      }
      if (typed === 'y' || typed === 'yes') {
        return { answer: true };
      }
      if (typed === 'n' || typed === 'no') {
        return { answer: false };
      }
      const other = others.find((word) => typed === word || typed === word.charAt(0));
      return other === undefined ? { problem: wrong } : { answer: other };
    }
  };
}

// Letters listed as a sentence does, `y or n`, `y, n or e`: never fewer than two, yes and no
function listed(letters: readonly string[]): string {
  return `${letters.slice(0, -1).join(', ')} or ${letters.at(-1) ?? ''}`;
}
