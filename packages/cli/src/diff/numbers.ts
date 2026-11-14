// How two lists of attnums are told the same, as a key's or an index's columns are, or as a set
// when their order means nothing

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

/**
 * Says whether two lists of attnums are the same set: the same numbers in any order.
 *
 * @param a - The first list.
 * @param b - The second list.
 * @returns True when both hold the same numbers, whatever their order.
 */
export function sameNumberSet(a: number[], b: number[]): boolean {
  // Sorted copies, so the callers' lists keep their order
  const byValue = (x: number, y: number) => x - y;
  return sameNumbers([...a].sort(byValue), [...b].sort(byValue));
}
