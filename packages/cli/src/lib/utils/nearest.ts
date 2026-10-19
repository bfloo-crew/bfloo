// "Did you mean …?": the known word a mistyped one was most likely meant to be

import { MOST_EDITS } from './constants.ts';

/**
 * Finds the known word a mistyped one is closest to: the fewest letters added, removed or changed
 * (Levenshtein distance), ignoring case, at most {@link MOST_EDITS}, and fewer than the word's own
 * length, so a short word never matches everything. The first of several equally close wins.
 *
 * | Word         | Known               | Nearest   |
 * | ------------ | ------------------- | --------- |
 * | `adress`     | `name`, `address`   | `address` |
 * | `mian`       | `main`, `analytics` | `main`    |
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
    const distance = levenshtein(word.toLowerCase(), candidate.toLowerCase());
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

// The fewest single-character edits that turn one word into the other, one row at a time
function levenshtein(a: string, b: string): number {
  // 1. The row for an empty `a`: each prefix of `b` is that many letters added
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  // 2. A row for each letter of `a`, from the row before it: it starts with the first `i` letters
  // removed, and each cell takes the cheapest of a removal, an addition, or a change (free when
  // the two letters match)
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      row.push(Math.min(previous[j] + 1, row[j - 1] + 1, substitution));
    }
    previous = row;
  }

  // 3. The last cell: all of `a` turned into all of `b`
  return previous[b.length];
}
