// The PostgreSQL major versions bfloo works with as a person reads them, once, for every message
// that names them (as of 2026-11-23)

import type { VersionRange } from '@bfloo/database/connection/session';

/**
 * Says the versions bfloo works with: the number when one alone (`16`), the ends with `to` between
 * them for a range (`15 to 18`), as `@bfloo/database`'s `versionProblem` says them.
 *
 * @param supported - The major versions ({@link VersionRange}).
 * @returns The words, such as `16` or `15 to 18`.
 */
export function versionRangeWords(supported: VersionRange): string {
  return supported.from === supported.to
    ? String(supported.from)
    : `${supported.from} to ${supported.to}`;
}
