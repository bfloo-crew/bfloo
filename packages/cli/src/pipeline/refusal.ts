// What `bfloo review` and `bfloo gate` say when a run could not be made, pure: the problems as text
// on stderr or as a `--json` document

import { plain, type Words } from '@bfloo/words';

import { COULD_NOT_BE_MADE } from '../output/constants.ts';
import { type JsonProblem, problemsJson } from '../output/json.ts';
import type { Line, Outcome, Span } from '../output/types.ts';
import type { Format } from '../program/types.ts';

// A sentence as the lines it holds: a line break inside plain text starts a line, as a command's
// output does, and the marked words stay as they are
function linesOf(words: Words): Line[] {
  // 1. Each word added to the line being built; plain text split at its breaks
  const lines: Line[] = [];
  let current: Span[] = [];
  for (const word of words) {
    if (typeof word !== 'string') {
      current.push(word);
      continue;
    }
    word.split('\n').forEach((part, index) => {
      // A break before the part ends the line before it
      if (index > 0) {
        lines.push(current);
        current = [];
      }
      if (part !== '') current.push(part);
    });
  }

  // 2. The last line
  lines.push(current);
  return lines;
}

/**
 * Says that the run could not be made, in the form asked for: on stderr as text, one line per
 * problem (a problem that holds line breaks, such as the end of a failed command's output, one
 * line for each), or on stdout as a `--json` document's `problems`, one per problem. A run that
 * could not be made writes no file; only `write_failed` comes after a run that was made, and
 * after the files that could be written were.
 *
 * @param kind - What kind of problem it is, as a script can branch on.
 * @param problems - What is wrong and what to do about it, each in a person's words.
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @param exitCode - `2` for a call that was wrong; left out, `COULD_NOT_BE_MADE` (`4`) for a run
 *   that could not be made, so no call site spells it.
 * @returns What the command ends with.
 */
export function refusal(
  kind: JsonProblem['kind'],
  problems: readonly Words[],
  format: Format,
  exitCode: 2 | typeof COULD_NOT_BE_MADE = COULD_NOT_BE_MADE
): Outcome {
  // Said in the form asked for
  if (format === 'json') {
    return {
      exitCode,
      stdout: problemsJson(problems.map((words) => ({ kind, message: plain(words) }))),
      stderr: []
    };
  }
  return { exitCode, stdout: [], stderr: problems.flatMap(linesOf) };
}
