// A line of counted things, each with the word for one or many and, when it has one, the mark
// that says what it means: `2 changes   ✗ 1 danger   ⚠ 0 warnings`

import { COUNTS_GAP } from './constants.ts';
import { asDim, mark } from './spans.ts';
import type { Line, MarkName, Span } from './types.ts';

/** One counted thing, as {@link countsLine} shows it. */
export interface Count {
  /** The mark shown before the count, such as `fail` for dangers; left out: none. */
  mark?: MarkName;
  /** How many. */
  count: number;
  /** The word for exactly one: `danger`. */
  singular: string;
  /** The word for any other number, zero included; left out: the singular and an `s`. */
  plural?: string;
  /** A remark after the word, such as `(1 accepted)`; left out: none. */
  remark?: string;
}

// One count as spans: its mark, its number and its word, then its remark; the whole of it dim when
// the count is zero, so the eye goes to what is there
function countSpans({
  mark: name,
  count,
  singular,
  plural = `${singular}s`,
  remark
}: Count): Span[] {
  const counted = `${count} ${count === 1 ? singular : plural}`;
  const words = remark === undefined ? counted : `${counted} ${remark}`;
  if (count === 0) {
    return [asDim(name === undefined ? words : `${mark(name).text} ${words}`)];
  }
  return name === undefined ? [words] : [mark(name), ` ${words}`];
}

/**
 * A line of counts, three spaces between: `2 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note`. One
 * is `1 danger`, any other number, zero too, the plural (`0 warnings`); a zero is dim, its mark
 * too; a count with a mark shows it before the count.
 *
 * @param counts - The counts, in the order to show them.
 * @returns The line. Blank for no counts.
 */
export function countsLine(counts: readonly Count[]): Line {
  return counts.flatMap((one, index) => [
    ...(index === 0 ? [] : [' '.repeat(COUNTS_GAP)]),
    ...countSpans(one)
  ]);
}
