// Which entries of the head's `bfloo/accepted-dangers.yaml` were already in the base's file (as of
// 2026-11-23): pure, from the two files' entries alone

import { dangerSignature } from './rules.ts';
import type { AcceptedDanger } from './types.ts';

/**
 * Finds the entries of the head's file that the base's file already holds: an entry is earlier
 * when the base has an entry with the same code, database and keys (`dangerSignature`). A changed
 * reason or a moved line does not make an entry new, and neither does the entries' order.
 *
 * @param head - The entries of the head's file, in file order.
 * @param base - The entries of the base's file; none when the base has no file, git could not show
 * it, or it has problems, which makes every entry of the head new.
 * @returns The lines of the head's earlier entries (`AcceptedDanger.line`), in file order.
 */
export function earlierLines(
  head: readonly AcceptedDanger[],
  base: readonly AcceptedDanger[]
): number[] {
  // 1. What the base accepts, by the danger each entry names
  const held = new Set(base.map(dangerSignature));

  // 2. The head's entries that name one of them
  return head.filter((entry) => held.has(dangerSignature(entry))).map((entry) => entry.line);
}
