// The name `bfloo init` gives the first database when `--db` gives none: the project's folder's
// name, made to fit the config's rule for a name

import { basename } from 'node:path';

import { FALLBACK_DATABASE } from './constants.ts';

/**
 * The database name a project's folder gives, one that keeps to the config's rule for a name
 * (`nameProblem`), so `shop` is `shop` and `My Shop` is `my-shop`.
 *
 * The folder's name is lower-cased; each run of characters other than `a`-`z`, `0`-`9`, `_` and
 * `-` becomes one `-`; what comes before its first letter is dropped (`2024-api` is `api`); a
 * trailing `-` is dropped. A name with nothing left (`123`, `___`, a folder with no name) is
 * {@link FALLBACK_DATABASE}.
 *
 * @param folder - The project's folder, as a path; only its last part is read.
 * @returns The name, always one the config takes.
 */
export function databaseNamedAfter(folder: string): string {
  // 1. The folder's own name, lower-cased, each run of unusable characters one `-`
  const fitted = basename(folder)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');

  // 2. Started at its first letter and ended on a letter, digit or `_`
  const named = fitted.replace(/^[^a-z]+/, '').replace(/-+$/, '');

  // 3. The fallback when nothing is left
  return named === '' ? FALLBACK_DATABASE : named;
}
