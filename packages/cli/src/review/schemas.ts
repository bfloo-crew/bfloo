// Which schemas a run compared and which it did not, from the config's list and the schemas the
// snapshots the run read have: the record's `schemas` (as of 2026-11-28)

import { byBytes } from '../snapshot/order.ts';
import type { RecordSchemas } from './types.ts';

/**
 * Says which schemas a run compared and which it did not. The compared ones are the config's list,
 * as written. The others are every schema any snapshot the run read has (`Snapshot.schemas`: empty
 * ones included, PostgreSQL's own and bfloo's never) less the compared ones; the listed ones that
 * none of the snapshots has are the typos, or the schemas a migration should have made. Pure.
 *
 * @param compared - The schemas the config lists for the run's database, in its order.
 * @param read - The `schemas` of each snapshot the run read: a review's base and head, a gate's
 * deployed commit, head and target.
 * @returns The three lists ({@link RecordSchemas}); `notCompared` in byte order, the others in the
 * config's order.
 */
export function schemasOf(
  compared: readonly string[],
  read: readonly (readonly string[])[]
): RecordSchemas {
  // 1. Every schema any of the databases has
  const seen = new Set(read.flat());

  // 2. The ones the config does not list, in byte order
  const listed = new Set(compared);
  const notCompared = [...seen].filter((name) => !listed.has(name)).sort(byBytes);

  // 3. The listed ones no database has
  const inNoDatabase = compared.filter((name) => !seen.has(name));
  return { compared: [...compared], notCompared, inNoDatabase };
}
