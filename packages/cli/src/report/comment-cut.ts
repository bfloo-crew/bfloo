// Cutting the pull request comment to GitHub's limit (as of 2026-11-30): the lists are shortened one
// after another in the settled order, each from its end and only as far as the comment needs, until
// the whole fits

import { COMMENT_CUT_ORDER } from './constants.ts';
import type { CommentCut } from './types.ts';

/** How many items each cut list of the comment holds. */
export type CommentTotals = Record<CommentCut, number>;

/**
 * Finds how many items of each list the comment shows so that it fits the limit. The lists are cut
 * in `COMMENT_CUT_ORDER`: the first is shortened as far as the comment needs, to none if it must,
 * and only when it is empty and the comment is still too long does the next lose any; a list that
 * is not cut shows all of its items. A comment that cannot fit even with every list empty gets
 * every list empty, as nothing else may be cut.
 *
 * @param totals - How many items each list holds.
 * @param length - The length of the comment when each list shows the given number of its items,
 * which never shrinks as a list shows more.
 * @param limit - The most the text may measure, in the unit `length` counts (characters for the
 * comment, bytes for the job summary).
 * @returns How many items each list shows.
 */
export function cutToFit(
  totals: CommentTotals,
  length: (shown: CommentTotals) => number,
  limit: number
): CommentTotals {
  const shown: CommentTotals = { ...totals };
  for (const list of COMMENT_CUT_ORDER) {
    // 1. Done as soon as the comment fits
    if (length(shown) <= limit) return shown;

    // 2. The list is already empty: nothing to cut from it
    const total = shown[list];
    if (total === 0) continue;

    // 3. The most items of the list that fit, found by halving; none when not even none fits
    let low = 0;
    let high = total - 1;
    if (length({ ...shown, [list]: 0 }) > limit) high = -1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (length({ ...shown, [list]: middle }) <= limit) low = middle;
      else high = middle - 1;
    }
    shown[list] = low;
  }
  return shown;
}
