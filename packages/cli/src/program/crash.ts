// What a run ends with when it throws: a bug in bfloo, by the Results rule, said plainly with exit
// code 3, so a script tells it apart from a check that failed

import { withFullStop } from '../lib/utils/english.ts';
import { verbatim } from '../output/layout.ts';
import type { Outcome } from '../output/types.ts';

/**
 * The outcome of a run that threw: on stderr, that bfloo crashed, what it threw, and what to do,
 * then the error's stack, a line each, for the report; exit code 3.
 *
 * ```
 * bfloo crashed: Cannot read properties of undefined (reading 'name').
 * This is a bug in bfloo: please report it, with the command you ran.
 *     at renderEnv (…)
 * ```
 *
 * @param error - What the run threw: an `Error`, or anything else, written as text.
 * @returns The outcome to end with.
 */
export function crashed(error: unknown): Outcome {
  // 1. What it threw, its first line ended as a sentence; and the stack below the message, which
  // the stack's first lines repeat
  const message = error instanceof Error ? error.message : String(error);
  const [first = '', ...more] = message.split('\n');
  const stack =
    error instanceof Error ? (error.stack ?? '').split('\n').slice(message.split('\n').length) : [];

  // 2. Said plainly first, then the rest of the message and the stack, a line each, never
  // wrapped, as they are pasted into the report
  return {
    exitCode: 3,
    stdout: [],
    stderr: [
      [`bfloo crashed: ${withFullStop(first)}`],
      ...more.map((line) => verbatim([line])),
      ['This is a bug in bfloo: please report it, with the command you ran.'],
      ...stack.filter((line) => line.trim() !== '').map((line) => verbatim([line]))
    ]
  };
}
