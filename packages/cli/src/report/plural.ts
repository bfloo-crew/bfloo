// A count and its word in the singular or the plural, as the sentences of a report say them

/**
 * The word for a count: the singular for exactly one, any other number (zero too) the plural.
 *
 * @param count - How many.
 * @param singular - The word for one: `danger`.
 * @returns The word to follow the count, `danger` or `dangers`.
 */
export function wordFor(count: number, singular: string): string {
  return count === 1 ? singular : `${singular}s`;
}

/**
 * A count with its word: `2 warnings`, `1 note`.
 *
 * @param count - How many.
 * @param singular - The word for one: `warning`.
 * @returns The count and its word.
 */
export function howMany(count: number, singular: string): string {
  return `${count} ${wordFor(count, singular)}`;
}
