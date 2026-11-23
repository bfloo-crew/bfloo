// A report put together: its verdict line, then each part under it, set apart by a blank line

import { indented } from '../output/layout.ts';
import type { Line, Text } from '../output/types.ts';

/** How far each part, and what is shown under the verdict, is moved in, in spaces. */
export const PART_INDENT = 2;

/** A line of a part that stays at the margin, outside the two spaces its part is moved in. */
export interface FlushLine {
  /** The line, printed as it is. */
  readonly flush: Line;
}

/**
 * Marks a line of a part to stay at the margin (as of 2026-11-24): the first line of a new file of
 * accepted dangers, `dangers:`, which is at the file's column 0, so a copy of the block is the
 * file exactly.
 *
 * @param line - The line.
 * @returns The line, marked.
 */
export function flush(line: Line): FlushLine {
  return { flush: line };
}

/**
 * Puts a report together: the verdict line first, then each part that has anything to say, a blank
 * line before it and its lines moved in two spaces, except a line marked {@link flush}.
 *
 * @param verdict - The verdict line (`verdictLine`).
 * @param parts - The parts, in order; one with no lines is left out.
 * @returns The lines to print.
 */
export function assembled(verdict: Line, parts: readonly (readonly (Line | FlushLine)[])[]): Text {
  return [
    verdict,
    ...parts
      .filter((part) => part.length > 0)
      .flatMap((part) => [
        [],
        ...part.map((line) => ('flush' in line ? line.flush : indented(line, PART_INDENT)))
      ])
  ];
}
