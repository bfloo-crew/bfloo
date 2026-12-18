// The words that tell a finding's partitions (`Finding.partitions`, folded by `foldPartitions`):
// how many, and which, at most three by name. The record's sentence, the terminal's tree and the
// pull request comment each show a name their own way and share these words

import type { TableName } from '../diff/types.ts';

// How many partitions are named before the rest are counted
const NAMED_PARTITIONS = 3;

/**
 * Says how many partitions: `1 partition`, `6 partitions`.
 *
 * @param count - How many partitions.
 * @returns The count and its word.
 */
export function partitionsPhrase(count: number): string {
  return `${count} ${count === 1 ? 'partition' : 'partitions'}`;
}

/**
 * Lists the partitions by name, at most three, as a sentence lists them: `a`, `a and b`,
 * `a, b and c`, and for more `a, b, c and 4 more`. Each name is shown by the caller, so the
 * terminal's tree can paint it and the comment can put it in a code span; the pieces between the
 * names are plain text.
 *
 * @typeParam Shown - What a shown name is: a string, or a marked word.
 * @param partitions - The partitions, in the order to show them (`foldPartitions` sorts them).
 * @param show - Shows one table.
 * @returns The pieces in order, names and plain text between them; empty for no partitions.
 */
export function partitionPieces<Shown>(
  partitions: readonly TableName[],
  show: (table: TableName) => Shown
): (Shown | string)[] {
  // 1. The names that are shown, each with what goes before it: a comma, or `and` before the last
  // name when nothing more follows
  const named = partitions.slice(0, NAMED_PARTITIONS);
  const rest = partitions.length - named.length;
  const pieces: (Shown | string)[] = [];
  named.forEach((table, at) => {
    if (at > 0) pieces.push(at === named.length - 1 && rest === 0 ? ' and ' : ', ');
    pieces.push(show(table));
  });

  // 2. The rest, counted
  if (rest > 0) pieces.push(` and ${rest} more`);
  return pieces;
}

/**
 * Lists the partitions by name as one text, as {@link partitionPieces} lists them.
 *
 * @param partitions - The partitions, in the order to show them.
 * @param show - Shows one table as text.
 * @returns The text, such as `orders_asia, orders_eu and orders_us`.
 */
export function partitionNames(
  partitions: readonly TableName[],
  show: (table: TableName) => string
): string {
  return partitionPieces(partitions, show).join('');
}
