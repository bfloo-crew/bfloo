// The severity of every finding code, in one table, and the few that depend on a fact beside it

import type { FindingCode, FindingSeverity } from './types.ts';

// The severity of each code that has one whatever its facts: a type change's depends on what
// PostgreSQL does, so `type-changed` is not here, and a constraint or index replaced depends on
// whether a rule is enforced before or after (`replacedSeverity`). A table or column dropped, a
// column replaced, a NOT NULL added and an enum label removed lose data or fail on a row; a rename
// (of a table, a column, an enum type or a label) or a move to another schema leaves code that
// still runs reading the old name; the rest changes behaviour without a risk to the data. No
// constraint, index or partition change is a danger (as of 2026-11-13): a `warning` can fail on
// the rows a table holds, make a busy table wait, or take away a rule the database enforced; a
// `note` is worth a look and no risk to a deploy
const SEVERITY = new Map<FindingCode, FindingSeverity>([
  ['enum-label-removed', 'danger'],
  ['enum-renamed', 'warning'],
  ['enum-moved', 'warning'],
  ['enum-label-renamed', 'warning'],
  ['enum-labels-reordered', 'note'],
  ['table-dropped', 'danger'],
  ['column-dropped', 'danger'],
  ['column-replaced', 'danger'],
  ['not-null-added', 'danger'],
  ['type-changed-unknown', 'danger'],
  ['table-renamed', 'warning'],
  ['table-moved', 'warning'],
  ['column-renamed', 'warning'],
  ['identity-added', 'note'],
  ['identity-removed', 'note'],
  ['generated-added', 'note'],
  ['generated-removed', 'note'],
  ['default-removed', 'note'],
  ['partition-detached', 'warning'],
  ['partition-attached', 'warning'],
  ['partition-bound-changed', 'warning'],
  ['constraint-added', 'warning'],
  ['constraint-added-on-new-columns', 'note'],
  ['constraint-added-not-valid', 'note'],
  ['constraint-validated', 'warning'],
  ['constraint-not-valid', 'note'],
  ['constraint-deferral-changed', 'note'],
  ['constraint-removed', 'warning'],
  ['unique-index-added', 'warning'],
  ['index-added', 'note'],
  ['index-invalid', 'warning'],
  ['unique-index-removed', 'warning'],
  ['index-removed', 'note']
]);

/**
 * The severity of a code that has one whatever its facts.
 *
 * @param code - The finding's code.
 * @returns Its severity; `note` for a code the table lacks, which a type change's own rule
 *   replaces.
 */
export function severityOf(code: FindingCode): FindingSeverity {
  return SEVERITY.get(code) ?? 'note';
}

/**
 * The severity of a `constraint-replaced` or `index-replaced` finding: the migration can fail on
 * a row when the new rule is enforced on the rows already there (a constraint that is validated,
 * an index that is unique), and a rule the database enforced before and no longer does is lost,
 * so a rule enforced before or after warns; else it is worth a look.
 *
 * @param enforced - Whether a rule is enforced before or after: the new constraint validated, or
 *   the old or new index unique.
 * @returns `warning` when it is enforced, else `note`.
 */
export function replacedSeverity(enforced: boolean): FindingSeverity {
  return enforced ? 'warning' : 'note';
}
