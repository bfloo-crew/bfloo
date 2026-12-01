// What `bfloo review` and `bfloo gate` say when a run could not be made, pure: each problem drawn as
// an error (`errorBlock`) on stderr, or as a message in a `--json` document

import { plain, type Words } from '@bfloo/words';

import { withFullStop } from '../lib/utils/english.ts';
import { COULD_NOT_BE_MADE } from '../output/constants.ts';
import { errorBlock, keptLines } from '../output/error-block.ts';
import { type JsonProblem, problemsJson } from '../output/json.ts';
import { urlLink } from '../output/links.ts';
import type { Line, Outcome, Text } from '../output/types.ts';
import type { Format } from '../program/types.ts';
import type { Refused, RunCommand, RunProblem } from './types.ts';

// The summary of a problem: `bfloo review could not be made: ` and what failed; for a problem that
// stands on its own (a file that could not be written), `bfloo review ` and what it says
function summaryOf(problem: RunProblem, command: RunCommand): Words {
  const lead =
    problem.standalone === true ? `bfloo ${command} ` : `bfloo ${command} could not be made: `;
  return [lead, ...problem.what];
}

// A sentence of the next step as a script reads it: its first letter a capital, unless a command
// starts it (a marked word), which stays as typed
function capitalised(next: Words): string {
  const text = plain(next);
  return typeof next[0] === 'string' ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text;
}

// A problem as the one string a `--json` message holds: the summary and each field as sentences,
// the end of the tool's output on lines of its own, then the next step
function messageOf(problem: RunProblem, command: RunCommand): string {
  // 1. The summary and the fields, a sentence each
  const sentences = [
    withFullStop(plain(summaryOf(problem, command))),
    ...(problem.fields ?? []).map(({ label, value }) => `${label}: ${withFullStop(plain(value))}`)
  ].join(' ');

  // 2. The tool's output, the last lines of it, as the text shows them
  const { output } = problem;
  const shown =
    output === undefined || output.lines.length === 0
      ? ''
      : `\n${output.heading}:\n${keptLines(output).join('\n')}\n`;

  // 3. The fix, as the text shows it: `Fix:` and each line to write, on lines of their own
  const fix = problem.fix ?? [];
  const fixed = fix.length === 0 ? '' : `\nFix:\n${fix.join('\n')}\n`;

  // 4. The next step, after the output and the fix on a line of its own, else after the sentences;
  // the page that tells more follows it (step 5)
  const apart = `${shown}${fixed}`;

  // 5. The page that tells more, after the next step as the text shows it (as of 2026-11-23)
  const see = problem.see === undefined ? '' : ` ${problem.see.see} ${problem.see.url}`;
  return `${sentences}${apart === '' ? ' ' : apart}${capitalised(problem.next)}${see}`;
}

// A problem as the lines of an error: its summary, fields, output and next step
function blockOf(problem: RunProblem, command: RunCommand): Line[] {
  return errorBlock({
    summary: summaryOf(problem, command),
    ...(problem.fields === undefined ? {} : { fields: problem.fields }),
    ...(problem.output === undefined ? {} : { output: problem.output }),
    ...(problem.fix === undefined ? {} : { fix: problem.fix }),
    next: problem.next,
    ...(problem.see === undefined ? {} : { see: [`${problem.see.see} `, urlLink(problem.see.url)] })
  });
}

/**
 * Says that the run could not be made, in the form asked for: on stderr as one error block for
 * each problem (`errorBlock`: a summary, labelled fields, the end of a tool's output, one
 * `Next:`), a blank line between them, or on stdout as a `--json` document's `problems`, one per
 * problem, its message the same in one string: the summary and each `label: value` as sentences,
 * the heading and the last lines of the tool's output on lines of their own, then the next step
 * and, when the problem has one, the page that tells more (`see`, as of 2026-11-23). A
 * run that could not be made writes no file here: `refusal` only says it. A command that has the
 * two commits resolved writes the comment of a review that could not run after it
 * (`notRunOutcome`), and `write_failed` comes after a run that was made, and after the files that
 * could be written were.
 *
 * @param kind - What kind of problem it is, as a script can branch on.
 * @param problems - What is wrong and what to do about it ({@link RunProblem}).
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @param command - The command that could not be made ({@link RunCommand}).
 * @param afterChecklist - `true` when the run's checklist was shown on stderr before this: the
 * text then starts with a blank line, which sets the error apart from the checklist. Left out
 * (`false`): the error is the first thing on stderr. A `--json` document is the same either way.
 * @returns What the command ends with: exit code `COULD_NOT_BE_MADE` (`4`). A call that was wrong
 * is `wrongCall`'s.
 */
