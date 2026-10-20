// Test only: a scripted `ask` for the specs of a command that asks
// (commands/init/questions.unit.spec.ts, commands/init/command.integration.spec.ts): the real
// prompter, answered with the lines given, in order, keeping what it showed and what it asked

import { createPrompter, type LineInput, type Question } from '@bfloo/terminal';

import type { Context } from '../program/types.ts';

/** A scripted way to ask, what it showed, and what it asked. */
export interface ScriptedAsk {
  /** What a command's Context gives it, as main.ts's own would on a terminal. */
  ask: NonNullable<Context['ask']>;
  /** Everything the questions showed, as written, without colour. */
  shown: () => string;
  /** Each question asked, in order, as its kind made it. */
  questions: () => Question<unknown>[];
  /** The lines not yet used as answers: none left once every line answered a question. */
  left: () => number;
}

/**
 * Makes a way to ask that answers with the lines given, one a line read, then ends the input, as
 * a person pressing Ctrl+D would; each typed once its question shows. The questions are the real
 * prompter's, so their checks and retries run as on a terminal.
 *
 * @param lines - The lines typed, in order, without their line breaks.
 * @returns The scripted ask ({@link ScriptedAsk}).
 */
export function scriptedAsk(...lines: string[]): ScriptedAsk {
  // 1. The lines, each handed over as typed once its question shows; none once they run out
  const queue = [...lines];
  const input: LineInput = {
    next: () => {
      const text = queue.shift();
      return Promise.resolve(text === undefined ? undefined : { text, early: false });
    },
    close: () => {}
  };

  // 2. The real prompter on them, what it shows kept
  let shown = '';
  const prompter = createPrompter(input, {
    write: (text) => {
      shown += text;
    },
    colour: false
  });

  // 3. Each question kept as it is asked
  const questions: Question<unknown>[] = [];
  return {
    ask: (question) => {
      questions.push(question);
      return prompter.ask(question);
    },
    shown: () => shown,
    questions: () => [...questions],
    left: () => queue.length
  };
}
