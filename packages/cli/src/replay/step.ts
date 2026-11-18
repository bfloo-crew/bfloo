// One of the team's commands run in one checkout: its end told as a value, and a failure said in a
// person's words with the end of its output

import { asCommand, say, sentence, type Words } from '@bfloo/words';

import { runCommand } from '../lib/command.ts';
import { shortCommit } from '../lib/git.ts';
import { LINES_SHOWN, MS_PER_MINUTE, MS_PER_SECOND, OUTPUT_KEPT } from './constants.ts';
import { blankOut } from './environment.ts';
import type { Side, StepName } from './types.ts';

/** What a command is run with, the same for every command of a replay. */
export interface StepContext {
  /** The whole environment of the command. */
  env: Readonly<Record<string, string | undefined>>;
  /** What is blanked out of its output before anything is shown or kept. */
  secrets: readonly string[];
  /** The time it may run, in milliseconds. */
  timeLimit: number;
  /** When it aborts, the command is stopped; left out: it only stops by itself or at the limit. */
  signal?: AbortSignal;
}

/**
 * A time limit in the unit `--time-limit` takes: whole minutes, as `10 minutes` or `1 minute`. A
 * limit that is not a whole number of minutes (a caller other than `--time-limit`) is said in
 * seconds, never as a fraction of a minute.
 *
 * @param limit - The limit in milliseconds.
 * @returns The limit in words, such as `10 minutes`, `1 minute` or `1 s`.
 */
export function limitWords(limit: number): string {
  const minutes = limit / MS_PER_MINUTE;
  if (Number.isInteger(minutes) && minutes > 0) {
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  }
  return `${limit / MS_PER_SECOND} s`;
}

// How a command that did not succeed ended, in words
function endedAs(
  run: { exit: number | null; signal: string | null; timedOut: boolean; aborted: boolean },
  limit: number
) {
  if (run.timedOut) {
    return `it ran past its time limit of ${limitWords(limit)} and was stopped`;
  }
  if (run.aborted) {
    return 'it was stopped because the run was interrupted';
  }
  return run.exit === null
    ? `it was ended by ${run.signal ?? 'a signal'}`
    : `it exited with code ${run.exit}`;
}

// The last lines of an output as a sentence's tail: the lines themselves, or that there were none
function endOf(output: string): string {
  const lines = output.trimEnd().split('\n');
  return output.trim() === ''
    ? ' It printed nothing.'
    : `\nThe end of its output:\n${lines.slice(-LINES_SHOWN).join('\n')}`;
}

/**
 * Runs one command of the replay in a checkout: its end is a success only when it exits with
 * code 0 within its time limit and without being interrupted. The address and password are
 * blanked out of its output.
 *
 * @param step - Which command it is, for the words of a failure.
 * @param at - Which commit it runs at.
 * @param ref - The commit as the caller named it; a full hash is said in its short form.
 * @param command - The command line.
 * @param folder - The checkout it runs in.
 * @param context - The environment, secrets and time limit.
 * @returns Its exit code and the end of its output; or why it failed, in a person's words with the
 * last lines of its output.
 * @throws {Error} When the shell can't be started (`runCommand`): a bug.
 */
export async function runStep(
  step: StepName,
  at: Side,
  ref: string,
  command: string,
  folder: string,
  context: StepContext
): Promise<{ exit: number; output: string } | { problem: Words }> {
  // 1. The command run, its output kept to the last bytes and cleared of secrets
  const run = await runCommand({
    command,
    folder,
    env: context.env,
    timeLimit: context.timeLimit,
    keep: OUTPUT_KEPT,
    ...(context.signal === undefined ? {} : { signal: context.signal })
  });
  const output = blankOut(run.output, context.secrets);

  // 2. A success: it exited with 0 by itself
  if (run.exit === 0 && !run.timedOut && !run.aborted) {
    return { exit: 0, output };
  }

  // 3. A failure, in words: which command, where, how it ended, and the end of its output
  return {
    problem: sentence([
      say`The ${step} command ${asCommand(command)} failed at the ${at} commit '${shortCommit(ref)}': `,
      endedAs(run, context.timeLimit),
      '.',
      endOf(output)
    ])
  };
}
