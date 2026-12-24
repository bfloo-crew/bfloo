// What every error is shown as, in rustc's shape: what happened, in bold, after a mark; where and
// why as short labelled fields; a tool's own output, its last lines only, in a block with an edge;
// then the text that puts it right, then what to do

import { displayWidth, printableLine, withoutEscapes } from '@bfloo/terminal';

import { COLUMN_GAP, ERROR_INDENT, OUTPUT_EDGE } from './constants.ts';
import { fixLines } from './fix.ts';
import { columnLine, edged, hung, indented } from './layout.ts';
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
  /** Text to write to put it right, a line each, shown as `Fix:` and copyable (`fixLines`); left out: none. */
  fix?: readonly string[];
  /** What to do, the words after `Next: ` (`nextStep`); left out: none. */
  next?: Line;
  /**
   * A closing line drawn last, on the line under the next step at the same indent, such as `See
   * every config option: <link>` (as of 2026-11-22); left out: none.
   */
  see?: Line;
}

// A line's plain text made bold, its marked words as they are
function bolded(line: Line): Line {
  return line.map((span): Span =>
    typeof span === 'string' ? { text: span, style: 'heading' } : span
  );
}

/**
 * The lines of a tool's output an error shows: the last `keep` of them (a whole number; none when
 * it is 0), each without the terminal escape sequences the tool wrote (its colours and cursor
 * moves, `withoutEscapes`) and without the `\r` a tool that ended it with `\r\n` leaves, which
 * would show. The text and the `--json` message both cut the output with this, so the one place
 * every path that shows a tool's output (a migrate command's, Docker's) takes the escapes out
 * (as of 2026-11-22).
 *
 * @param output - The tool's output ({@link ToolOutput}).
 * @returns The lines kept.
 */
export function keptLines({ lines, keep }: ToolOutput): string[] {
  // A count of lines, whole; `slice(-0)` would keep them all, so none is its own case
  const shown = Math.max(0, Math.floor(keep));
  return (shown === 0 ? [] : lines.slice(-shown)).map((line) =>
    withoutEscapes(line).replace(/\r$/, '')
  );
}

// The block of a tool's output: its heading, then its last `keep` lines each behind a dim edge,
// and a dim count first of the ones left out
function outputLines(output: ToolOutput): Line[] {
  const { heading, lines } = output;
  const kept = keptLines(output);
  const cut = lines.length - kept.length;
  // One line of the block behind its edge, indented
  const row = (text: string): Line => indented(edged(text), ERROR_INDENT);
  const count = `... ${cut} earlier ${cut === 1 ? 'line' : 'lines'}`;
  return [
    indented([asDim(heading)], ERROR_INDENT),
    ...(cut === 0 ? [] : [indented([asDim(`${OUTPUT_EDGE}${count}`)], ERROR_INDENT)]),
    ...kept.map(row)
  ];
}

/**
 * Draws labelled fields in two columns: the labels dim and padded to the longest, each value
 * carrying on under itself where it wraps.
 *
 * @param fields - The fields, in order.
 * @param indent - The columns before each label; 0 where what draws the lines indents them.
 * @returns A line for each field.
 */
export function fieldLines(fields: readonly ErrorField[], indent: number): Line[] {
  const labelWidth = Math.max(0, ...fields.map(({ label }) => displayWidth(printableLine(label))));
  return fields.map(({ label, value }) =>
    columnLine([' '.repeat(indent), asDim(label)], indent + labelWidth + COLUMN_GAP, value)
  );
}

/**
 * Draws an error: a `✗` and what happened, in bold; then its fields, a tool's output and the next
 * step, each after a blank line and indented under the sentence, left out where there is none:
 *
 * - the fields are two columns, the labels dim and padded to the longest, the values carrying on
 *   under themselves where they wrap;
 * - the output block shows the last `keep` lines of what the tool wrote, each behind a dim `│`
 *   and never wrapped, and says how many earlier ones it left out (`... 37 earlier lines`);
 * - the next step is `Next: ` and the words given (`nextStep`);
 * - the closing line, `see`, is drawn as given on the line under the next step, at its indent,
 *   with no blank line between, and where it wraps its continuation lines start at that indent
 *   too; with no next step it is a part of its own.
 *
 * The block is lines, so the caller puts it on the stream it chooses (an error's is stderr).
 *
 * @param error - What to draw.
 * @returns The lines.
 */
export function errorBlock({
  summary,
  fields = [],
  output,
  fix = [],
  next,
  see
}: ErrorBlock): Line[] {
  // 1. The first line: the mark, and the sentence in bold, carrying on under itself
  const first = hung([mark('fail'), ' '], bolded(summary));

  // 2. Each part that is there, a blank line before it
  const parts: Line[][] = [
    ...(fields.length === 0 ? [] : [fieldLines(fields, ERROR_INDENT)]),
    ...(output === undefined || output.lines.length === 0 ? [] : [outputLines(output)]),
    ...(fix.length === 0 ? [] : [fixLines(fix).map((line) => indented(line, ERROR_INDENT))]),
    ...(next === undefined && see === undefined
      ? []
      : [
          [
            ...(next === undefined ? [] : [indented(nextStep(next), ERROR_INDENT)]),
            // The closing line hangs from its start, so a long link wraps under the `See`
            ...(see === undefined ? [] : [indented(hung([], see), ERROR_INDENT)])
          ]
        ])
  ];
  return [first, ...parts.flatMap((part) => [[], ...part])];
}
