// What every error is shown as, in rustc's shape: what happened, in bold, after a mark; where and
// why as short labelled fields; a tool's own output, its last lines only, in a block with an edge;
// then what to do

import { displayWidth, printableLine, VERBATIM } from '@bfloo/terminal';

import { COLUMN_GAP, ERROR_INDENT, OUTPUT_EDGE } from './constants.ts';
import { columnLine, hung, indented } from './layout.ts';
import { nextStep } from './next-step.ts';
import { asDim, mark } from './spans.ts';
import type { Line, Span } from './types.ts';

/** One labelled field of an error: where or why, in two columns. */
export interface ErrorField {
  /** What it is, shown dim, such as `command`; one line. */
  label: string;
  /** Its value. */
  value: Line;
}

/** A tool's own output, as an error shows the end of it. */
export interface ToolOutput {
  /** What it is, shown dim above the block, such as `The end of its output`. */
  heading: string;
  /** Its lines, all of them, as the tool wrote them; each is shown whole, never wrapped. */
  lines: readonly string[];
  /** How many of the last lines are shown; the rest are counted. */
  keep: number;
}

/** What {@link errorBlock} draws. */
export interface ErrorBlock {
  /** What happened, one sentence, shown bold after `✗`; its marked words keep their own look. */
  summary: Line;
  /** Where and why, as labelled fields; left out: none. */
  fields?: readonly ErrorField[];
  /** A tool's output; left out, or with no lines: none. */
  output?: ToolOutput;
  /** What to do, the words after `Next: ` (`nextStep`); left out: none. */
  next?: Line;
}

// A line's plain text made bold, its marked words as they are
function bolded(line: Line): Line {
  return line.map((span): Span =>
    typeof span === 'string' ? { text: span, style: 'heading' } : span
  );
}

// The block of a tool's output: its heading, then its last `keep` lines each behind a dim edge,
// and a dim count first of the ones left out
function outputLines({ heading, lines, keep }: ToolOutput): Line[] {
  // A count of lines, whole; and a line a tool ended with `\r\n` without its `\r`, which would show
  const shown = Math.max(0, Math.floor(keep));
  const cut = Math.max(0, lines.length - shown);
  const kept = (shown === 0 ? [] : lines.slice(-shown)).map((line) => line.replace(/\r$/, ''));
  // One line of the block behind its edge, the edge without its trailing space for an empty line
  const row = (text: string): Line =>
    indented(
      [asDim(text === '' ? OUTPUT_EDGE.trimEnd() : OUTPUT_EDGE), text, VERBATIM],
      ERROR_INDENT
    );
  const count = `... ${cut} earlier ${cut === 1 ? 'line' : 'lines'}`;
  return [
    indented([asDim(heading)], ERROR_INDENT),
    ...(cut === 0 ? [] : [indented([asDim(`${OUTPUT_EDGE}${count}`)], ERROR_INDENT)]),
    ...kept.map(row)
  ];
}

/**
 * Draws an error: a `✗` and what happened, in bold; then its fields, a tool's output and the next
 * step, each after a blank line and indented under the sentence, left out where there is none:
 *
 * - the fields are two columns, the labels dim and padded to the longest, the values carrying on
 *   under themselves where they wrap;
 * - the output block shows the last `keep` lines of what the tool wrote, each behind a dim `│`
 *   and never wrapped, and says how many earlier ones it left out (`... 37 earlier lines`);
 * - the next step is `Next: ` and the words given (`nextStep`).
 *
 * The block is lines, so the caller puts it on the stream it chooses (an error's is stderr).
 *
 * @param error - What to draw.
 * @returns The lines.
 */
export function errorBlock({ summary, fields = [], output, next }: ErrorBlock): Line[] {
  // 1. The first line: the mark, and the sentence in bold, carrying on under itself
  const first = hung([mark('fail'), ' '], bolded(summary));

  // 2. The fields in two columns, every label padded to the longest
  const labelWidth = Math.max(0, ...fields.map(({ label }) => displayWidth(printableLine(label))));
  const fieldLines = fields.map(({ label, value }) =>
    columnLine(
      [' '.repeat(ERROR_INDENT), asDim(label)],
      ERROR_INDENT + labelWidth + COLUMN_GAP,
      value
    )
  );

  // 3. Each part that is there, a blank line before it
  const parts: Line[][] = [
    ...(fieldLines.length === 0 ? [] : [fieldLines]),
    ...(output === undefined || output.lines.length === 0 ? [] : [outputLines(output)]),
    ...(next === undefined ? [] : [[indented(nextStep(next), ERROR_INDENT)]])
  ];
  return [first, ...parts.flatMap((part) => [[], ...part])];
}
