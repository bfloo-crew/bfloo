// The words for each type of change: one line each, for the comment's list of every change, in
// the words of a change made to one database (the gate's drift has its own: `drift-words.ts`)

import type {
  Before,
  Change,
  ColumnChanged,
  ConstraintChanged,
  ConstraintField,
  ConstraintMadeAgain,
  IndexChanged,
  IndexField
} from '../diff/types.ts';
import {
  addedAs,
  constraintNoun,
  STORED_CHANGE,
  storedCauses
} from '../review/constraint-words.ts';
import { CODE_MARKS, type Marks } from '../review/finding-marks.ts';
import { inlineCode } from '../review/inline-code.ts';
import { columnCode, enumCode, tableCode } from '../review/names.ts';
import type { GeneratedKind, SnapshotColumn, TableKind } from '../snapshot/types.ts';

// The fields of a constraint that are flags, which are told in words of their own and are no
// reason to show the definition before and after: PostgreSQL prints a flag in the definition
// (NOT VALID, NOT ENFORCED, DEFERRABLE, INITIALLY DEFERRED), so it moves with the flag (NOT
// ENFORCED as of 2026-11-25)
const CONSTRAINT_FLAGS = new Set<ConstraintField>([
  'deferrable',
  'deferred',
  'enforced',
  'validated'
]);

// The fields of an index that are flags, told like a constraint's: an index made INVALID, or
// renamed in the same migration, prints another definition and has changed nothing else
const INDEX_FLAGS = new Set<IndexField>(['valid']);

/**
 * Tells labels as a list of code spans, `a`, `b`; none says so.
 *
 * @param labels - The labels, in order.
 * @param marks - How a label is shown: in a code span, or as text.
 * @returns The list as text.
 */
export function labelList(labels: string[], marks: Marks = CODE_MARKS): string {
  return labels.length === 0 ? 'no labels' : labels.map(marks.text).join(', ');
}

// A definition before and after as a part of a changed line, told only when it differs
function definitionPart(before: string, after: string, marks: Marks): string[] {
  if (before === after) return [];
  return [`definition changes from ${marks.text(before)} to ${marks.text(after)}`];
}

// The line of a constraint added or removed: its kind, name and table, NOT ENFORCED where no row is
// checked against it and NOT VALID where PostgreSQL has not checked the rows already there (told
// for an addition only: a removal's printed definition already ends in it), and the definition
// PostgreSQL prints
function constraintLine(
  change: Extract<Change, { type: 'constraint-added' | 'constraint-removed' }>
): string {
  const { constraint } = change;
  const noun = constraintNoun(constraint.kind);
  const verb = change.type === 'constraint-added' ? 'added' : 'removed';
  const checked = change.type === 'constraint-added' ? addedAs(constraint) : '';
  const name = inlineCode(constraint.name);
  return `${noun} ${name} on ${tableCode(change.table)} is ${verb}${checked}: ${inlineCode(constraint.definition)}.`;
}

// The line of a constraint made again as the same rule: its kind, name and table. Under two names
// it was dropped and added again, as the new name says; under one, the snapshots cannot tell that
// from PostgreSQL making it again by itself, so the line says only "made again"
function constraintMadeAgainLine(change: ConstraintMadeAgain): string {
  const { before, after } = change;
  const noun = constraintNoun(after.kind);
  const subject = `${noun} ${inlineCode(before.name)} on ${tableCode(change.table)}`;
  if (before.name === after.name) return `${subject} is made again, the same rule.`;
  return `${subject} is dropped and added again as ${inlineCode(after.name)}, the same rule.`;
}

/**
 * Tells what a changed constraint's change is: the definition before and after where it differs
 * and a field that is no flag differs (a flag, or a rename of a column, moves the printed
 * definition with no change of the constraint), and each flag that differs, in the way it moved.
 * It follows the constraint in the comment's line and in the tree's row.
 *
 * @param change - The change.
 * @param marks - How a definition is shown: in a code span, or as text.
 * @returns The parts joined by semicolons, or the cause of the stored form's difference.
 */
