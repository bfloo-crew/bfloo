// The words that name a column's type, with the types under its domain when its printed name alone
// would say nothing

// The ` over ` that joins two types of a chain: one with an even number of double quotes after it,
// so never one inside a quoted name (`format_type` quotes a name with a space, doubling a quote in
// it)
const JOIN = / over (?=(?:[^"]*"[^"]*")*[^"]*$)/;

/**
 * Names a type, and what is under its domain when it has one: `public.d (over integer)`, or
 * `public.d2 (over public.d1 over integer)` for a domain over a domain. Every place that words a
 * type change says its types through this, so they never drift apart (as of 2026-12-19).
 *
 * @param type - The type as PostgreSQL prints it (`SnapshotColumn.type`).
 * @param over - The types under its domain (`SnapshotColumn.typeOver`), joined by ` over `; `null`
 * for none.
 * @param show - How each type name is shown: in a code span, as marked text, or as it is. The
 * words `(over` and `)` and the ` over ` between names stay plain.
 * @returns The type alone when `over` is `null`, else the type with its chain.
 */
export function typeWords(
  type: string,
  over: string | null,
  show: (name: string) => string
): string {
  // 1. A type with nothing under it
  if (over === null) return show(type);

  // 2. A domain: each type of the chain, shown by itself
  const chain = over.split(JOIN).map(show).join(' over ');
  return `${show(type)} (over ${chain})`;
}
