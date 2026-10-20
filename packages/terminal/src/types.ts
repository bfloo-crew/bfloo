// The types the terminal's files share: how many colours a stream shows and the looks text takes
// in them, the marks a line is laid out by, how a spinner's task ends, and what a question is

import type { LOOKS, MARKS } from './constants.ts';

/**
 * How many colours a stream shows (`coloursOf`): `0`, none, its text plain; `16`, the basic
 * colours every terminal has; `256`, the shades most terminals have too.
 */
export type Colours = 0 | 16 | 256;

/** A look text is shown in on a stream in colour: one of the {@link LOOKS}. */
export type Look = keyof typeof LOOKS;

/** Text shown in a {@link Look} on a stream in colour, and plain on one without. */
export interface LookedText {
  /** The text, the same with colour or without. */
  text: string;
  /** How it is shown in colour. */
  look: Look;
}

/**
 * A mark in a line that takes no columns and says how the line is laid out when it is wrapped
 * (`wrapLine`): `hang`, where its continuation lines start, such as after a mark or a label padded
 * into a column (`HANG`); `verbatim`, a line never wrapped, such as text to copy (`VERBATIM`).
 */
export interface LayoutMark {
  /** What it says of the line. */
  readonly layout: 'hang' | 'verbatim';
}

/** A piece of a line: plain text, text in a look ({@link LookedText}), or a {@link LayoutMark}. */
export type LookSpan = string | LookedText | LayoutMark;

/** One line of spans, in order, without its line break. `[]` is a blank line. */
export type LookLine = readonly LookSpan[];

/** How a task ended: one of the {@link MARKS} but `stopped`, which no task is ended with. */
export type Ending = Exclude<keyof typeof MARKS, 'stopped'>;

/**
 * A question, as one kind of question makes it (`textQuestion`, `confirmQuestion`,
 * `chooseQuestion`): what is shown, and how a typed line is read. The prompter shows every kind the
 * same way and knows none by name, so a new kind is a function that makes one of these.
 *
 * Shown as `? Database name (main)`, the answer typed after it; with rows, the rows below the
 * question, each indented by the prompter, and the answer typed on a line of its own, after `›`;
 * with lines above, those first. Every line is wrapped to the terminal's width where the prompter
 * knows it, at its `HANG` (`wrapLine`).
 *
 * @typeParam Value - What an answer is.
 */
export interface Question<Value> {
  /** The question, one line, such as `Database name`; wrapped under its text. */
  text: string;
  /**
   * A hint after it, in grey parentheses, such as the answer Enter gives: plain text in grey, or
   * text in a look of its own, such as a variable's name in purple. Left out: none.
   */
  hint?: string | LookedText;
  /**
   * Lines shown below the question, such as a choice's numbered rows, each wrapped at its own
   * `HANG`; left out: none.
   */
  rows?: readonly LookLine[];
  /**
   * Lines shown above the question the first time it is asked, each wrapped at its `HANG` or under
   * its leading spaces: what the question is about, such as what would be written; left out: none.
   */
  above?: readonly LookLine[];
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
