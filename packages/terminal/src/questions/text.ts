// A question answered with text, such as a name: Enter alone gives its default, and the caller's
// check can refuse what was typed, saying why

import type { Look, LookedText, LookLine, Question } from '../types.ts';

/** What a text question asks, and what it takes. */
export interface TextOptions {
  /** The question, one line, such as `Database name`. */
  text: string;
  /** What Enter alone answers, shown as the hint; left out: an answer must be typed. */
  default?: string;
  /** The look the default is shown in, such as a variable's purple; left out: the hint's grey. */
  defaultLook?: Look;
  /** Lines shown above the question the first time, such as why it is asked; left out: none. */
  above?: readonly LookLine[];
  /**
   * Checks an answer, the default included, as a name's rule does.
   *
   * @param answer - The answer, its spaces around it trimmed.
   * @returns Why it won't do, shown before the question is asked again; `undefined` when it does.
   */
  check?: (answer: string) => string | undefined;
}

// What a line left empty is told when there is no default to take
const NEEDED = 'An answer is needed.';

// What a line holding a character that isn't shown is told: an arrow key pressed while typing
// leaves its code in the line, as the terminal hands it over
const UNSEEN =
  "The answer holds a character that isn't shown, such as an arrow key's: type it again.";

// The characters a terminal doesn't show as text: the controls, and the format characters, such
// as a zero-width space
const UNSHOWN = /[\p{Cc}\p{Cf}]/u;

/**
 * Makes a question answered with text: what was typed, its spaces around it trimmed, or the
 * default when Enter alone is pressed. Asked again, with why: a line holding a character that
 * isn't shown (a control, or a format character such as a zero-width space), and one the check
 * refuses.
 *
 * @param options - What it asks, and what it takes ({@link TextOptions}).
 * @returns The question, for a prompter's `ask`.
 */
export function textQuestion(options: TextOptions): Question<string> {
  return {
    text: options.text,
    ...(options.default === undefined
      ? {}
      : { hint: hintOf(options.default, options.defaultLook) }),
    ...(options.above === undefined ? {} : { above: options.above }),
    read: (line) => {
      // 1. The answer typed, or the default for an empty line; none at all is asked again
      const typed = line.trim();
      const answer = typed === '' ? options.default : typed;
      if (answer === undefined) {
        return { problem: NEEDED };
      }

      // 2. A typed answer holding a character that isn't shown, asked again
      if (UNSHOWN.test(typed)) {
        return { problem: UNSEEN };
      }

      // 3. Then the caller's check
      const problem = options.check?.(answer);
      return problem === undefined ? { answer } : { problem };
    }
  };
}

// The hint a default is shown as: in its own look when it has one, else plain, for the hint's grey
function hintOf(text: string, look: Look | undefined): string | LookedText {
  return look === undefined ? text : { text, look };
}
