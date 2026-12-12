// The names a catalog row gives beside its column numbers, checked to fit them

/**
 * The names the catalog read beside a list of column numbers, one for each number in the same
 * order, as the snapshot's constraints and indexes keep them.
 *
 * @param names - The names the query gave; `null` for a row with none.
 * @param numbers - The column numbers the same row gave, which the names must fit one for one.
 * @param what - What the list is, for the message: `'the columns of constraint u'`.
 * @returns The names.
 * @throws {Error} When the names are not as many as the numbers, or one is `null` (a column
 * PostgreSQL has no row for): both come from one catalog row, so a difference is a bug.
 */
export function namesOf(
  names: readonly (string | null)[] | null,
  numbers: readonly number[],
  what: string
): string[] {
  // 1. A row with no list has no names
  const given = names ?? [];

  // 2. The names are as many as the numbers they stand for
  if (given.length !== numbers.length) {
    throw new Error(
      `PostgreSQL gave ${given.length} names for ${numbers.length} column numbers in ${what}.`
    );
  }

  // 3. Every number has a name
  const complete: string[] = [];
  for (const name of given) {
    if (name === null) {
      throw new Error(`PostgreSQL gave no name for a column number in ${what}.`);
    }
    complete.push(name);
  }
  return complete;
}
