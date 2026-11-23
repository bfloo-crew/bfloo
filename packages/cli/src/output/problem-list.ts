// A file's problems as a person reads them in a terminal: an error that counts them, each numbered
// with the place an editor can jump to, its message and the text that puts it right, and what to
// do next with the link to every option

import { padTo } from '@bfloo/terminal';
import { asKey, asPath } from '@bfloo/words';

import type { Problem } from '../lib/problems.ts';
import { ERROR_INDENT, SHOWN_PROBLEMS } from './constants.ts';
import { errorBlock } from './error-block.ts';
import { fixLines } from './fix.ts';
import { hung, indented } from './layout.ts';
import { urlLink } from './links.ts';
import type { Line, Text } from './types.ts';

// The spaces between a problem's number and its place
const NUMBER_GAP = 2;

/** Where a file's every option is told, and how the last line of its problems says so. */
export interface ProblemDocs {
  /** The words before the link, ending with their colon: `See every config option:`. */
  see: string;
  /** The URL of the page that tells every option of the file. */
  url: string;
}

// The word for a count of problems, `problem` for one: this area can't reach `report/plural`
function problemWord(count: number): string {
  return count === 1 ? 'problem' : 'problems';
}

/**
 * Renders the problems of one file as an error (`errorBlock`), in the order given:
 *
 * - the heading, `✗` and `<file> has 2 problems`, bold: the count is always the total;
 * - each problem numbered, a blank line between them: its number, then the place,
 *   `file:line:column`, as a path, and its key path, as a key, when it has one; its message
 *   under the place, its keys marked, which carries on under itself where it wraps; and its fix,
 *   when it has one, as `Fix:` and the text to write behind a dim edge, never wrapped
 *   (`fixLines`), under the message. The numbers are padded to the widest, so every place and
 *   message starts in one column;
 * - past the first {@link SHOWN_PROBLEMS}, the rest are counted on a line under the last shown:
 *   `And 7 more problems.`;
 * - the next step, `Next: put them right in <file>.`, and under it, at the same indent,
 *   `<see> <link>` (`See every config option: <link>` for the config), the link whole and drawn
 *   as a link (`errorBlock`'s `see`).
 *
 * @param file - The file, as the person should see it: relative to the folder they are in.
 * @param problems - The problems, in the order to show them.
 * @param docs - The words and the URL of the page that tells every option of the file
 * ({@link ProblemDocs}), each file's reader giving its own.
 * @returns The lines to print. None for no problems.
 */
export function renderProblems(
  file: string,
  problems: readonly Problem[],
  docs: ProblemDocs
): Text {
  // 1. Nothing to say for no problems
  if (problems.length === 0) {
    return [];
  }

  // 2. The heading and the next step, from the error block: the count is the total of problems
  const [heading, ...next] = errorBlock({
    summary: [asPath(file), ` has ${problems.length} ${problemWord(problems.length)}`],
    next: [`put ${problems.length === 1 ? 'it' : 'them'} right in `, asPath(file), '.'],
    see: [`${docs.see} `, urlLink(docs.url)]
  });

  // 3. The columns: the widest number padded to, and where the place and message start
  const listed = problems.slice(0, SHOWN_PROBLEMS);
  const numberWidth = String(listed.length).length;
  const margin = ERROR_INDENT + numberWidth + NUMBER_GAP;

  // 4. Each problem shown, a blank line before it: its number and place, its message hung under
  // the place, and its fix. A long key path wraps to a line of its own at the place, where it
  // is one word, too wide to hang
  const shown = listed.flatMap<Line>(({ line, column, path, message, fix = [] }, index) => [
    [],
    hung(
      [' '.repeat(ERROR_INDENT), padTo(String(index + 1), numberWidth), ' '.repeat(NUMBER_GAP)],
      [asPath(`${file}:${line}:${column}`), ...(path ? ['  ', asKey(path)] : [])]
    ),
    hung([' '.repeat(margin)], message),
    ...fixLines(fix).map((fixLine) => indented(fixLine, margin))
  ]);

  // 5. The rest, counted on a line under the last shown
  const more = problems.length - listed.length;
  const rest: Line[] =
    more > 0 ? [[], indented([`And ${more} more ${problemWord(more)}.`], ERROR_INDENT)] : [];

  return [heading, ...shown, ...rest, ...next];
}
