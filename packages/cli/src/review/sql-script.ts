// The SQL of many changes as one script that runs: the diff's order puts a table's changes together
// and tables by name, which does not run when a foreign key is dropped after the table it points at
// or an enum type is made after the column that uses it, so the statements are put in the phases
// PostgreSQL needs (`SQL_PHASES`)

import type { Change } from '../diff/types.ts';
import { changeSteps, inRunningOrder } from './change-sql.ts';
import { SQL_PHASES } from './constants.ts';
import { majorOf } from './sql-steps.ts';
import type { ReviewRecord, RunSnapshots, ScriptLine, SqlContext, SqlStep } from './types.ts';

// A step with the place of the change that wrote it
interface OwnedStep extends SqlStep {
  // The place of the change in the list the script is made from
  change: number;
}

/**
 * Tells whether a line of a script is a `--` comment the Bfloo CLI wrote for what it cannot write
 * as a statement, not a statement (as of 2026-11-30).
 *
 * @param sql - One line of a script.
 * @returns `true` for a comment line.
 */
export function isSqlComment(sql: string): boolean {
  return sql.startsWith('--');
}

/**
 * Writes the SQL of changes as one script in an order that runs: every statement of every change
 * sorted by its phase (renames, then what is dropped, then what is made, then what points at what
 * was made), by its rank within the phase (a table before its partitions, a table dropped after
 * the tables that depend on it), and in the changes' order otherwise. Comment lines for what
 * cannot be written stay in their phase. A type made again is made once, however many of its
 * labels were dropped or put in another order, as each of those changes writes the whole rebuild
 * (the first change that writes a statement keeps it).
 *
 * @param changes - The changes, in any order: a record's, or a finding's.
 * @param context - The two snapshots the changes come from, and the PostgreSQL major.
 * @returns The lines of the script, each with the place of the change that wrote it in `changes`.
 */
export function sqlScriptLines(changes: readonly Change[], context: SqlContext): ScriptLine[] {
  // 1. Every change's steps, a statement kept the first time it is written (two changes write the
  // same one only for a type's rebuild, including its `DROP TYPE` of the old type); a comment
  // line is repeated, but for the ones of a rebuild
  const seen = new Set<string>();
  const steps = changes.flatMap((change, place) =>
    changeSteps(change, context)
      .map((one): OwnedStep => ({ ...one, change: place }))
      .filter((one) => {
        if (isSqlComment(one.sql) && one.phase !== SQL_PHASES.rebuildType) return true;
        if (seen.has(one.sql)) return false;
        seen.add(one.sql);
        return true;
      })
  );

  // 2. In the order they run, each line with the change that wrote it
  return inRunningOrder(steps).map((one) => ({ sql: one.sql, change: one.change }));
}

/**
 * Writes the SQL of changes as one script, the lines alone: `sqlScriptLines` without who wrote
 * each.
 *
 * @param changes - The changes, in any order: a record's, or a finding's.
 * @param context - The two snapshots the changes come from, and the PostgreSQL major.
 * @returns The lines of the script, each one statement ending with `;` or a `--` comment.
 */
export function sqlScript(changes: readonly Change[], context: SqlContext): string[] {
  return sqlScriptLines(changes, context).map((line) => line.sql);
}

/**
 * Writes the script of a whole record (as of 2026-11-30): every change of the record's, in an
 * order that runs, which the pull request comment's Equivalent SQL shows. The record keeps neither
 * snapshot, so a run that has them gives them here.
 *
 * @param record - The review record, whose `changes` and `engineVersion` are read.
 * @param snapshots - The two snapshots the record's changes were diffed from.
 * @returns The lines of the script, each with the place of its change in `record.changes`.
 */
export function recordScript(
  record: Pick<ReviewRecord, 'changes' | 'engineVersion'>,
  snapshots: RunSnapshots
): ScriptLine[] {
  return sqlScriptLines(record.changes, { ...snapshots, major: majorOf(record.engineVersion) });
}
