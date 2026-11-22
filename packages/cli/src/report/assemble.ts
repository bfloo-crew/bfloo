// A report put together: its verdict line, then each part under it, set apart by a blank line

import { indented } from '../output/layout.ts';
import type { Line, Text } from '../output/types.ts';

/** How far each part, and what is shown under the verdict, is moved in, in spaces. */
export const PART_INDENT = 2;

/**
 * Puts a report together: the verdict line first, then each part that has anything to say, a blank
 * line before it and its lines moved in two spaces.
 *
 * @param verdict - The verdict line (`verdictLine`).
 * @param parts - The parts, in order; one with no lines is left out.
 * @returns The lines to print.
 */
export function assembled(verdict: Line, parts: readonly (readonly Line[])[]): Text {
  return [
    verdict,
    ...parts
      .filter((part) => part.length > 0)
      .flatMap((part) => [[], ...part.map((line) => indented(line, PART_INDENT))])
  ];
}
