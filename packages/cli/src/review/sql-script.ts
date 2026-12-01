// The SQL of many changes as one script that runs: the diff's order puts a table's changes together
// and tables by name, which does not run when a foreign key is dropped after the table it points at
// or an enum type is made after the column that uses it, so the statements are put in the phases
// PostgreSQL needs (`SQL_PHASES`)

import type { Change } from '../diff/types.ts';
import { changeSteps, inRunningOrder } from './change-sql.ts';
import { SQL_PHASES } from './constants.ts';
import type { SqlContext } from './types.ts';

/**
 * Writes the SQL of changes as one script in an order that runs: every statement of every change
 * sorted by its phase (renames, then what is dropped, then what is made, then what points at what
 * was made), by its rank within the phase (a table before its partitions, a table dropped after
 * the tables that depend on it), and in the changes' order otherwise. Comment lines for what
 * cannot be written stay in their phase. A type made again is made once, however many of its
 * labels were dropped or put in another order, as each of those changes writes the whole rebuild.
 *
 * @param changes - The changes, in any order: a record's, or a finding's.
 * @param context - The two snapshots the changes come from, and the PostgreSQL major.
 * @returns The lines of the script, each one statement ending with `;` or a `--` comment.
 */
export function sqlScript(changes: readonly Change[], context: SqlContext): string[] {
  // 1. Every change's steps, a statement kept the first time it is written (two changes write the
  // same one only for a type's rebuild, including its `DROP TYPE` of the old type); a comment
  // line is repeated, but for the ones of a rebuild
  const seen = new Set<string>();
  const steps = changes.flatMap((change) =>
    changeSteps(change, context).filter((one) => {
      if (one.sql.startsWith('--') && one.phase !== SQL_PHASES.rebuildType) return true;
      if (seen.has(one.sql)) return false;
      seen.add(one.sql);
      return true;
    })
  );

  // 2. In the order they run
  return inRunningOrder(steps).map((one) => one.sql);
}
