// The pieces a change's SQL is made of: a statement with the phase and rank it runs in, a comment
// line for what cannot be written, and the snapshot lookups the writers share

import type { EnumName, TableName } from '../diff/types.ts';
import type { SnapshotColumn, SnapshotEnum, SnapshotTable } from '../snapshot/types.ts';
import {
  CANNOT_WRITE,
  INHERITED_COLUMN,
  INHERITED_CONSTRAINT,
  SQL_FALLBACK_MAJOR
} from './constants.ts';
import type { SqlContext, SqlStep } from './types.ts';

/**
 * Makes one piece of a change's SQL.
 *
 * @param phase - The phase it runs in, a value of `SQL_PHASES`.
 * @param sql - The statement, ending with `;`, or a `--` comment line.
 * @param rank - Where it runs within its phase, lowest first; `0` when the phase has no order.
 * @returns The step.
 */
export function step(phase: number, sql: string, rank = 0): SqlStep {
  return { phase, rank, sql };
}

/**
 * Says in a comment line that a change cannot be written as SQL, never a statement that would be
 * wrong: the Bfloo CLI cannot write this change as SQL, and why.
 *
 * @param phase - The phase the change's statements run in, a value of `SQL_PHASES`.
 * @param why - Why it cannot, as a short clause with no full stop.
 * @returns The one comment step.
 */
export function cannotWrite(phase: number, why: string): SqlStep[] {
  // A name in the reason may hold a line break, which would start a statement after the comment
  return [step(phase, `${CANNOT_WRITE}${why.replace(/[\r\n]+/g, ' ')}`)];
}

/**
 * Says in a comment line that a column change needs no statement of its own, as the column is the
 * partitioned table's and the change of the parent makes it on the partition too.
 *
 * @param phase - The phase the change's statement would run in, a value of `SQL_PHASES`.
 * @returns The one comment step.
 */
export function inheritedColumn(phase: number): SqlStep[] {
  return [step(phase, INHERITED_COLUMN)];
}

/**
 * Says in a comment line that a constraint change needs no statement of its own, as the constraint
 * is the partitioned table's and the change of the parent makes it on the partition too.
 *
 * @param phase - The phase the change's statement would run in, a value of `SQL_PHASES`.
 * @returns The one comment step.
 */
export function inheritedConstraint(phase: number): SqlStep[] {
  return [step(phase, INHERITED_CONSTRAINT)];
}

/**
 * Tells whether a constraint of a table is its parent's through the whole run: the table stays
 * attached to the same parent with the same bounds (`keepsParentColumns`), and the parent has a
 * constraint of that name in the snapshot given, which the partition receives from it (a check;
 * the keys, foreign keys and indexes a partition gets are copies the snapshot leaves out).
 *
 * @param context - The two snapshots.
 * @param table - The partition, by its later name.
 * @param name - The constraint's name in the snapshot given.
 * @param side - The snapshot whose parent is read: `before` for a constraint that is dropped,
 * `after` for any other.
 * @returns Whether the parent's change of the constraint is the one that makes it on the table.
 */
export function keepsParentConstraint(
  context: SqlContext,
  table: TableName,
  name: string,
  side: 'before' | 'after'
): boolean {
  if (!keepsParentColumns(context, table)) return false;
  const parentOid = laterTable(context, table)?.partitionOf?.oid;
  const parent = context[side].tables.find((candidate) => candidate.oid === parentOid);
  return parent?.constraints.some((one) => one.name === name) === true;
}

/**
 * Says in a comment line that a rename cannot be written as SQL, because the name it gives is held
 * in the earlier schema by another object of the same kind, which the changes run after the
 * renames (a drop, or a rename of its own) free only later. It covers a swap of two names, a
 * rename chain, and a name a dropped object had.
 *
 * @param phase - The phase the rename's statement would run in, a value of `SQL_PHASES`.
 * @param what - The kind of object, as the reason says it (`table`, `column`).
 * @param name - The name the rename gives.
 * @returns The one comment step.
 */
