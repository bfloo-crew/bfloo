// A drift change told in short words for the terminal's tree of the gate's drift: where it sits and
// a few words saying which side has what, with the environment's name and no Markdown. How a
// column, constraint, index or partition differs is told by `drift-clauses.ts`'s clauses

import type { Change, EnumName, TableName } from '../diff/types.ts';
import { constraintNoun } from '../review/constraint-words.ts';
import { tableText } from '../review/names.ts';
import { changeParts } from './change-parts.ts';
import { columnTraits, kindNoun, kindPhrase, labelList } from './change-words.ts';
import {
  attachedClause,
  boundClause,
  columnClauses,
  constraintClauses,
  detachedClause,
  indexClauses,
  keyClause
} from './drift-clauses.ts';
import type { FindingGroup } from './finding-parts.ts';
import { PLAIN_MARKS } from './plain-marks.ts';

/** A drift change in the parts the tree shows. */
export interface DriftParts {
  /** The table or enum type it belongs to. */
  group: FindingGroup;
  /** What it is about under the group; `null` when it is about the group itself. */
  object: string | null;
  /** A few words saying which side has what, without the name and without Markdown. */
  text: string;
}

// A change about a table: the table is the group
function inTable(table: TableName, object: string | null, text: string): DriftParts {
  return { group: { kind: 'table', name: tableText(table) }, object, text };
}

// A change about an enum type: the type is the group
function inType(enumType: EnumName, object: string | null, text: string): DriftParts {
  return { group: { kind: 'type', name: tableText(enumType) }, object, text };
}

/**
 * Tells one change of the gate's drift in the parts the terminal's tree shows: its table or enum
 * type, the column, constraint, index or label it is about, and words saying which side has what:
 * `column only on production (text)`, `index missing on production`, `differs: nullable on
 * production, NOT NULL expected`. The drift runs from what the deployed commit makes to the
 * target, so an addition is only on the target, a removal missing there, and a changed thing gives
 * the target's value first and the expected one after it.
 *
 * @param change - The change, from the base to the target.
 * @param target - What the target is called: the environment's name, such as `production`.
 * @returns Its group, object and words.
 */
export function driftParts(change: Change, target: string): DriftParts {
  switch (change.type) {
    case 'table-added':
      return inTable(change.table, null, `${kindNoun(change.tableKind)} only on ${target}`);
    case 'table-removed':
      return inTable(change.table, null, `${kindNoun(change.tableKind)} missing on ${target}`);
    case 'table-kind-changed': {
      const { before, after } = change.tableKind;
      return inTable(
        change.table,
        null,
        `differs: a ${kindPhrase(after)} on ${target}, a ${kindPhrase(before)} expected`
      );
    }
    case 'partition-key-changed':
      return inTable(change.table, null, `differs: ${keyClause(change, target, PLAIN_MARKS)}`);
    case 'partition-attached':
      return inTable(change.table, null, `differs: ${attachedClause(change, target, PLAIN_MARKS)}`);
    case 'partition-detached':
      return inTable(change.table, null, `differs: ${detachedClause(change, target, PLAIN_MARKS)}`);
    case 'partition-bound-changed':
      return inTable(change.table, null, `differs: ${boundClause(change, target, PLAIN_MARKS)}`);
    case 'column-added':
      return inTable(
        change.table,
        change.column.name,
        `column only on ${target} (${columnTraits(change.column, PLAIN_MARKS)})`
      );
    case 'column-removed':
      return inTable(change.table, change.column.name, `column missing on ${target}`);
    case 'column-changed':
      return inTable(
        change.table,
        change.column.name,
        `differs: ${columnClauses(change, target, PLAIN_MARKS).join('; ')}`
      );
    case 'enum-added':
      return inType(
        change.enumType,
        null,
        `enum type only on ${target}, with ${labelList(change.labels, PLAIN_MARKS)}`
      );
    case 'enum-removed':
      return inType(change.enumType, null, `enum type missing on ${target}`);
    case 'enum-label-added':
      return inType(
        change.enumType,
        change.label,
        change.precededBy === null
          ? `label only on ${target}, as the first label`
          : `label only on ${target}, after ${change.precededBy}`
      );
    case 'enum-label-removed':
      return inType(change.enumType, change.label, `label missing on ${target}`);
    case 'enum-labels-reordered': {
      const { before, after } = change.labels;
      return inType(
        change.enumType,
        null,
        `differs: labels in the order ${labelList(after, PLAIN_MARKS)} on ${target}, ${labelList(before, PLAIN_MARKS)} expected`
      );
    }
    case 'constraint-added':
    case 'constraint-removed': {
      const { constraint } = change;
      const noun = constraintNoun(constraint.kind).toLowerCase();
      const where = change.type === 'constraint-added' ? 'only on' : 'missing on';
      return inTable(change.table, constraint.name, `${noun} ${where} ${target}`);
    }
    case 'constraint-changed': {
      const noun = constraintNoun(change.after.kind).toLowerCase();
      return inTable(
        change.table,
        change.after.name,
        `${noun} differs: ${constraintClauses(change, target, PLAIN_MARKS)}`
      );
    }
    case 'index-added':
    case 'index-removed': {
      const { index } = change;
      const noun = index.unique ? 'unique index' : 'index';
      const added = change.type === 'index-added';
      // An index PostgreSQL holds invalid is told so: its printed statement does not say it
      const invalid = added && !index.valid ? ' as INVALID' : '';
      return inTable(
        change.table,
        index.name,
        `${noun} ${added ? 'only on' : 'missing on'} ${target}${invalid}`
      );
    }
    case 'index-changed': {
      const noun = change.after.unique ? 'unique index' : 'index';
      return inTable(
        change.table,
        change.after.name,
        `${noun} differs: ${indexClauses(change, target, PLAIN_MARKS)}`
      );
    }
    case 'table-renamed':
    case 'table-moved':
    case 'column-renamed':
    case 'enum-renamed':
    case 'enum-moved':
    case 'enum-label-renamed':
    case 'constraint-renamed':
    case 'constraint-made-again':
    case 'index-renamed': {
      // Never across two databases: told as a change, its sign left out on purpose (a drift row
      // has the failure mark, not the change's sign)
      const { group, object, text } = changeParts(change);
      return { group, object, text };
    }
    default: {
      // A change type added without drift words here is a type error
      const unreachable: never = change;
      return unreachable;
    }
  }
}
