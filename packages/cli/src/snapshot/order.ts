// The one order names are sorted in, the one PostgreSQL's snapshot is read in: the diff, the review
// and the snapshot's own references sort by it

/**
 * Compares two names by their UTF-8 bytes, as the snapshot's `COLLATE "C"` does, never by a
 * locale and never by UTF-16 code units, which disagree with bytes for astral characters.
 *
 * @param a - The first name.
 * @param b - The second name.
 * @returns -1 when `a` sorts first, 1 when `b` does, 0 when they are the same.
 */
export function byBytes(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}
