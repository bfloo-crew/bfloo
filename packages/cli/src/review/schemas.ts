// Which schemas a run compared and which it did not, from the config's list and the schemas the
// snapshots the run read have: the record's `schemas` (as of 2026-11-28; `compared` holds only the
// listed schemas some database has, as of 2026-11-30)

import { byBytes } from '../snapshot/order.ts';
import type { RecordSchemas } from './types.ts';

/**
 * Says which schemas a run compared and which it did not. The compared ones are the config's
 * listed schemas that some snapshot the run read has, in the config's order. The others are every
 * schema any snapshot has (`Snapshot.schemas`: empty ones included, PostgreSQL's own and bfloo's
 * never) that the config does not list; the listed ones that none of the snapshots has are the
 * typos, or the schemas a migration should have made, and are `notFound`. Pure.
 *
 * @param listed - The schemas the config lists for the run's database, in its order.
 * @param read - The `schemas` of each snapshot the run read: a review's base and head, a gate's
 * deployed commit, head and target.
 * @returns The three lists ({@link RecordSchemas}); `notCompared` in byte order, the others in the
 * config's order.
 */
export function schemasOf(
  listed: readonly string[],
  read: readonly (readonly string[])[]
): RecordSchemas {
  // 1. Every schema any of the databases has
  const seen = new Set(read.flat());

  // 2. The ones the config does not list, in byte order
  const names = new Set(listed);
  const notCompared = [...seen].filter((name) => !names.has(name)).sort(byBytes);

  // 3. The listed ones some database has are compared, the others are not found
  const compared = listed.filter((name) => seen.has(name));
  const notFound = listed.filter((name) => !seen.has(name));
  return { compared, notCompared, notFound };
}

/**
 * Lists the schemas the config lists for the run's database: the ones a database has, then the
 * ones none has (the order within each is the config's). What a text that shows every listed
 * schema, the missing ones marked, reads (as of 2026-11-30). Pure.
 *
 * @param schemas - The schemas the run compared and did not ({@link RecordSchemas}).
 * @returns The listed schemas, `compared` then `notFound`.
 */
export function listedOf(schemas: RecordSchemas): string[] {
  return [...schemas.compared, ...schemas.notFound];
}