export function constraintChangeTold(change: ConstraintChanged, marks: Marks = CODE_MARKS): string {
  const { before, after } = change;
  const parts = change.fields.some((field) => !CONSTRAINT_FLAGS.has(field))
    ? definitionPart(before.definition, after.definition, marks)
    : [];
  // Each flag that differs, in the order a constraint is written
  if (change.fields.includes('deferrable')) {
    parts.push(after.deferrable ? 'it becomes deferrable' : 'it is no longer deferrable');
  }
  if (change.fields.includes('deferred')) {
    parts.push(after.deferred ? 'it becomes initially deferred' : 'it becomes initially immediate');
  }
  // Whether it checks rows, told by the state it ends in; a move between the enforced states is
  // told by `validated`, and the two are never both in `fields`
  if (change.fields.includes('enforced')) {
    if (!after.enforced) parts.push('it becomes NOT ENFORCED');
    else
      parts.push(after.validated ? 'it is enforced again' : 'it is enforced again and NOT VALID');
  }
  if (change.fields.includes('validated')) {
    parts.push(after.validated ? 'it is validated' : 'it becomes NOT VALID');
  }
  // With nothing printed to show, the cause of each stored field that differs, or the bare words
  if (parts.length === 0) parts.push(...storedCauses(change.fields));
  return parts.length > 0 ? parts.join('; ') : STORED_CHANGE;
}

// The line of a changed constraint: its kind, name and table, and what changed
function constraintChanged(change: ConstraintChanged): string {
  const noun = constraintNoun(change.after.kind);
  return `${noun} ${inlineCode(change.after.name)} on ${tableCode(change.table)} changes: ${constraintChangeTold(change)}.`;
}

// The line of an index added or removed: unique or not, its name and table, and the statement that
// makes it, with "as INVALID" where PostgreSQL holds it invalid (its printed statement does not
// say so)
function indexLine(change: Extract<Change, { type: 'index-added' | 'index-removed' }>): string {
  const noun = change.index.unique ? 'Unique index' : 'Index';
  const verb = change.type === 'index-added' ? 'added' : 'removed';
  const invalid = change.index.valid ? '' : ' as INVALID';
  const name = inlineCode(change.index.name);
  return `${noun} ${name} on ${tableCode(change.table)} is ${verb}${invalid}: ${inlineCode(change.index.definition)}.`;
}

/**
 * Tells what a changed index's change is: the definition before and after where it differs and a
 * field that is no flag differs (a rename of the index or of a column it uses, or its validity,
 * moves the printed definition with no change of the index), and the way its validity moved. It
 * follows the index in the comment's line and in the tree's row.
 *
 * @param change - The change.
 * @param marks - How a definition is shown: in a code span, or as text.
 * @returns The parts joined by semicolons, or that its stored form changes.
 */
export function indexChangeTold(change: IndexChanged, marks: Marks = CODE_MARKS): string {
  const { before, after } = change;
  const parts = change.fields.some((field) => !INDEX_FLAGS.has(field))
    ? definitionPart(before.definition, after.definition, marks)
    : [];
  if (change.fields.includes('valid')) {
    parts.push(after.valid ? 'it becomes valid' : 'it becomes INVALID');
  }
  return parts.length > 0 ? parts.join('; ') : STORED_CHANGE;
}

// The line of a changed index: unique or not, its name and table, and what changed
function indexChanged(change: IndexChanged): string {
  const noun = change.after.unique ? 'Unique index' : 'Index';
  return `${noun} ${inlineCode(change.after.name)} on ${tableCode(change.table)} changes: ${indexChangeTold(change)}.`;
}

/**
 * Tells a table kind as a noun: `table` and `partitioned` are the snapshot's words, not a person's.
 *
 * @param kind - The table kind.
 * @returns `Table` or `Partitioned table`.
 */
export function kindNoun(kind: TableKind): string {
  return kind === 'partitioned' ? 'Partitioned table' : 'Table';
}

/**
 * Tells a table kind as a phrase after "a": the plain table the snapshot calls `table`, or
 * partitioned.
 *
 * @param kind - The table kind.
 * @returns `plain table` or `partitioned table`.
 */
