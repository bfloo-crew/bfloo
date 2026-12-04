// "Did you mean …?": the known word a mistyped one was most likely meant to be

import { MOST_EDITS } from './constants.ts';

/**
 * Finds the known word a mistyped one is closest to: the fewest edits, each a letter added, removed
 * or changed, or two neighbours swapped (optimal string alignment distance), ignoring case, at most
 * {@link MOST_EDITS}, and fewer than the word's own length, so a short word never matches
 * everything. The first of several equally close wins.
 *
 * | Word         | Known               | Nearest   |
 * | ------------ | ------------------- | --------- |
 * | `adress`     | `name`, `address`   | `address` |
 * | `pnig`       | `init`, `ping`      | `ping`    |
 * | `x`          | `main`              | none      |
 * | `production` | `local`             | none      |
 *
 * @param word - The word as written.
 * @param known - The words it could have been meant as, in the order to prefer them.
 * @returns The nearest known word, or `undefined` when none is close.
 */
export function nearest(word: string, known: readonly string[]): string | undefined {
  // The closest known word so far, and how many edits away it is
  let best: { word: string; distance: number } | undefined;

  // A known word takes the place when it is within reach, nearer than the word's own length (so
  // `x` matches nothing) and strictly nearer than the best so far, so the first of equals stays
  for (const candidate of known) {
    const distance = editDistance(word.toLowerCase(), candidate.toLowerCase());

    if (
      distance <= MOST_EDITS &&
      distance < word.length &&
      (best === undefined || distance < best.distance)
    ) {
      best = { word: candidate, distance };
    }
  }

  return best?.word;
}

// The fewest edits that turn one word into the other, one row at a time: a letter added, removed or
// changed, or two neighbours swapped
function editDistance(a: string, b: string): number {
  // 1. The row for an empty `a`: each prefix of `b` is that many letters added. The row before it,
  // which a swap reads, is empty until the second letter of `a`
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  // 2. A row for each letter of `a`, from the two rows before it, starting with the first `i`
  // letters removed
  for (let i = 1; i <= a.length; i++) {
    const row = [i];

    for (let j = 1; j <= b.length; j++) {
      // 2a. The cheapest of a removal, an addition, or a change (free when the two letters match)
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      const cheapest = Math.min(previous[j] + 1, row[j - 1] + 1, substitution);

      // 2b. Or a swap, when the last two letters of each are the same two, crossed over: one edit
      // more than the words without them
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      row.push(swapped ? Math.min(cheapest, beforePrevious[j - 2] + 1) : cheapest);
    }

    beforePrevious = previous;
    previous = row;
  }

  // 3. The last cell: all of `a` turned into all of `b`
  return previous[b.length];
}
