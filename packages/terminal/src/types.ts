// The types the terminal's files share: how a spinner's task ends, and what a question is

import type { MARKS } from './constants.ts';

/** How a task ended: one of the {@link MARKS} but `stopped`, which no task is ended with. */
export type Ending = Exclude<keyof typeof MARKS, 'stopped'>;

/**
 * A question, as one kind of question makes it (`textQuestion`, `confirmQuestion`,
 * `chooseQuestion`): what is shown, and how a typed line is read. The prompter shows every kind the
 * same way and knows none by name, so a new kind is a function that makes one of these.
 *
 * Shown as `? Database name (main)`, the answer typed after it; with rows, the rows below the
 * question, each indented by the prompter, and the answer typed on a line of its own, after `›`;
 * with lines above, those first, as they are.
 *
 * @typeParam Value - What an answer is.
 */
export interface Question<Value> {
  /** The question, one line, such as `Database name`. */
  text: string;
  /** A hint after it, in grey parentheses, such as the answer Enter gives; left out: none. */
  hint?: string;
  /** Lines shown below the question as given, such as a choice's numbered rows; left out: none. */
  rows?: readonly string[];
  /**
   * Lines shown above the question, as given, the first time it is asked: what the question is
   * about, such as what would be written; left out: none.
   */
  above?: readonly string[];
  /**
   * Whether only a line typed once the question shows answers it: a line typed before, as an
   * early Enter or a paste, is set aside, for a question whose yes does something, such as
   * writing files the person must have seen first. Left out: any line answers it.
   */
  fresh?: boolean;
  /**
   * Reads a line typed in answer.
   *
   * @param line - The line, without its line break, as typed.
   * @returns The answer, or why the line won't do ({@link Reading}).
   */
  read: (line: string) => Reading<Value>;
}

/**
 * How a question read one typed line: the answer, or why the line won't do, which the prompter
 * shows before asking again. A kind's own result; a command never sees one.
 *
 * @typeParam Value - What an answer is.
 */
export type Reading<Value> =
  | {
      /** The answer the line gives. */
      answer: Value;
    }
  | {
      /** Why the line won't do, in a sentence, such as `Type y or n, or press Enter for y.` */
      problem: string;
    };

/**
 * What a question asked came to: the answer, or why none will come.
 *
 * **Problems:** the input ended before an answer (Ctrl+D, a closed stdin); the prompter was closed
 * while the question waited.
 *
 * @typeParam Value - What an answer is.
 */
export type Answer<Value> =
  | {
      /** The answer, as the question read it. */
      answer: Value;
    }
  | {
      /** Why no answer will come, in a sentence. */
      problem: string;
    };
