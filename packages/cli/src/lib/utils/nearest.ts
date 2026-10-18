// "Did you mean …?": the known word a mistyped one was most likely meant to be

/**
 * Finds the known word a mistyped one is closest to: the fewest letters added, removed or changed
 * (Levenshtein distance), ignoring case, at most two, and fewer than the word's own length, so a
 * short word never matches everything. The first of several equally close wins.
 *
 * | Word          | Known                               | Nearest        |
 * | ------------- | ----------------------------------- | -------------- |
 * | `enviroments` | `databases`, `environments`         | `environments` |
 * | `mian`        | `main`, `analytics`                 | `main`         |
 * | `x`           | `main`                              | none           |
 * | `production`  | `local`                             | none           |
 *
 * @param word - The word as written.
 * @param known - The words it could have been meant as, in the order to prefer them.
 * @returns The nearest known word, or `undefined` when none is close.
 */
export function nearest(word: string, known: readonly string[]): string | undefined {
  let best: { word: string; distance: number } | undefined;
  for (const candidate of known) {
    const distance = levenshtein(word.toLowerCase(), candidate.toLowerCase());
    if (
      distance <= 2 &&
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
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      row.push(Math.min(previous[j] + 1, row[j - 1] + 1, substitution));
    }
    previous = row;
  }
  return previous[b.length];
}
