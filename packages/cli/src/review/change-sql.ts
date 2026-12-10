// The equivalent SQL of one change: the statements that make it, written from the change and the two
// snapshots it comes from. The Bfloo CLI compares two schemas and never sees the migrations'
// statements, so these are its own, not the migrations'

import type { Change } from '../diff/types.ts';
import {
  columnAddedSteps,
  columnChangedSteps,
  columnRemovedSteps,
  columnRenamedSteps
} from './column-sql.ts';
import {
  constraintAddedSteps,
  constraintChangedSteps,
  constraintMadeAgainSteps,
  constraintRemovedSteps,
  constraintRenamedSteps,
  indexAddedSteps,
  indexChangedSteps,
  indexRemovedSteps,
  indexRenamedSteps
} from './constraint-sql.ts';
import {
  enumAddedSteps,
  enumLabelAddedSteps,
  enumLabelRemovedSteps,
  enumLabelRenamedSteps,
  enumLabelsReorderedSteps,
  enumMovedSteps,
  enumRemovedSteps,
  enumRenamedSteps
} from './enum-sql.ts';
import {
  partitionAttachedSteps,
  partitionBoundChangedSteps,
  partitionDetachedSteps,
  partitionKeyChangedSteps,
  tableAddedSteps,
  tableKindChangedSteps,
  tableMovedSteps,
  tableRemovedSteps,
  tableRenamedSteps
} from './table-sql.ts';
import type { SqlContext, SqlStep } from './types.ts';

/**
 * Writes the pieces of one change's SQL, each with the phase and rank it runs in, in the order the
 * writer made them. A change the writer cannot express exactly gets one comment line, never a
 * wrong statement.
 *
 * @param change - The change, any of the 30 kinds.
 * @param context - The two snapshots the change comes from, and the PostgreSQL major.
 * @returns The steps.
 */
export function changeSteps(change: Change, context: SqlContext): SqlStep[] {
  switch (change.type) {
    case 'enum-added':
      return enumAddedSteps(change);
    case 'enum-removed':
      return enumRemovedSteps(change);
    case 'enum-renamed':
      return enumRenamedSteps(change, context);
    case 'enum-moved':
      return enumMovedSteps(change, context);
    case 'enum-label-added':
      return enumLabelAddedSteps(change, context);
    case 'enum-label-removed':
      return enumLabelRemovedSteps(change, context);
    case 'enum-label-renamed':
      return enumLabelRenamedSteps(change);
    case 'enum-labels-reordered':
      return enumLabelsReorderedSteps(change, context);
    case 'table-added':
      return tableAddedSteps(change, context);
    case 'table-removed':
      return tableRemovedSteps(change, context);
    case 'table-renamed':
      return tableRenamedSteps(change, context);
    case 'table-moved':
      return tableMovedSteps(change, context);
    case 'table-kind-changed':
      return tableKindChangedSteps(change);
    case 'partition-key-changed':
      return partitionKeyChangedSteps(change);
    case 'partition-attached':
      return partitionAttachedSteps(change, context);
    case 'partition-bound-changed':
      return partitionBoundChangedSteps(change, context);
    case 'partition-detached':
      return partitionDetachedSteps(change);
    case 'column-added':
      return columnAddedSteps(change, context);
    case 'column-removed':
      return columnRemovedSteps(change, context);
    case 'column-renamed':
      return columnRenamedSteps(change, context);
    case 'column-changed':
      return columnChangedSteps(change, context);
    case 'constraint-added':
      return constraintAddedSteps(change, context);
    case 'constraint-removed':
      return constraintRemovedSteps(change, context);
    case 'constraint-renamed':
      return constraintRenamedSteps(change, context);
    case 'constraint-made-again':
      return constraintMadeAgainSteps(change, context);
    case 'constraint-changed':
      return constraintChangedSteps(change, context);
    case 'index-added':
      return indexAddedSteps(change);
    case 'index-removed':
      return indexRemovedSteps(change);
    case 'index-renamed':
      return indexRenamedSteps(change, context);
    case 'index-changed':
      return indexChangedSteps(change);
  }
}

/**
 * Orders steps as they run: by phase, then by rank, and in the order they were written otherwise.
 *
 * @typeParam T - The kind of step: a step, or a step with more fields, which are kept.
 * @param steps - The steps of one change or of many.
 * @returns A new list, in running order.
 */
export function inRunningOrder<T extends SqlStep>(steps: readonly T[]): T[] {
  return [...steps].sort((a, b) => a.phase - b.phase || a.rank - b.rank);
}

/**
 * Writes the equivalent SQL of one change: its statements in the order they run, each ending with
 * `;`, one to a line, and a comment line (`--`) for what the Bfloo CLI cannot write as SQL. The
 * statements name tables, columns, constraints and indexes as they are named once the changes
 * before it, the renames, have run, so a change's SQL is run after the others' (`sqlScript`).
 *
 * @param change - The change, any of the 30 kinds.
 * @param context - The two snapshots the change comes from, and the PostgreSQL major.
 * @returns The statements joined by a newline.
 */
export function changeSql(change: Change, context: SqlContext): string {
  return inRunningOrder(changeSteps(change, context))
    .map((one) => one.sql)
    .join('\n');
}
