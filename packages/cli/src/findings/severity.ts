// The severity of every finding code, in one table, and the few that depend on a fact beside it

import type { FindingCode, FindingSeverity } from './types.ts';

// The severity of each code that has one whatever its facts: a type change's depends on what
// PostgreSQL does, so `type-changed` is not here, a constraint or index replaced depends on
// whether a rule is enforced before or after (`replacedSeverity`), and a constraint made again on
// whether its name changed (`madeAgainSeverity`); a check PostgreSQL re-wrote for its column's new
// type is a note whether validated or not (`constraint-retyped`, as of 2026-11-14). A table or
// column dropped, a column replaced, a NOT NULL added and an enum label removed lose data or fail
// on a row; a rename (of a table, a column, an enum type or a label) or a move to another schema
// leaves code that still runs reading the old name; the rest changes behaviour without a risk to
// the data. No constraint, index or partition change is a danger (as of 2026-11-13): a `warning`
// can fail on the rows a table holds, make a busy table wait, or take away a rule the database
// enforced; a `note` is worth a look and no risk to a deploy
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
  ['constraint-retyped', 'note'],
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

// The codes whose severity depends on the facts and is never a danger: a constraint or an index
// replaced, and a constraint made again (`replacedSeverity`, `madeAgainSeverity`), each a warning
// or a note (as of 2026-11-23)
const WARNING_OR_NOTE = new Set(['constraint-replaced', 'index-replaced', 'constraint-made-again']);

/**
 * What a code a person wrote is, for a file that names the codes of the findings it is about. A
 * code that is never a danger says so, so a person who names one is told why it can't be accepted.
 *
 * @param name - A code, as written.
 * @returns `danger` for a code of a danger, whatever the facts (`type-changed`, which is a danger
 * or not by what PostgreSQL does, is one); `warning` or `note` for a code that is always that;
 * `warning or note` for a code whose severity depends on the facts and is never a danger;
 * `undefined` for text that is no finding's code.
 */
export function severityNamed(name: string): FindingSeverity | 'warning or note' | undefined {
  // 1. A code with a severity of its own, a type change's apart, as its severity depends on facts
  if (name === 'type-changed') {
    return 'danger';
  }
  if (WARNING_OR_NOTE.has(name)) {
    return 'warning or note';
  }

  // 2. Any other code in the table; text that isn't a key of it is no code
  return [...SEVERITY].find(([code]) => code === name)?.[1];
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

/**
 * The severity of a `constraint-made-again` finding. Under two names the migration surely dropped
 * and added the constraint, so PostgreSQL checked its rows again or built its index again and the
 * table waited. Under one name the snapshots cannot tell that from PostgreSQL making the
 * constraint again by itself when a column it covers is set to the type it has, which waits for
 * nothing (as of 2026-11-13), so only what may be is told.
 *
 * @param renamed - Whether the constraint's name after differs from its name before.
 * @returns `warning` when the names differ, else `note`.
 */
export function madeAgainSeverity(renamed: boolean): FindingSeverity {
  return renamed ? 'warning' : 'note';
}