export function kindPhrase(kind: TableKind): string {
  return kind === 'partitioned' ? 'partitioned table' : 'plain table';
}

// A field that can be absent, told as added, dropped or changed: `default `0` is added`
function optionalField(label: string, before: string | null, after: string | null): string {
  if (before === null) return `${label} is added: ${inlineCode(after ?? '')}`;
  if (after === null) return `${label} is dropped: ${inlineCode(before)}`;
  return `${label} changes from ${inlineCode(before)} to ${inlineCode(after)}`;
}

/**
 * Names a generated column's expression for the words that add or drop it: a virtual column's is
 * told as such, a stored one's needs no word (as of 2026-11-25).
 *
 * @param kinds - The column's `generatedKind` change, where the column became generated or
 * stopped being so; absent when the kind did not change.
 * @returns `virtual expression` when the side that is generated is virtual, else `expression`.
 */
export function expressionNoun(kinds: Before<GeneratedKind | null> | undefined): string {
  return (kinds?.after ?? kinds?.before) === 'virtual' ? 'virtual expression' : 'expression';
}

// The parts of a changed column's line, one per changed field, in the fields' order. A
// column whose only changes are a validity or a generation kind still reads as a sentence
function fieldParts(change: ColumnChanged): string[] {
  const { fields } = change;
  const parts: string[] = [];
  // Each changed field, in the order a column's keys are written
  if (fields.type !== undefined) {
    parts.push(
      `type changes from ${inlineCode(fields.type.before)} to ${inlineCode(fields.type.after)}`
    );
  }
  if (fields.notNull !== undefined) {
    // A NOT NULL added NOT VALID checks no row already there, as a constraint added so
    const added =
      change.notNullNotValid === true ? 'NOT NULL is added as NOT VALID' : 'NOT NULL is added';
    parts.push(fields.notNull.after ? added : 'NOT NULL is dropped');
  }
  if (fields.notNullValidated !== undefined) {
    parts.push(
      fields.notNullValidated.after ? 'NOT NULL is validated' : 'NOT NULL becomes NOT VALID'
    );
  }
  if (fields.default !== undefined) {
    parts.push(optionalField('default', fields.default.before, fields.default.after));
  }
  if (fields.identity !== undefined) {
    parts.push(optionalField('identity', fields.identity.before, fields.identity.after));
  }
  const kinds = fields.generatedKind;
  if (fields.generated !== undefined) {
    const { before, after } = fields.generated;
    // An expression added or dropped names how the column holds it; one that changes does not
    const noun = before === null || after === null ? expressionNoun(kinds) : 'expression';
    parts.push(optionalField(noun, before, after));
  }
  // A column that stays generated and changes how it holds its value
  if (kinds !== undefined && kinds.before !== null && kinds.after !== null) {
    parts.push(`generation changes from ${kinds.before} to ${kinds.after}`);
  }
  if (fields.collation !== undefined) {
    parts.push(optionalField('collation', fields.collation.before, fields.collation.after));
  }
  return parts;
}

// The line of a changed column: its changed fields after a colon
function columnChanged(change: ColumnChanged): string {
  const name = columnCode(change.table, change.column);
  return `Column ${name} changes: ${fieldParts(change).join('; ')}.`;
}

/**
 * Tells what a column shown whole says of it: its type, NOT NULL (with NOT VALID where its rows
 * were not checked), default and, for a virtual generated column, `generated, virtual`, as the
 * text that goes in brackets.
 *
 * @param column - The column.
 * @param marks - How a type and a default are shown: in a code span, or as text.
 * @returns The traits, joined by commas.
 */
export function columnTraits(column: SnapshotColumn, marks: Marks = CODE_MARKS): string {
  const traits = [marks.text(column.type)];
  if (column.notNull) traits.push(column.notNullValidated ? 'NOT NULL' : 'NOT NULL (NOT VALID)');
  if (column.default !== null) traits.push(`default ${marks.text(column.default)}`);
  if (column.generatedKind === 'virtual') traits.push('generated, virtual');
  return traits.join(', ');
}

