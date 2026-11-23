// The words for the gate's drift as sentences: one line for each change between what the deployed
// commit makes (the base) and the target database, told as a difference between two databases. The
// terminal's tree tells the same in parts (`drift-parts.ts`), from the same clauses
// (`drift-clauses.ts`)

import type { Change } from '../diff/types.ts';
import { constraintNoun } from '../review/constraint-words.ts';
import { CODE_MARKS } from '../review/finding-marks.ts';
import { inlineCode } from '../review/inline-code.ts';
import { columnCode, enumCode, tableCode } from '../review/names.ts';
import { changeLine, columnTraits, kindNoun, kindPhrase, labelList } from './change-words.ts';
import {
  attachedClause,
  boundClause,
  columnClauses,
  constraintClauses,
  detachedClause,
  indexClauses
} from './drift-clauses.ts';

// What the sentences call the target: they have no environment's name to give
const TARGET = 'the target';

/**
 * Tells one change of the gate's drift as a sentence. The drift runs from what the deployed commit
 * makes to the target, across two databases, so a change is not something done: an addition is
 * a thing only the target has, a removal one the target lacks, and a changed thing gives the
 * target's value first and the expected one, the base's, after it.
 *
 * Every type that can appear across two databases has words of its own, with every name, type and
 * default a team wrote in a code span. A rename, a move, a constraint made again and a renamed
 * label never appear across two databases, where nothing is paired by identity: they are told by
 * {@link changeLine}.
 *
 * @param change - The change, from the base to the target.
 * @returns The line, ended with its stop, on one line.
 */
export function driftLine(change: Change): string {
  switch (change.type) {
    case 'table-added':
      return `${kindNoun(change.tableKind)} ${tableCode(change.table)} exists only on the target.`;
    case 'table-removed':
      return `${kindNoun(change.tableKind)} ${tableCode(change.table)} is missing on the target.`;
    case 'table-kind-changed': {
      const { before, after } = change.tableKind;
      return `Table ${tableCode(change.table)} differs: a ${kindPhrase(after)} on the target, a ${kindPhrase(before)} expected.`;
    }
    case 'partition-attached':
      return `Table ${tableCode(change.table)} differs: ${attachedClause(change, TARGET, CODE_MARKS)}.`;
    case 'partition-detached':
      return `Table ${tableCode(change.table)} differs: ${detachedClause(change, TARGET, CODE_MARKS)}.`;
    case 'partition-bound-changed':
      return `Table ${tableCode(change.table)} differs: ${boundClause(change, TARGET, CODE_MARKS)}.`;
    case 'column-added':
      return `Column ${columnCode(change.table, change.column.name)} exists only on the target (${columnTraits(change.column)}).`;
    case 'column-removed':
      return `Column ${columnCode(change.table, change.column.name)} is missing on the target.`;
    case 'column-changed': {
      const name = columnCode(change.table, change.column);
      return `Column ${name} differs: ${columnClauses(change.fields, TARGET, CODE_MARKS).join('; ')}.`;
    }
    case 'enum-added':
      return `Enum type ${enumCode(change.enumType)} exists only on the target, with ${labelList(change.labels)}.`;
    case 'enum-removed':
      return `Enum type ${enumCode(change.enumType)} is missing on the target.`;
    case 'enum-label-added': {
      const place =
        change.precededBy === null
          ? 'as its first label'
          : `after ${inlineCode(change.precededBy)}`;
      return `Label ${inlineCode(change.label)} of enum type ${enumCode(change.enumType)} exists only on the target, ${place}.`;
    }
    case 'enum-label-removed':
      return `Label ${inlineCode(change.label)} of enum type ${enumCode(change.enumType)} is missing on the target.`;
    case 'enum-labels-reordered': {
      const { before, after } = change.labels;
      return `The shared labels of enum type ${enumCode(change.enumType)} differ in order: ${labelList(after)} on the target, ${labelList(before)} expected.`;
    }
    case 'constraint-added':
    case 'constraint-removed': {
      const { constraint } = change;
      const noun = constraintNoun(constraint.kind);
      const verb = change.type === 'constraint-added' ? 'exists only on' : 'is missing on';
      return `${noun} ${inlineCode(constraint.name)} on ${tableCode(change.table)} ${verb} the target: ${inlineCode(constraint.definition)}.`;
    }
    case 'constraint-changed': {
      const noun = constraintNoun(change.after.kind);
      return `${noun} ${inlineCode(change.after.name)} on ${tableCode(change.table)} differs: ${constraintClauses(change, TARGET, CODE_MARKS)}.`;
    }
    case 'index-added':
    case 'index-removed': {
      const { index } = change;
      const noun = index.unique ? 'Unique index' : 'Index';
      const added = change.type === 'index-added';
      // An index PostgreSQL holds invalid is told so: its printed statement does not say it
      const invalid = added && !index.valid ? ' as INVALID' : '';
      return `${noun} ${inlineCode(index.name)} on ${tableCode(change.table)} ${added ? 'exists only on' : 'is missing on'} the target${invalid}: ${inlineCode(index.definition)}.`;
    }
    case 'index-changed': {
      const noun = change.after.unique ? 'Unique index' : 'Index';
      return `${noun} ${inlineCode(change.after.name)} on ${tableCode(change.table)} differs: ${indexClauses(change, TARGET, CODE_MARKS)}.`;
    }
    case 'table-renamed':
    case 'table-moved':
    case 'column-renamed':
    case 'enum-renamed':
    case 'enum-moved':
    case 'enum-label-renamed':
    case 'constraint-renamed':
    case 'constraint-made-again':
    case 'index-renamed':
      // Never across two databases: told as a change
      return changeLine(change);
    default: {
      // A change type added without drift words here is a type error
      const unreachable: never = change;
      return unreachable;
    }
  }
}
