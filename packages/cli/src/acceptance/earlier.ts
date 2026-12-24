// Which entries of the head's `bfloo/accepted-dangers.yaml` were already in the base's file (as of
// 2026-11-23), and which the base branch has removed since (as of 2026-12-24): pure, from the
// files' entries alone, each entry told by what it names and never by where it stands

import { dangerSignature } from './rules.ts';
import type { AcceptedDanger } from './types.ts';

/**
 * Finds the entries of the head's file that the base's file already holds: an entry is earlier
 * when the base has an entry with the same code, database and keys (`dangerSignature`). A changed
 * reason or a moved line does not make an entry new, and neither does the entries' order; two
 * entries on one line are told apart, as each is told by what it names.
 *
 * @param head - The entries of the head's file, in file order.
 * @param base - The entries of the base's file; none when the base has no file, git could not show
 * it, or it has problems, which makes every entry of the head new.
 * @returns The signatures (`dangerSignature`) of the head's earlier entries, in file order.
 */
export function earlierSignatures(
  head: readonly AcceptedDanger[],
  base: readonly AcceptedDanger[]
): string[] {
  // 1. What the base accepts, by the danger each entry names
  const held = new Set(base.map(dangerSignature));

  // 2. The head's entries that name one of them
  return head.map(dangerSignature).filter((signature) => held.has(signature));
}

/**
 * Finds the entries of the head's file that the base branch has removed since the head branched
 * off: the merge base's file holds the entry (same code, database and keys), and the base's tip no
 * longer does. Such an entry was withdrawn by the people who own the file, and a head that merely
 * never saw the removal does not bring it back.
 *
 * @param head - The entries of the head's file, in file order.
 * @param mergeBase - The entries of the merge base's file; none when it has no file.
 * @param tip - The entries of the base's tip file; none when the tip has no file.
 * @returns The signatures (`dangerSignature`) of the head's withdrawn entries, in file order.
 */
export function withdrawnSignatures(
  head: readonly AcceptedDanger[],
  mergeBase: readonly AcceptedDanger[],
  tip: readonly AcceptedDanger[]
): string[] {
  // 1. What the merge base accepted and the tip no longer does
  const before = new Set(mergeBase.map(dangerSignature));
  const now = new Set(tip.map(dangerSignature));

  // 2. The head's entries that name one of those
  return head
    .map(dangerSignature)
    .filter((signature) => before.has(signature) && !now.has(signature));
}
