// What a run of `bfloo` hands back: the text for each stream, each styled span marked by what it
// is, and the code to exit with. All of it stays a value until main.ts prints it, so a unit test
// reads it as it is (docs/testing/unit.md, "Output and exit codes")

import type { Ending, Label, LayoutMark, Link } from '@bfloo/terminal';
import type { Meaning } from '@bfloo/words';

import type { EXIT_CODES, OUTPUT_MARKS } from './constants.ts';

/**
 * The code `bfloo` exits with.
 *
 * | Code | Meaning                                                                     |
 * | ---- | --------------------------------------------------------------------------- |
 * | `0`  | It did what was asked                                                       |
 * | `1`  | It fell short: a check failed, a read or write failed, or a person said no  |
 * | `2`  | The call was wrong: an unknown command or option, a value left out or bad   |
 * | `3`  | `bfloo` crashed: a bug in it, said on stderr with its stack                 |
 * | `4`  | `review` or `gate` could not be completed: why is said on stderr            |
 *
 * `review` and `gate` use `1` for their verdict alone (a danger finding, a blocked deploy) and `4`
 * for everything else that stops them, a read or write that failed included, so a script tells a
 * wrong call, a verdict of no, a check that could not be made and a bug apart by the code alone.
 */
export type ExitCode = (typeof EXIT_CODES)[number];

/**
 * What a styled span of text is, which decides its look when its stream is in colour (`LOOK_OF`,
 * in `output/terminal.ts`); without colour it is plain text.
 *
 * | Style          | Marks                                                                    |
 * | -------------- | ------------------------------------------------------------------------ |
 * | `path`         | A file or a folder, and a problem's `file:line:column` (`Meaning`)       |
 * | `variable`     | An environment variable's name (`Meaning`)                               |
 * | `command`      | A command to run (`Meaning`)                                             |
 * | `key`          | A key in a file, or a problem's key path (`Meaning`)                     |
 * | `name`         | A thing's name, such as a table, a column, a branch (`Meaning`)          |
 * | `heading`      | The help's headings, the environment names of a report                   |
 * | `succeed`      | A mark of success (✓), as the spinner of `@bfloo/terminal` ends with it  |
 * | `warn`         | A mark of something to know (⚠)                                          |
 * | `fail`         | A mark of failure (✗)                                                    |
 * | `skip`         | A mark of nothing done (–)                                               |
 * | `skipped`      | The words after a mark of nothing done                                   |
 * | `note`         | A mark of information (•)                                                |
 * | `code`         | A finding's code, at a line's right edge: dim                            |
 * | `dim`          | Secondary text, such as a commit, a note under a line, a footer: dim     |
 * | `together`     | Plain text that wrapping keeps whole, such as a code with its meaning    |
 * | `dim-together` | Dim text that wrapping keeps whole, such as one item of a dim list       |
 *
 * The `command` style, as `name`, `together` and `dim-together`, is never broken across lines.
 */
export type Style =
  Meaning | 'heading' | Ending | 'skipped' | 'note' | 'code' | 'dim' | 'together' | 'dim-together';

/**
 * The name of a mark: one of the {@link OUTPUT_MARKS}, which say what each means and how it looks.
 */
export type MarkName = keyof typeof OUTPUT_MARKS;

/**
 * A piece of a line: plain text, text with a {@link Style}, a label (`Label`: a badge on a
 * terminal in colour, the word between two dots anywhere else), a link (`Link`: clickable where
 * the stream shows links, its text alone elsewhere), or a mark of how the line is wrapped on a
 * terminal (`LayoutMark`: `HANG`, where its continuation lines start; `VERBATIM`, never wrapped,
 * for text to copy; `RIGHT`, after which text goes to the right edge; `continuation`, what its
 * continuation lines start with). Words (`Words`) are spans, so a sentence is a line as it is.
 */
export type Span = string | StyledSpan | Label | Link | LayoutMark;

/** Text shown in the look of its {@link Style} when its stream is in colour. */
export interface StyledSpan {
  /** The text, the same with colour or without. */
  text: string;
  /** What it is. */
  style: Style;
}

/**
 * One line of output, its spans in order, without the line break. `[]` is a blank line. On a
 * terminal it is wrapped to its width (`render`): its continuation lines start under its text,
 * after its leading spaces, or at its `HANG`.
 */
export type Line = readonly Span[];

/** Text for one stream, a line at a time. Empty: nothing is written to the stream. */
export type Text = readonly Line[];

/** What a run of `bfloo` ended with: what to write to each stream, and the code to exit with. */
export interface Outcome {
  /** The code to exit with. */
  exitCode: ExitCode;
  /** What was asked for: the help, the version, a command's report, whether a project is here. */
  stdout: Text;
  /** What went wrong, and what to do about it. */
  stderr: Text;
}
