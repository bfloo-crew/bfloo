// Test only: the questions of a count, built by hand under the names a target has, for the specs of
// the rights, the count and the gate's counting step (rights.unit.spec.ts, count.unit.spec.ts,
// count.integration.spec.ts, count-pooler.docker.spec.ts, commands/gate/counting.unit.spec.ts)

import { expect } from 'bun:test';

import { openWatchedSession } from '@bfloo/database/connection/watched';
import { eventually } from '@bfloo/test-harness';

import type { TableName } from '../diff/types.ts';
import type { RowQuestion } from './types.ts';

/**
 * Runs a schema change while a count that lingers (`lingeringScans`) holds its lock, as one
 * arrives during a count of a large table: it waits until a statement of the database sleeps in a
 * scan's transaction, then makes the change, which queues behind the scan's lock, so the count has
 * to give way for it to go through.
 *
 * @typeParam Result - What the count answers.
 * @param counting - The count, already started.
 * @param asleep - How many statements of the database sleep now (`pg_sleep`), asked of the
 * database itself.
 * @param change - Makes the schema change, which finishes once it has the lock.
 * @returns What the count answered, once the change is done.
 */
export async function changeWhileCounting<Result>(
  counting: Promise<Result>,
  asleep: () => Promise<number>,
  change: () => Promise<unknown>
): Promise<Result> {
  // 1. The scan has taken its lock once its transaction sleeps
  await eventually(async () => {
    expect(await asleep()).toBe(1);
  });

  // 2. The change, which goes through only when the count gives way, and the count's answer
  await change();
  return await counting;
}

/**
 * Opens a watched session whose scans last: each scan of a table is followed, in the same
 * transaction, by a sleep, so the scan's lock on the table is held while the sleep runs and a
 * schema change that arrives meanwhile queues behind it, as one does behind a count of a table too
 * large to read in a moment. The sleep is what the watcher cancels. Every other read (the rights
 * query) is as it is. A spec gives it as `countRows`'s `open`.
 *
 * @param seconds - How long each scan's transaction sleeps, if nothing cancels it.
 * @returns A replacement for `openWatchedSession`.
 */
export function lingeringScans(seconds: number): typeof openWatchedSession {
  return async (settings, options) => {
    // 1. The real session, or why it could not be opened
    const opened = await openWatchedSession(settings, options);
    if (!('session' in opened)) return opened;

    // 2. The same session, whose scans are followed by a sleep
    const { session } = opened;
    return {
      session: {
        close: () => session.close(),
        read: (sql, limits) =>
          session.read(
            sql.startsWith('SELECT count(*)') ? `${sql}; SELECT pg_sleep(${seconds})` : sql,
            limits
          )
      }
    };
  };
}

/**
 * A table by its schema and name.
 *
 * @param name - The table's name.
 * @param namespace - The table's schema; `public` when left out.
 * @returns The table's name, as the diff and the questions hold it.
 */
export function tableOf(name: string, namespace = 'public'): TableName {
  return { namespace, name };
}

/**
 * A row of the rights query (`rightsSql`), as `pg` gives it, for a table and column the role may
 * read: every right, no row security and an estimate of 120 rows; each field can be overridden by
 * its column's name.
 *
 * @param finding - The finding the row answers.
 * @param parts - The columns to give another value.
 * @returns The row.
 */
export function rightsRow(
  finding: number,
  parts: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    finding,
    table_found: true,
    column_found: true,
    can_use_schema: true,
    can_read: true,
    row_security: false,
    tuples: 120,
    ...parts
  };
}

/**
 * A question about the NULLs of a column, for the finding at a place.
 *
 * @param finding - The finding's place among the findings.
 * @param table - The table, by the names the target has.
 * @param column - The column, by the name the target has.
 * @param nameInTarget - The target's full name of the column when the change renames it; `null`
 * when left out.
 * @returns The question.
 */
export function nulls(
  finding: number,
  table: TableName,
  column: string,
  nameInTarget: string | null = null
): RowQuestion {
  return { finding, table, column, counted: 'null', nameInTarget };
}

/**
 * A question about every row of a table, for the finding at a place.
 *
 * @param finding - The finding's place among the findings.
 * @param table - The table, by the names the target has.
 * @param nameInTarget - The target's full name of the table when the change renames it; `null`
 * when left out.
 * @returns The question.
 */
export function everyRow(
  finding: number,
  table: TableName,
  nameInTarget: string | null = null
): RowQuestion {
  return { finding, table, column: null, counted: 'all', nameInTarget };
}
