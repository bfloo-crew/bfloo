// A file's problems as a person reads them in a terminal: each place an editor can jump to, its
// message and the text that puts it right

import type { Problem } from '../lib/problems.ts';
import { asKey, asPath, say } from '../lib/utils/words.ts';
import { SHOWN_PROBLEMS } from './constants.ts';
import { verbatim } from './layout.ts';
import type { Line, Text } from './types.ts';

/**
 * Renders the problems of one file, in the order given, a blank line between each:
 *
 * - the place, `file:line:column`, as a path, then its key path, as a key, when it has one;
 * - the message, its keys marked, indented two spaces;
 * - the fix, indented four, never wrapped, as it is copied.
 *
 * Past the first {@link SHOWN_PROBLEMS}, the rest are counted on a last line:
 * `And 7 more problems.`
 *
 * @param file - The file, as the person should see it: relative to the folder they are in.
 * @param problems - The problems, in the order to show them.
 * @returns The lines to print.
 */
export function renderProblems(file: string, problems: readonly Problem[]): Text {
  // The problems shown, each its place, message and fix, a blank line before all but the first.
  // A long key path wraps to a line of its own, at the edge: it is one word, too wide to hang
  const shown = problems
    .slice(0, SHOWN_PROBLEMS)
    .flatMap<Line>(({ line, column, path, message, fix = [] }, index) => [
      ...(index === 0 ? [] : [[]]),
      [asPath(`${file}:${line}:${column}`), ...(path ? ['  ', asKey(path)] : [])],
      say`  ${message}`,
      ...fix.map((text) => verbatim([`    ${text}`]))
    ]);

  // The rest, counted on a last line
  const more = problems.length - SHOWN_PROBLEMS;
  if (more <= 0) {
    return shown;
  }
  return [...shown, [], [`And ${more} more ${more === 1 ? 'problem' : 'problems'}.`]];
}
