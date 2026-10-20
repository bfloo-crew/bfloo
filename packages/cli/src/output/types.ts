// What a run of `bfloo` hands back: the text for each stream, with the styles it may be shown in,
// and the code to exit with. All of it stays a value until main.ts prints it, so a unit test reads
// it as it is (docs/testing/unit.md, "Output and exit codes")

/**
 * The code `bfloo` exits with.
 *
 * | Code | Meaning                                                                     |
 * | ---- | --------------------------------------------------------------------------- |
 * | `0`  | It did what was asked                                                       |
 * | `1`  | It fell short: a check failed, a read or write failed, or a person said no  |
 * | `2`  | The call was wrong: an unknown command or option, a value left out or bad   |
 * | `3`  | `bfloo` crashed: a bug in it, said on stderr with its stack                 |
 *
 * A script tells a wrong call, a failed check and a bug apart by the code alone.
 */
export type ExitCode = 0 | 1 | 2 | 3;

/**
 * How a span of text is shown when its stream is in colour; without colour it is plain text.
 *
 * | Option   | Used for                                                                  |
 * | -------- | ------------------------------------------------------------------------- |
 * | `bold`   | The help's headings, a problem's place, the environment names of a report |
 * | `green`  | A mark of success (✓), as the spinner of `@bfloo/terminal` ends with it   |
 * | `yellow` | A mark of something to know (⚠)                                           |
 * | `red`    | A mark of failure (✗)                                                     |
 * | `gray`   | A mark of nothing done (–), and its text                                  |
 */
export type Style = 'bold' | 'green' | 'yellow' | 'red' | 'gray';

/** A piece of a line: plain text, or text with a {@link Style}. */
export type Span = string | StyledSpan;

/** Text shown in a {@link Style} when its stream is in colour. */
export interface StyledSpan {
  /** The text, the same with colour or without. */
  text: string;
  /** How it is shown in colour. */
  style: Style;
}

/** One line of output, its spans in order, without the line break. `[]` is a blank line. */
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
