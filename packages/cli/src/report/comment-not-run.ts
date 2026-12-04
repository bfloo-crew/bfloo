// The pull request comment of a review that could not run (as of 2026-11-30): the marker, the grey
// banner, a sentence that says what failed and at which commit, the compared line, the error's
// fields as a short list, the next step, and the end of the output the error carries in a dropdown.
// The Bfloo CLI writes it once it has resolved the two commits (`bfloo review`, `--comment` and
// `--summary`); the Action writes the same form for what fails before that (`action.yml`)

import type { Words } from '@bfloo/words';

import { keptLines, type ToolOutput } from '../output/error-block.ts';
import type { ProblemDocs } from '../output/problem-list.ts';
import { inlineCode } from '../review/inline-code.ts';
import { commitMarkdown, comparedMarkdown, type ComparedNames } from './comment-compared.ts';
import { foldLines, htmlText } from './comment-fold.ts';
import { bannerMarkdown } from './comment-images.ts';
import { type CommentPlace, NO_PLACE } from './comment-place.ts';
import {
  COMMENT_MARKER,
  COMMENT_MAX_CHARS,
  NOT_RUN_LINE_MAX_CHARS,
  NOT_RUN_VALUE_MAX_CHARS
} from './constants.ts';
import { codeFence, markdownText } from './markdown-words.ts';

/** One line of the comment's list: where or why, as a label and its words. */
export interface NotRunField {
  /** What it is, such as `command`; the list shows it with a capital. */
  label: string;
  /** Its value, as words, so a marked word keeps its mark. */
  value: Words;
}

/**
 * A run that could not be made, as the comment says it: the parts of a `RunProblem` the comment
 * uses (a `RunProblem` is one, as `report` may not import `pipeline`).
 */
export interface NotRunProblem {
  /** What failed, short and lowercase: `the migrate command failed at the base commit`. */
  what: Words;
  /**
   * The commit `what` is about, as a full hash; the sentence ends with it as a link, and a field
   * labelled `commit` is left out, as it would say it twice. Left out: no commit in the sentence.
   */
  commit?: string;
  /** Where and why, as labelled fields, each a line of the list; left out: no list. */
  fields?: readonly NotRunField[];
  /** The end of a tool's output, which the dropdown holds; left out, or no lines: no dropdown. */
  output?: ToolOutput;
  /** What to do, in lowercase and with a full stop: the words after `**Next:** `. */
  next: Words;
  /** The page that tells more, a line under the next step; left out: none. */
  see?: ProblemDocs;
}

// A text a person's or a tool's words wrote, made safe in a sentence, its spaces at the ends kept so
// the next piece of a sentence does not run into it
function safeText(text: string): string {
  const safe = markdownText(text);
  return `${/^\s/u.test(text) ? ' ' : ''}${safe}${safe !== '' && /\s$/u.test(text) ? ' ' : ''}`;
}

// A sentence of marked words as Markdown: each marked word in a code span, each other piece made
// safe, and, past `limit` characters, cut with an ellipsis
function wordsMarkdown(words: Words, limit?: number): string {
  const text = words
    .map((word) => (typeof word === 'string' ? safeText(word) : inlineCode(word.text)))
    .join('')
    .trim();
  const characters = [...text];
  return limit === undefined || characters.length <= limit
    ? text
    : `${characters.slice(0, limit).join('')}…`;
}

// A label with its first letter a capital, as the list shows it
function capitalised(label: string): string {
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

// The dropdown of the end of the output: its last lines, each cut to `NOT_RUN_LINE_MAX_CHARS`
// characters, in a block whose fence no backtick inside can end; none for no lines
function outputFold(output: ToolOutput | undefined): string[] {
  // 1. The lines the error shows, cut
  const lines = (output === undefined ? [] : keptLines(output)).map((line) =>
    [...line].slice(0, NOT_RUN_LINE_MAX_CHARS).join('')
  );
  if (lines.length === 0) return [];

  // 2. The dropdown, its summary saying how many lines it holds
  const summary =
    lines.length === 1 ? 'The last line it printed' : `The last ${lines.length} lines it printed`;
  return foldLines(htmlText(summary), [...codeFence(lines, 'text'), '']);
}

/**
 * Writes the comment of a review that could not run. Its first line is `COMMENT_MARKER`, so a
 * later run edits this comment as it does any other; then, a blank line between the parts:
 *
 * - the grey banner, "bfloo review could not run";
 * - `**Could not review:** <what failed>.`, and where a commit is known `**Could not review:**
 *   <what failed at the base commit>, [`f1e6839`](…).` (the commit a link when the repository's
 *   address is given);
 * - the compared line, as the other comments make it;
 * - the problem's fields as a list, `- Command: `make migrate``, a marked word in a code span, the
 *   plain words made safe, the database's address as the error says it, its password blanked;
 * - `**Next:** <the next step>`, and under it the page that tells more, when there is one;
 * - the end of the output the error carries, in a closed dropdown, "The last 20 lines it printed",
 *   a `text` block of its lines, each cut to `NOT_RUN_LINE_MAX_CHARS` characters.
 *
 * A field's value is cut when the whole would pass `COMMENT_MAX_CHARS` (a list of a thousand
 * tables the database holds), so the comment is always one GitHub takes.
 *
 * @param problem - What could not be done and why ({@link NotRunProblem}).
 * @param commits - The two commits the run resolved, as full hashes: the base is the merge base.
 * @param names - The branches and the repository's address ({@link ComparedNames}).
 * @param version - The CLI's version, which decides the ref the images are read at.
 * @param place - The database and the folder the comment is about, which the compared line ends
 * with ({@link CommentPlace}); left out: neither.
 * @returns The Markdown, ending with a newline.
 */
export function notRunComment(
  problem: NotRunProblem,
  commits: { base: string; head: string },
  names: ComparedNames,
  version: string,
  place: CommentPlace = NO_PLACE
): string {
  // 1. The text with each field's value cut to a number of characters, or whole
  const draw = (valueLimit: number | undefined): string => {
    // The sentence, with the commit when the problem names one
    const where =
      problem.commit === undefined
        ? ''
        : `, ${commitMarkdown(problem.commit, names.repositoryUrl)}`;

    // The list of fields, the commit's left out when the sentence holds it
    const list = (problem.fields ?? [])
      .filter(({ label }) => !(label === 'commit' && problem.commit !== undefined))
      .map(({ label, value }) => `- ${capitalised(label)}: ${wordsMarkdown(value, valueLimit)}`);
    const see =
      problem.see === undefined ? [] : [`${safeText(problem.see.see).trim()} ${problem.see.url}`];
    const lines = [
      COMMENT_MARKER,
      bannerMarkdown('not-run', version),
      '',
      `**Could not review:** ${wordsMarkdown(problem.what)}${where}.`,
      '',
      comparedMarkdown(
        { head: { commit: commits.head }, base: { commit: commits.base } },
        names,
        version,
        place
      ),
      '',
      ...(list.length === 0 ? [] : [...list, '']),
      `**Next:** ${wordsMarkdown(problem.next)}`,
      ...see,
      '',
      ...outputFold(problem.output)
    ];
    return `${lines.join('\n').trimEnd()}\n`;
  };

  // 2. Whole when it fits, else with the values cut
  const whole = draw(undefined);
  return whole.length <= COMMENT_MAX_CHARS ? whole : draw(NOT_RUN_VALUE_MAX_CHARS);
}
