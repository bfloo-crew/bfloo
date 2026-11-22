// How verify says how many of something there are, shared by the checks' details and the words of
// the report

/**
 * Says how many of something there are, the noun in the plural unless there is one:
 * `1 file`, `3 problems`.
 *
 * @param n - How many.
 * @param noun - The noun, in the singular.
 * @returns The count and the noun.
 */
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
