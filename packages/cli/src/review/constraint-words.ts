// The words for a constraint's kind and for why its stored form or an index's differs, which a
// change's parts and a finding's sentence both use

import type { ConstraintField, IndexField } from '../diff/types.ts';
import type { ConstraintKind } from '../snapshot/types.ts';

// A constraint kind as a noun, in a person's words: the snapshot's `primary-key` is a primary key
const CONSTRAINT_NOUNS = new Map<ConstraintKind, string>([
  ['primary-key', 'Primary key'],
  ['unique', 'Unique constraint'],
  ['foreign-key', 'Foreign key'],
  ['check', 'Check constraint'],
  ['exclusion', 'Exclusion constraint']
]);

// The cause of a constraint or an index printing the same over other columns: a column was renamed
// away, or dropped, and another one has its name
const OTHER_COLUMN = 'a column it uses is another one of the same name';

// The fields of an index that hold the columns it uses, as numbers or in a stored expression
const INDEX_COLUMN_FIELDS: readonly IndexField[] = [
  'columns',
  'includes',
  'expressions',
  'predicate'
];

// The cause of a constraint's stored field differing while its printed definition is the same, in
// the order a constraint is written: a table or column made again under its name moves the oids
// and attnums the stored form holds, and the other fields name their own change
const STORED_CAUSES = new Map<ConstraintField, string>([
  ['columns', OTHER_COLUMN],
  ['references', 'the table or column it points at is another one of the same name'],
  ['onUpdate', 'its ON UPDATE action changes'],
  ['onDelete', 'its ON DELETE action changes'],
  ['match', 'its match type changes'],
  ['check', 'its check expression changes']
]);

/**
 * What a changed constraint or index is told as when only what PostgreSQL stores about it differs
 * and no cause can be named, with the printed definition and every flag the same.
 */
export const STORED_CHANGE = 'its stored form changes';

/**
 * Tells what a constraint added says of how it checks rows, for the words that add it: NOT
 * ENFORCED when no row is checked against it, NOT VALID when new rows are and the ones already
 * there are not, and nothing for an enforced, validated one. A removal says nothing of it:
 * PostgreSQL's printed definition of what was removed already says it.
 *
 * @param constraint - The constraint's `enforced` and `validated`.
 * @returns ` as NOT ENFORCED`, ` as NOT VALID` or an empty string.
 */
export function addedAs(constraint: { enforced: boolean; validated: boolean }): string {
  if (!constraint.enforced) return ' as NOT ENFORCED';
  return constraint.validated ? '' : ' as NOT VALID';
}

/**
 * Names the one of a constraint's three states it is in: enforced and validated, enforced and NOT
 * VALID, or NOT ENFORCED (never validated), so a drift says one state per side (as of 2026-11-25).
 *
 * @param constraint - The constraint's `enforced` and `validated`.
 * @returns `enforced`, `enforced, NOT VALID` or `NOT ENFORCED`.
 */
export function constraintState(constraint: { enforced: boolean; validated: boolean }): string {
  if (!constraint.enforced) return 'NOT ENFORCED';
  return constraint.validated ? 'enforced' : 'enforced, NOT VALID';
}

/**
 * Names a constraint kind as a noun.
 *
 * @param kind - The kind, as the snapshot writes it (`primary-key`); text a record from elsewhere
 *   holds is accepted too.
 * @returns The noun, such as `Primary key`; `Constraint` for a kind bfloo does not know.
 */
export function constraintNoun(kind: string): string {
  for (const [known, noun] of CONSTRAINT_NOUNS) if (known === kind) return noun;
  return 'Constraint';
}

/**
 * Names why a constraint's stored form differs, for each of the fields that name a cause.
 *
 * @param fields - The constraint's changed fields, as `diff` or a record writes them.
 * @returns The causes, in the order a constraint is written; empty when no field names one.
 */
export function storedCauses(fields: readonly string[]): string[] {
  const causes: string[] = [];
  for (const [field, cause] of STORED_CAUSES) if (fields.includes(field)) causes.push(cause);
  return causes;
}

/**
 * Names why an index's stored form differs while its printed definition is the same (as of
 * 2026-12-24).
 *
 * @param fields - The index's changed fields, as `diff` or a record writes them.
 * @returns That a column it uses is another one, when a field that holds its columns differs; else
 * {@link STORED_CHANGE}.
 */
export function storedIndexCause(fields: readonly string[]): string {
  return INDEX_COLUMN_FIELDS.some((field) => fields.includes(field)) ? OTHER_COLUMN : STORED_CHANGE;
}
