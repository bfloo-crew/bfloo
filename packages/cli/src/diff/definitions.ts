// A constraint's printed definition without the words that tell its state, so two databases' rules
// are compared apart from the state `validated` and `enforced` already tell

// The state words PostgreSQL ends a printed definition with, each after a space, one or both in
// either order (both from PostgreSQL 18 on)
const STATE_WORDS = /(?: NOT (?:VALID|ENFORCED))+$/;

/**
 * Takes the state words off the end of a printed constraint definition: a trailing ` NOT VALID`,
 * a trailing ` NOT ENFORCED`, or both in either order. What is left is the rule alone (the
 * columns, the reference, the check's expression and the actions), so a constraint that moved
 * between enforced, NOT VALID and NOT ENFORCED prints the same rule, and its state is told once,
 * by `validated` and `enforced`.
 *
 * @param definition - A constraint's definition as `pg_get_constraintdef` prints it.
 * @returns The definition without its trailing state words; the same text when it has none.
 */
export function withoutStateWords(definition: string): string {
  return definition.replace(STATE_WORDS, '');
}
