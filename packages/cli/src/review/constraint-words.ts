// The words for a constraint's kind and for why its stored form differs, which a change's line
// and a finding's sentence both use

import type { ConstraintField } from '../diff/types.ts';
import type { ConstraintKind } from '../snapshot/types.ts';

// A constraint kind as a noun, in a person's words: the snapshot's `primary-key` is a primary key
const CONSTRAINT_NOUNS = new Map<ConstraintKind, string>([
  ['primary-key', 'Primary key'],
  ['unique', 'Unique constraint'],
  ['foreign-key', 'Foreign key'],
  ['check', 'Check constraint'],
  ['exclusion', 'Exclusion constraint']
]);

// The cause of a constraint's stored field differing while its printed definition is the same, in
// the order a constraint is written: a table or column made again under its name moves the oids
// and attnums the stored form holds, and the other fields name their own change
const STORED_CAUSES = new Map<ConstraintField, string>([
  ['columns', 'a column it covers is another one of the same name'],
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
