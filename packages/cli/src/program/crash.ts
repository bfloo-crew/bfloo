// What a run ends with when it throws: a bug in bfloo, by the Results rule, said as an error with
// exit code 3, so a script tells it apart from a check that failed

import { asCommand, say } from '@bfloo/words';

import { errorBlock } from '../output/error-block.ts';
import type { Outcome } from '../output/types.ts';
import { VERSION } from '../version/version.ts';

// The heading of what was thrown, shown above its lines: the rest of the message and the stack
const DETAILS_HEADING = 'Details';

/**
 * The outcome of a run that threw: on stderr, an error saying that bfloo crashed and the message's
 * first line, the version of bfloo, then the rest of the message and the error's stack, every line
 * kept whole under a `Details` heading, and what to do about it; exit code 3. A message with
 * nothing in it leaves the summary at `bfloo crashed`, with no colon.
 *
 * ```
 * ✗ bfloo crashed: Cannot read properties of undefined (reading 'name')
 *
 *   version   0.0.0-dev
 *
 *   Details
 *   │     at renderEnv (…)
 *
 *   Next: This is a bug in bfloo: please report it, with the command you ran and the lines above.
 * ```
 *
 * The command isn't known where a crash is caught, so the next step asks for it.
 *
 * @param error - What the run threw: an `Error`, or anything else, written as text.
 * @returns The outcome to end with.
 */
export function crashed(error: unknown): Outcome {
  // 1. What it threw, its first line in the summary; and the stack below the message, which the
  // stack's first lines repeat
  const message = error instanceof Error ? error.message : String(error);
  const [first = '', ...more] = message.split('\n');
  const stack =
    error instanceof Error ? (error.stack ?? '').split('\n').slice(message.split('\n').length) : [];

  // 2. The error: the version, the rest of the message and the stack, every line kept, and what
  // to do
  const lines = [...more, ...stack.filter((line) => line.trim() !== '')];
  return {
    exitCode: 3,
    stdout: [],
    stderr: errorBlock({
      summary:
        first === ''
          ? say`${asCommand('bfloo')} crashed`
          : say`${asCommand('bfloo')} crashed: ${first}`,
      fields: [{ label: 'version', value: [VERSION] }],
      output: { heading: DETAILS_HEADING, lines, keep: lines.length },
      next: say`This is a bug in ${asCommand('bfloo')}: please report it, with the command you ran and the lines above.`
    })
  };
}