export function refusal(
  kind: JsonProblem['kind'],
  problems: readonly RunProblem[],
  format: Format,
  command: RunCommand,
  afterChecklist = false
): Outcome {
  // 1. Said in the form asked for: a script's, a message for each problem
  if (format === 'json') {
    return {
      exitCode: COULD_NOT_BE_MADE,
      stdout: problemsJson(runProblemsJson(kind, problems, command)),
      stderr: []
    };
  }

  // 2. A person's: a block for each problem, a blank line between them, and one before the first
  // when a checklist was shown above it
  return {
    exitCode: COULD_NOT_BE_MADE,
    stdout: [],
    stderr: runProblemsText(problems, command, afterChecklist)
  };
}

/**
 * Says each problem of a run as a `--json` problem of its kind: its message the one string
 * `refusal` writes (as of 2026-11-30). A command that adds problems to a document of its own
 * (`withUnwritten`) joins these to it.
 *
 * @param kind - What kind of problem each is, as a script can branch on.
 * @param problems - What is wrong and what to do about it ({@link RunProblem}).
 * @param command - The command that could not be made ({@link RunCommand}).
 * @returns The problems of the document, in the order given.
 */
export function runProblemsJson(
  kind: JsonProblem['kind'],
  problems: readonly RunProblem[],
  command: RunCommand
): JsonProblem[] {
  return problems.map((problem) => ({ kind, message: messageOf(problem, command) }));
}

/**
 * Says each problem of a run as an error block on stderr, a blank line between them
 * (as of 2026-11-30).
 *
 * @param problems - What is wrong and what to do about it ({@link RunProblem}).
 * @param command - The command that could not be made ({@link RunCommand}).
 * @param separated - `true` when something is on stderr before the first block, a checklist or
 * another error, so a blank line sets it apart; `false`: the first block is the first thing.
 * @returns The lines of the blocks.
 */
export function runProblemsText(
  problems: readonly RunProblem[],
  command: RunCommand,
  separated: boolean
): Text {
  return problems.flatMap((problem, index) => {
    const block = blockOf(problem, command);
    return index === 0 && !separated ? block : [[], ...block];
  });
}

/**
 * Says that the run could not be made, as `refusal` does, and keeps the problem as data
 * (as of 2026-11-30) so the command can write it in the pull request comment too.
 *
 * @param kind - What kind of problem it is, as a script can branch on.
 * @param problem - What is wrong and what to do about it ({@link RunProblem}).
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @param command - The command that could not be made ({@link RunCommand}).
 * @param afterChecklist - `true` when the run's checklist was shown on stderr before this.
 * @returns The outcome `refusal` makes, the problem, and what the run ends with when files could
 * not be written (`Refused.withUnwritten`): the problem, then each file as a `write_failed`
 * problem.
 */
export function refused(
  kind: JsonProblem['kind'],
  problem: RunProblem,
  format: Format,
  command: RunCommand,
  afterChecklist = false
): Refused {
  return {
    outcome: refusal(kind, [problem], format, command, afterChecklist),
    problem,
    withUnwritten: (unwritten) =>
      format === 'json'
        ? {
            exitCode: COULD_NOT_BE_MADE,
            stdout: problemsJson([
              ...runProblemsJson(kind, [problem], command),
              ...runProblemsJson('write_failed', unwritten, command)
            ]),
            stderr: []
          }
        : {
            exitCode: COULD_NOT_BE_MADE,
            stdout: [],
            stderr: [
              ...runProblemsText([problem], command, afterChecklist),
              ...runProblemsText(unwritten, command, true)
            ]
          }
  };
}
