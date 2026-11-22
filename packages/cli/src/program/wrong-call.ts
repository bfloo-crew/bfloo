// What a command ends with when the call was wrong, exit code 2: each problem as an error block on
// stderr, the one next step said once at the end, or as a `--json` document's problems. One place,
// so a call the parser refuses and an option a command refuses read the same way

import { asCommand, plain, say, type Words } from '@bfloo/words';

import { withFullStop } from '../lib/utils/english.ts';
import { errorBlock, type ErrorField } from '../output/error-block.ts';
import { problemsJson } from '../output/json.ts';
import type { Line, Outcome } from '../output/types.ts';
import type { Format } from './types.ts';

/** One thing wrong with a call. */
export interface CallProblem {
  /** What is wrong, one sentence, without its full stop; its names and options marked. */
  summary: Words;
  /** What else is worth knowing, as labelled fields; left out: none. */
  fields?: readonly ErrorField[];
  /**
   * What `--json` says of it, a problem each, as plain text; left out: the summary's text alone,
   * ended with its full stop.
   * For a problem that holds several, such as options a call left out, a script gets each apart.
   */
  messages?: readonly string[];
}

/**
 * How a call is named in a sentence: `bfloo`, or `bfloo review` for a command.
 *
 * @param command - The command's name; left out for `bfloo` itself.
 * @returns The call, as typed.
 */
export function callOf(command?: string): string {
  return command === undefined ? 'bfloo' : `bfloo ${command}`;
}

/**
 * Says where to look for the options: the help of the command, or of `bfloo` itself.
 *
 * @param command - The command's name; left out for `bfloo` itself.
 * @returns The next step, as words.
 */
export function optionsHelp(command?: string): Words {
  return say`${asCommand(`${callOf(command)} --help`)} lists every option.`;
}

/**
 * Says that the call was wrong, with exit code 2: on stderr as one error block for each problem,
 * a blank line between them and the next step after the last only; or on stdout as a `--json`
 * document's `invalid_option` problems.
 *
 * @param problems - What is wrong, in the order of the call; at least one.
 * @param next - What to do, the words after `Next: `, said once.
 * @param format - `text` for a person, `json` when the command was given `--json`; left out:
 * `text`.
 * @returns What the command ends with.
 */
export function wrongCall(
  problems: readonly CallProblem[],
  next: Words,
  format: Format = 'text'
): Outcome {
  // 1. A script's form: every problem, or the several a problem holds, with its message
  if (format === 'json') {
    return {
      exitCode: 2,
      stdout: problemsJson(
        problems.flatMap(({ summary, messages }) =>
          (messages ?? [withFullStop(plain(summary))]).map((message) => ({
            kind: 'invalid_option',
            message
          }))
        )
      ),
      stderr: []
    };
  }

  // 2. A person's: a block for each, the next step on the last, a blank line between them
  const blocks = problems.map(({ summary, fields }, index): Line[] =>
    errorBlock({
      summary,
      ...(fields === undefined ? {} : { fields }),
      ...(index === problems.length - 1 ? { next } : {})
    })
  );
  return {
    exitCode: 2,
    stdout: [],
    stderr: blocks.flatMap((block, index) => (index === 0 ? block : [[], ...block]))
  };
}
