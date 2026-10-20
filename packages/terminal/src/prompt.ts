// The prompter: questions asked one at a time, a line typed in answer to each, asked again with
// what was wrong while the line won't do. Every kind of question is shown the same way
// (`Question`); where the lines come from and go to is given, so a spec types them itself

import { MARKS, QUESTION_MARKS } from './constants.ts';
import { paint, paintLine } from './paint.ts';
import { printableLine } from './printable.ts';
import type { Answer, Colours, Look, LookLine, Question } from './types.ts';

/** A line typed in answer, as a {@link LineInput} hands it over. */
export interface TypedLine {
  /** The line, without its line break. */
  text: string;
  /**
   * Whether it was typed before its question was shown: the terminal echoed it above the question,
   * so the question's own line is still open.
   */
  early: boolean;
}

/** Where a prompter's answers come from: lines typed, one at a time. */
export interface LineInput {
  /**
   * Waits for the next line typed.
   *
   * @returns The line; `undefined` once the input has ended, failed or been closed.
   */
  next: () => Promise<TypedLine | undefined>;
  /** Lets the input go, so it no longer keeps the process running; a line awaited gets none. */
  close: () => void;
}

/** Where a prompter shows its questions, and in how many colours (`coloursOf`). */
export interface PromptOutput {
  /** Writes text to the stream, as it is. */
  write: (text: string) => void;
  /** How many colours the stream shows: `0` for none. */
  colours: Colours;
}

/**
 * Questions asked of a person, one at a time ({@link Question}), and the input let go once the
 * run is done with it.
 */
export interface Prompter {
  /**
   * Asks a question, and asks it again, with what was wrong, until a line typed answers it.
   *
   * **Problems:** the input ended before an answer (Ctrl+D, a closed or failed stdin); the
   * prompter was closed while the question waited, or before it was asked.
   *
   * @typeParam Value - What an answer is.
   * @param question - The question, as a kind makes it: `textQuestion`, `confirmQuestion` or
   * `chooseQuestion`.
   * @returns The answer, or why none will come ({@link Answer}).
   * @throws {Error} When another question waits for its answer: questions are asked one at a time.
   */
  ask: <Value>(question: Question<Value>) => Promise<Answer<Value>>;
  /**
   * Lets the input go, as the run ends or is stopped (Ctrl+C): a question waiting has its line
   * ended, so what is written next starts on a line of its own, and gets a problem as its answer.
   * Every question after gets one too. Safe to call more than once.
   */
  close: () => void;
}

// What a question gets when the input ends before a line answers it
const ENDED = 'No answer came: the input ended.';

// What a question gets when the prompter closes before a line answers it
const CLOSED = 'No answer came: the questions were stopped.';

/**
 * Makes a prompter ({@link Prompter}) reading lines from an input and showing questions on an
 * output; `promptOn` makes one for a terminal, in one line.
 *
 * A question shows as `? Database name (main)`, the answer typed after it; one with rows shows
 * them below it, and the answer is typed on a line of its own, after `›`; one with lines above
 * shows those first, once, rows and lines above each span in its look. A line that won't do
 * shows `✗` and what was wrong, then the question's line, or the `›`, again. A line typed before
 * its question was shown has the question's line ended first, or, for a question that takes only
 * a fresh answer, is set aside. Text is shown as `printableLine`
 * makes it, so a file's name can't rewrite the screen.
 *
 * @param input - Where the lines come from.
 * @param output - Where the questions are shown.
 * @returns The prompter.
 */
export function createPrompter(input: LineInput, output: PromptOutput): Prompter {
  // 1. Whether a question waits for its answer, and whether the prompter is closed
  let waiting = false;
  let closed = false;

  // 2. Text in a look, in the stream's colours; a line of spans, each made safe and in its look
  const painted = (look: Look, text: string) => paint(text, look, output.colours);
  const lineOf = (line: LookLine) => paintLine(line, output.colours, printableLine);

  // 3. A question's own line: its mark, its text and its hint, the answer typed after it. The
  // hint is grey, its parentheses too, but text in a look of its own keeps it
  const questionLine = (question: Question<unknown>) => {
    const { ask, hint } = QUESTION_MARKS;
    const after =
      question.hint === undefined
        ? ''
        : typeof question.hint === 'string'
          ? ` ${painted(hint.colour, `(${printableLine(question.hint)})`)}`
          : ` ${painted(hint.colour, '(')}${lineOf([question.hint])}${painted(hint.colour, ')')}`;
    return `${painted(ask.colour, ask.mark)} ${printableLine(question.text)}${after}`;
  };

  // 4. The line an answer is typed on, after a question's rows
  const replyLine = () => painted(QUESTION_MARKS.reply.colour, QUESTION_MARKS.reply.mark);

  // 5. A question shown the first time: the lines above it, its line, then, if it has rows, each
  // indented and the reply line below them
  const shown = (question: Question<unknown>) => {
    const above = (question.above ?? []).map((line) => `${lineOf(line)}\n`).join('');
    const rows = question.rows ?? [];
    const listed = rows.map((row) => `  ${lineOf(row)}\n`).join('');
    return rows.length === 0
      ? `${above}${questionLine(question)} `
      : `${above}${questionLine(question)}\n${listed}${replyLine()} `;
  };

  // 6. A question shown again after a line that won't do: what was wrong, then where to type
  const shownAgain = (question: Question<unknown>, problem: string) => {
    const wrong = `${painted(MARKS.fail.colour, MARKS.fail.mark)} ${printableLine(problem)}\n`;
    const again = (question.rows ?? []).length === 0 ? questionLine(question) : replyLine();
    return `${wrong}${again} `;
  };

  return {
    async ask(question) {
      // 7. One question at a time; none once closed
      if (waiting) {
        throw new Error('Questions are asked one at a time: the last one has no answer yet.');
      }
      if (closed) {
        return { problem: CLOSED };
      }

      // 8. The question shown, then each line read until one answers it
      waiting = true;
      try {
        output.write(shown(question));
        for (;;) {
          // 8a. No line: closed while it waited, which ended the line, or the input ended
          const line = await input.next();
          if (closed) {
            return { problem: CLOSED };
          }
          if (line === undefined) {
            output.write('\n');
            return { problem: ENDED };
          }

          // 8b. A line typed ahead: set aside for a question that takes only a fresh answer, the
          // question's line left for the next; otherwise the question's line ended, as no Enter
          // after it did
          if (line.early && question.fresh === true) {
            continue;
          }
          if (line.early) {
            output.write('\n');
          }

          // 8c. The answer, or the question asked again with what was wrong
          const read = question.read(line.text);
          if ('answer' in read) {
            return read;
          }
          output.write(shownAgain(question, read.problem));
        }
      } finally {
        waiting = false;
      }
    },

    close() {
      // 9. Closed once: a waiting question's line ended, then the input let go, which ends its
      // wait
      if (closed) {
        return;
      }
      closed = true;
      if (waiting) {
        output.write('\n');
      }
      input.close();
    }
  };
}
