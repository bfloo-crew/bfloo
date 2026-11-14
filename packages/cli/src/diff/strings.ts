// How two lists of strings, either of which may be absent, are told the same, as an index's
// storage options are

/**
 * Says whether two lists of strings are the same list: both absent, or the same strings in the
 * same order.
 *
 * @param a - The first list; `null` for none.
 * @param b - The second list; `null` for none.
 * @returns True when both are `null`, or both hold the same strings in the same order.
 */
export function sameStrings(a: string[] | null, b: string[] | null): boolean {
  // An absent list equals only an absent one
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((text, index) => text === b[index]);
}
