// One of the team's commands run in one checkout: its end told as a value, and a failure as data
// with the end of its output (`pipeline/replay-problem.ts` says it in a person's words)

import { withoutEscapes } from '@bfloo/terminal';

import { runCommand } from '../lib/command.ts';
import { OUTPUT_KEPT } from './constants.ts';
import { blankOut } from './environment.ts';
import type { Ended, ReplayProblem, Side, StepName } from './types.ts';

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

// How a command that did not succeed ended, as data
function endedAs(
  run: { exit: number | null; signal: string | null; timedOut: boolean; aborted: boolean },
  limit: number
): Ended {
  if (run.timedOut) {
    return { found: 'timed_out', limit };
  }
  if (run.aborted) {
    return { found: 'interrupted' };
  }
  return run.exit === null
    ? { found: 'signal', signal: run.signal }
    : { found: 'exit', code: run.exit };
}

/**
 * Runs one command of the replay in a checkout: its end is a success only when it exits with
 * code 0 within its time limit and without being interrupted. The address and password are
 * blanked out of its output.
 *
 * @param step - Which command it is, for the problem of a failure.
 * @param at - Which commit it runs at.
 * @param ref - The commit as the caller named it.
 * @param command - The command line.
 * @param folder - The checkout it runs in.
 * @param context - The environment, secrets and time limit.
 * @returns Its exit code and the end of its output; or why it failed, as data
 * ({@link ReplayProblem}) with its output, which the caller words.
 * @throws {Error} When the shell can't be started (`runCommand`): a bug.
 */
export async function runStep(
  step: StepName,
  at: Side,
  ref: string,
  command: string,
  folder: string,
  context: StepContext
): Promise<{ exit: number; output: string } | { problem: ReplayProblem }> {
  // 1. The command run, its output kept to the last bytes and cleared of secrets
  const run = await runCommand({
    command,
    folder,
    env: context.env,
    timeLimit: context.timeLimit,
    keep: OUTPUT_KEPT,
    ...(context.signal === undefined ? {} : { signal: context.signal })
  });
  // The escapes taken out first, so a colour code written inside a secret can't hide it from
  // `blankOut`
  const output = blankOut(withoutEscapes(run.output), context.secrets);

  // 2. A success: it exited with 0 by itself
  if (run.exit === 0 && !run.timedOut && !run.aborted) {
    return { exit: 0, output };
  }

  // 3. A failure as data: which command, where, how it ended, and its output (empty when it
  // printed nothing)
  return {
    problem: {
      found: 'command',
      step,
      at,
      ref,
      command: blankOut(command, context.secrets),
      ended: endedAs(run, context.timeLimit),
      output: output.trim() === '' ? '' : output.trimEnd()
    }
  };
}
