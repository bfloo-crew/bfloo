// The words the report's parts share across a review's changes (`change-parts.ts`) and the gate's
// drift (`drift-parts.ts`, `drift-clauses.ts`): a list of labels, a table kind, the noun of an
// expression, a column's traits, and what a changed constraint or index comes to, each shown as
// the `Marks` given show it

import type {
  Before,
  ConstraintChanged,
  ConstraintField,
  IndexChanged,
  IndexField
} from '../diff/types.ts';
import { STORED_CHANGE, storedCauses, storedIndexCause } from '../review/constraint-words.ts';
import type { Marks } from '../review/finding-marks.ts';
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
 * Tells labels as a list, each shown as the marks show it; none says so.
 *
 * @param labels - The labels, in order.
 * @param marks - How a label is shown: in a code span, or as text.
 * @returns The list as text.
 */
export function labelList(labels: string[], marks: Marks): string {
  return labels.length === 0 ? 'no labels' : labels.map(marks.text).join(', ');
}

// A definition before and after as a part of a changed constraint's or index's words, told only
// when it differs
function definitionPart(before: string, after: string, marks: Marks): string[] {
  if (before === after) return [];
  return [`definition changes from ${marks.printed(before)} to ${marks.printed(after)}`];
}

/**
 * Tells what a changed constraint's change is: the definition before and after where it differs
 * and a field that is no flag differs (a flag, or a rename of a column, moves the printed
 * definition with no change of the constraint), and each flag that differs, in the way it moved.
 * It follows the constraint in the comment's item and in the tree's row.
 *
 * @param change - The change.
 * @param marks - How a definition is shown: in a code span, or as text.
 * @returns The parts joined by semicolons, or the cause of the stored form's difference.
 */
export function constraintChangeTold(change: ConstraintChanged, marks: Marks): string {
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

/**
 * Tells what a changed index's change is: the definition before and after where it differs and a
 * field that is no flag differs (a rename of the index or of a column it uses, or its validity,
 * moves the printed definition with no change of the index), and the way its validity moved. It
 * follows the index in the comment's item and in the tree's row.
 *
 * @param change - The change.
 * @param marks - How a definition is shown: in a code span, or as text.
 * @returns The parts joined by semicolons, or the cause of the stored form's difference.
 */
export function indexChangeTold(change: IndexChanged, marks: Marks): string {
  const { before, after } = change;
  const parts = change.fields.some((field) => !INDEX_FLAGS.has(field))
    ? definitionPart(before.definition, after.definition, marks)
    : [];
  if (change.fields.includes('valid')) {
    parts.push(after.valid ? 'it becomes valid' : 'it becomes INVALID');
  }
  return parts.length > 0 ? parts.join('; ') : storedIndexCause(change.fields);
}

/**
 * Tells a table kind as a noun: `table` and `partitioned` are the snapshot's words, not a person's.
 *
 * @param kind - The table kind.
 * @returns `table` or `partitioned table`.
 */
export function kindNoun(kind: TableKind): string {
  return kind === 'partitioned' ? 'partitioned table' : 'table';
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

/**
 * Tells what a column shown whole says of it: its type, NOT NULL (with NOT VALID where its rows
 * were not checked), default and, for a virtual generated column, `generated, virtual`, as the
 * text that goes in brackets.
 *
 * @param column - The column.
 * @param marks - How a type and a default are shown: in a code span, or as text.
 * @returns The traits, joined by commas.
 */
export function columnTraits(column: SnapshotColumn, marks: Marks): string {
  const traits = [marks.text(column.type)];
  if (column.notNull) traits.push(column.notNullValidated ? 'NOT NULL' : 'NOT NULL (NOT VALID)');
  if (column.default !== null) traits.push(`default ${marks.printed(column.default)}`);
  if (column.generatedKind === 'virtual') traits.push('generated, virtual');
  return traits.join(', ');
}
