// How a report of failed tests is laid out and kept short: its pieces (a heading, a failure whole,
// a note) joined by blank lines, and, where the report is cut (outside CI, and on the step
// summary), cut between failures to MAX_LINES: never inside one, the failures it leaves out named
// one line each. The pieces are made by failure-report.ts

import { count } from './count.ts';
import { MAX_LINES } from './trim.ts';

/** The most failures a cut report names after the ones it shows; the rest are counted. */
export const MAX_NAMED = 30;

/** One part of a report: a few lines that are kept or left out together. */
export interface Piece {
  /** The lines, with no blank line at either end, painted as they are shown. */
  lines: string[];
  /** Whether a blank line sets the piece apart from the one before it. */
  blank: boolean;
  /**
   * For a failure, the line that names it in a cut report that leaves it out, such as
   * `✗ joinedWords > lists three  src/a.unit.spec.ts:20:27`; a heading or a note has none.
   */
  summary?: string;
  /** Whether the piece is a note on the failures before it, which a cut keeps with them. */
  note?: boolean;
}

/**
 * Joins pieces into the report's text: a blank line before each piece that asks for one, except the
 * first.
 *
 * @param pieces - The pieces, in order.
 * @returns The text.
 */
export function joinPieces(pieces: readonly Piece[]): string {
  return pieces
    .flatMap((piece, index) => [...(piece.blank && index > 0 ? [''] : []), ...piece.lines])
    .join('\n');
}

// How many lines the text that names `left` failures left out takes: a blank line, the line that
// says how many, a line for each named, and the line that counts the rest
const reserved = (left: number) =>
  left === 0 ? 0 : 2 + Math.min(left, MAX_NAMED) + (left > MAX_NAMED ? 1 : 0);

/**
 * Cuts a report to `limit` lines between failures: as many whole failures, with the headings
 * before them, as fit with the text that names the rest, which are listed one line each (at most
 * {@link MAX_NAMED}, then `… and N more`). The first failure is always shown whole, whatever its
 * length, so a report is never only a list of names.
 *
 * @param pieces - The pieces of the whole report, in order.
 * @param limit - The most lines the cut report holds, {@link MAX_LINES} when left out.
 * @returns The whole report when it fits; otherwise the cut one.
 */
export function cutPieces(pieces: readonly Piece[], limit: number = MAX_LINES): string {
  // 1. Where each failure ends, and how many lines the report has up to there
  const ends: number[] = [];
  let lines = 0;
  const upTo: number[] = [];
  for (const [index, piece] of pieces.entries()) {
    lines += (piece.blank && index > 0 ? 1 : 0) + piece.lines.length;
    upTo.push(lines);
    if (piece.summary !== undefined) {
      ends.push(index);
    }
  }

  // 2. A report that fits, or has no failure to leave out, is whole
  if (lines <= limit || ends.length === 0) {
    return joinPieces(pieces);
  }

  // 3. How many failures fit, with the lines that name the rest; the first always does
  let shown = 1;
  while (shown < ends.length) {
    const end = ends[shown] ?? 0;
    if ((upTo[end] ?? 0) + reserved(ends.length - shown - 1) > limit) {
      break;
    }
    shown += 1;
  }

  // 4. Every failure shown: the whole report, with the notes that follow the last failure, which
  // nothing leaves out unsaid
  const left = ends.slice(shown).map((index) => pieces[index]?.summary ?? '');
  if (left.length === 0) {
    return joinPieces(pieces);
  }

  // 5. The pieces up to the last failure shown and the notes right after it, then the failures
  // left out, named
  let end = (ends[shown - 1] ?? 0) + 1;
  while (pieces[end]?.note === true) {
    end += 1;
  }
  return [
    joinPieces(pieces.slice(0, end)),
    '',
    `${count(left.length, 'more failure')}, one line each:`,
    ...left.slice(0, MAX_NAMED),
    ...(left.length > MAX_NAMED ? [`… and ${left.length - MAX_NAMED} more`] : [])
  ].join('\n');
}