export function nameHeld(phase: number, what: string, name: string): SqlStep[] {
  return cannotWrite(
    phase,
    `the name ${name} is held by another ${what} when this rename runs, which a drop or a rename of that ${what} frees only later`
  );
}

/**
 * Tells whether a list of objects of the earlier snapshot holds a name for an object other than
 * the one being renamed.
 *
 * @param objects - The earlier objects of one kind in one place: a schema's tables or enum types, a
 * table's columns, constraints or indexes.
 * @param name - The name the rename gives.
 * @param own - The object being renamed, as that list holds it; `undefined` when it is not there.
 * @returns Whether another object has the name.
 */
export function holdsName(
  objects: readonly { name: string }[],
  name: string,
  own: { name: string } | undefined
): boolean {
  return objects.some((one) => one.name === name && one !== own);
}

/**
 * Finds a table in the earlier snapshot by the name a change gives it in the later one: the same
 * table by its oid.
 *
 * @param context - The two snapshots.
 * @param table - The table, by its later name.
 * @returns The table as it was; `undefined` when either snapshot lacks it.
 */
export function earlierTable(context: SqlContext, table: TableName): SnapshotTable | undefined {
  const later = laterTable(context, table);
  return later === undefined
    ? undefined
    : context.before.tables.find((candidate) => candidate.oid === later.oid);
}

/**
 * Tells whether a table's columns come from its parent through the whole run: it is a partition of
 * the same parent with the same bounds on both sides, so it stays attached and the parent's
 * column changes reach it (a partition detached, attached or given other bounds is a plain table
 * while the columns change, and takes its own).
 *
 * @param context - The two snapshots.
 * @param table - The table, by its later name.
 * @returns Whether a column change of the table is the parent's to make.
 */
export function keepsParentColumns(context: SqlContext, table: TableName): boolean {
  const later = laterTable(context, table);
  if (later === undefined || later.partitionOf === null) return false;
  const earlier = context.before.tables.find((candidate) => candidate.oid === later.oid);
  const parent = earlier?.partitionOf;
  if (parent === null || parent === undefined) return false;
  return parent.oid === later.partitionOf.oid && parent.bound === later.partitionOf.bound;
}

/**
 * Reads the PostgreSQL major from a server's version as it names it.
 *
 * @param version - The version in full, such as `16.11` or `18.0`.
 * @returns The major (`16`); the oldest major the Bfloo CLI supports when the text starts with no
 * number, which keeps to statements every supported major takes.
 */
export function majorOf(version: string): number {
  const major = Number.parseInt(version, 10);
  return Number.isNaN(major) ? SQL_FALLBACK_MAJOR : major;
}

/**
 * Finds a table in the later snapshot by the name a change gives it.
 *
 * @param context - The two snapshots.
 * @param name - The table's schema and name.
 * @returns The table; `undefined` when the later snapshot has none of that name.
 */
export function laterTable(context: SqlContext, name: TableName): SnapshotTable | undefined {
  return context.after.tables.find(
    (table) => table.namespace === name.namespace && table.name === name.name
  );
}

/**
 * Finds a column in the later snapshot by its table's and its own name.
 *
 * @param context - The two snapshots.
 * @param table - The column's table, by its later name.
 * @param column - The column's later name.
 * @returns The column; `undefined` when the later snapshot has no such table or column.
 */
export function laterColumn(
  context: SqlContext,
  table: TableName,
  column: string
): SnapshotColumn | undefined {
  return laterTable(context, table)?.columns.find((candidate) => candidate.name === column);
}

/**
 * Finds an enum type in the later snapshot by the name a change gives it.
 *
 * @param context - The two snapshots.
 * @param name - The type's schema and name.
 * @returns The type with its labels in their order; `undefined` when the later snapshot has none
 * of that name.
 */
export function laterEnum(context: SqlContext, name: EnumName): SnapshotEnum | undefined {
  return context.after.enums.find(
    (type) => type.namespace === name.namespace && type.name === name.name
  );
}
