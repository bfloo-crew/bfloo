// How two lists of attnums are told the same, as a key's or an index's columns are

/**
 * Says whether two lists of attnums are the same list: the same numbers in the same order.
 *
 * @param a - The first list.
 * @param b - The second list.
 * @returns True when both hold the same numbers in the same order.
 */
export function sameNumbers(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((number, index) => number === b[index]);
}
