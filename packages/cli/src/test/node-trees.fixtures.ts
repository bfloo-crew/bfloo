// Test only: the stored forms (PostgreSQL's node trees, as text) that the snapshot, comparison and
// stack specs pin, said for each PostgreSQL major (snapshot/read.integration.spec.ts,
// diff/compare.integration.spec.ts, diff/stack-*.integration.spec.ts)

import { forMajor, type PostgresMajor } from '@bfloo/test-harness';

// How a node tree written on PostgreSQL 16 reads on another major, one rewrite for each major,
// from the texts each server gave (measured on 2026-11-25, PostgreSQL 15.x to 18.x):
// - 15 has no `:varnullingrels` in a variable: it began in 16;
// - 16 and 17 write the trees alike, so the pinned texts are theirs;
// - 18 adds `:varreturningtype 0` to a variable, after `:varlevelsup 0`.
const NODE_TREE_REWRITES: Record<PostgresMajor, (text: string) => string> = {
  15: (text) => text.replaceAll(' :varnullingrels (b)', ''),
  16: (text) => text,
  17: (text) => text,
  18: (text) =>
    text.replaceAll(' :varlevelsup 0 :varnosyn', ' :varlevelsup 0 :varreturningtype 0 :varnosyn')
};

// A value with every string in it changed by `change`: arrays and plain objects are walked, and
// anything else (a matcher such as `expect.any(Number)`, a number) is left as it is
function mapStrings(value: unknown, change: (text: string) => string): unknown {
  // 1. A string is changed
  if (typeof value === 'string') {
    return change(value);
  }

  // 2. An array and a plain object are rebuilt from their changed parts
  if (Array.isArray(value)) {
    return value.map((item: unknown) => mapStrings(item, change));
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, mapStrings(item, change)])
    );
  }

  // 3. Anything else stands
  return value;
}

/**
 * Gives an expected value as the test's server writes the node trees in it. The value is written
 * as PostgreSQL 16 gives its stored forms (`checkStored`, `expressionsStored`, `predicateStored`,
 * `defaultStored`, `generatedStored`), and each major states how its trees differ in
 * `NODE_TREE_REWRITES`, which `forMajor` picks.
 *
 * @param connection - How the test reaches its database, from `freshDatabase` or the stack fixtures.
 * @param expected - The expected value, its node trees as PostgreSQL 16 writes them.
 * @returns The value with each string in it, nested ones too, as the server's major writes it; a
 * matcher or a number in it is left as it was.
 */
export function onServer(connection: { major: PostgresMajor }, expected: unknown): unknown {
  return mapStrings(expected, forMajor(connection, NODE_TREE_REWRITES));
}