/**
 * Tells one change as a line, naming its table, column, enum type, constraint or index, and what
 * differs, with every name, type and default a team wrote in a code span.
 *
 * @param change - The change.
 * @returns The line, ended with its stop, on one line.
 */
export function changeLine(change: Change): string {
  switch (change.type) {
    case 'table-added':
      return `${kindNoun(change.tableKind)} ${tableCode(change.table)} is added.`;
    case 'table-removed':
      return `${kindNoun(change.tableKind)} ${tableCode(change.table)} is removed.`;
    case 'table-renamed':
      return `Table ${tableCode(change.before)} is renamed to ${tableCode(change.after)}.`;
    case 'table-moved':
      return `Table ${tableCode(change.before)} moves to ${tableCode(change.after)}.`;
    case 'table-kind-changed': {
      const { before, after } = change.tableKind;
      return `Table ${tableCode(change.table)} changes from a ${kindPhrase(before)} to a ${kindPhrase(after)}.`;
    }
    case 'partition-attached':
      return `Table ${tableCode(change.table)} is attached to ${tableCode(change.parent)} as a partition ${inlineCode(change.bound)}.`;
    case 'partition-bound-changed':
      return `Partition ${tableCode(change.table)} of ${tableCode(change.parent)} changes its bounds from ${inlineCode(change.bound.before)} to ${inlineCode(change.bound.after)}.`;
    case 'partition-detached':
      return `Table ${tableCode(change.table)} is detached from ${tableCode(change.parent)}: it is a table of its own now.`;
    case 'column-added':
      return `Column ${columnCode(change.table, change.column.name)} is added (${columnTraits(change.column)}).`;
    case 'column-removed':
      return `Column ${columnCode(change.table, change.column.name)} is removed.`;
    case 'column-renamed':
      return `Column ${columnCode(change.table, change.before)} is renamed to ${columnCode(change.table, change.after)}.`;
    case 'column-changed':
      return columnChanged(change);
    case 'enum-added':
      return `Enum type ${enumCode(change.enumType)} is added with ${labelList(change.labels)}.`;
    case 'enum-removed':
      return `Enum type ${enumCode(change.enumType)} is removed.`;
    case 'enum-renamed':
      return `Enum type ${enumCode(change.before)} is renamed to ${enumCode(change.after)}.`;
    case 'enum-moved':
      return `Enum type ${enumCode(change.before)} moves to ${enumCode(change.after)}.`;
    case 'enum-label-added': {
      const place =
        change.precededBy === null
          ? 'as its first label'
          : `after ${inlineCode(change.precededBy)}`;
      return `Label ${inlineCode(change.label)} is added to enum type ${enumCode(change.enumType)}, ${place}.`;
    }
    case 'enum-label-removed':
      return `Label ${inlineCode(change.label)} is removed from enum type ${enumCode(change.enumType)}.`;
    case 'enum-label-renamed':
      return `Label ${inlineCode(change.before)} of enum type ${enumCode(change.enumType)} is renamed to ${inlineCode(change.after)}.`;
    case 'enum-labels-reordered': {
      const { before, after } = change.labels;
      return `The labels of enum type ${enumCode(change.enumType)} change order from ${labelList(before)} to ${labelList(after)}.`;
    }
    case 'constraint-added':
    case 'constraint-removed':
      return constraintLine(change);
    case 'constraint-renamed':
      return `Constraint ${inlineCode(change.before)} on ${tableCode(change.table)} is renamed to ${inlineCode(change.after)}.`;
    case 'constraint-made-again':
      return constraintMadeAgainLine(change);
    case 'constraint-changed':
      return constraintChanged(change);
    case 'index-added':
    case 'index-removed':
      return indexLine(change);
    case 'index-renamed':
      return `Index ${inlineCode(change.before)} on ${tableCode(change.table)} is renamed to ${inlineCode(change.after)}.`;
    case 'index-changed':
      return indexChanged(change);
    default: {
      // A change type added without words here is a type error
      const unreachable: never = change;
      return unreachable;
    }
  }
}
