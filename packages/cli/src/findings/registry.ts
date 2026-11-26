// The table of every finding code: what it is about, its severity and whether it can be a danger,
// the one place a code is declared (as of 2026-11-23)

import type { FindingRow } from './types.ts';

/**
 * Every finding code, once, in the order the findings page (`manual/cli/findings.md`) tells them,
 * each with what it is about (`about`), its severity (`severity`) and whether it can ever be a
 * danger (`danger`). The types of `types.ts` (`FindingCode`, its groups, `DangerCode`) are read
 * from this table, so a code is added here and nowhere else by hand.
 *
 * A `severity` is `danger`, `warning` or `note` for a code that has that whatever its facts, and
 * `depends` for a code whose severity comes from the facts beside it, which `severity.ts` holds
 * as functions, the table saying only that they decide:
 *
 * | Code                                          | Decided by                                             |
 * | --------------------------------------------- | ------------------------------------------------------ |
 * | `type-changed`                                | `typeChangedSeverity`: what PostgreSQL does; for a     |
 * |                                               | virtual column `virtualTypeChangedSeverity`: whether a |
 * |                                               | read can fail                                          |
 * | `column-dropped`                              | `droppedSeverity`: whether the column was virtual      |
 * | `column-replaced`                             | `replacedColumnSeverity`: whether it was virtual, and  |
 * |                                               | the new column the same                                |
 * | `generated-changed`                           | `generatedChangedSeverity`: whether it is NOT NULL     |
 * | `constraint-replaced`, `index-replaced`       | `replacedSeverity`: whether a rule is enforced         |
 * | `constraint-made-again`                       | `madeAgainSeverity`: whether the name changed          |
 *
 * A `danger` of `true` is a code that is a danger, or can be: the only codes a file of accepted
 * dangers can name (`acceptance/constants.ts` holds the keys of each). No constraint, index or
 * partition change is a danger (as of 2026-11-13): a `warning` can fail on the rows a table
 * holds, make a busy table wait, or take away a rule the database enforced; a `note` is worth a
 * look and no risk to a deploy. A table dropped, a column that stores data dropped or replaced
 * (a virtual column stores none: it is a warning or a note, as of 2026-11-26), a NOT NULL added,
 * a type change of an unknown risk and an enum label removed lose data or fail on a row; a
 * rename (of a table, a column, an enum type or a label) or a move to another schema leaves code
 * that still runs reading the old name; the rest changes behaviour without a risk to the data. A
 * check PostgreSQL re-wrote for its column's new type is a note whether validated or not
 * (`constraint-retyped`, as of 2026-11-14).
 */
export const FINDINGS = {
  'table-dropped': { about: 'table', severity: 'danger', danger: true },
  'column-dropped': { about: 'table', severity: 'depends', danger: true },
  'column-replaced': { about: 'table', severity: 'depends', danger: true },
  'not-null-added': { about: 'table', severity: 'danger', danger: true },
  'not-null-added-not-valid': { about: 'table', severity: 'note', danger: false },
  'not-null-validated': { about: 'table', severity: 'warning', danger: false },
  'type-changed': { about: 'table', severity: 'depends', danger: true },
  'type-changed-unknown': { about: 'table', severity: 'danger', danger: true },
  'table-renamed': { about: 'table', severity: 'warning', danger: false },
  'table-moved': { about: 'table', severity: 'warning', danger: false },
  'column-renamed': { about: 'table', severity: 'warning', danger: false },
  'identity-added': { about: 'table', severity: 'note', danger: false },
  'identity-removed': { about: 'table', severity: 'note', danger: false },
  'generated-added': { about: 'table', severity: 'note', danger: false },
  'generated-removed': { about: 'table', severity: 'note', danger: false },
  'generated-changed': { about: 'table', severity: 'depends', danger: false },
  'default-removed': { about: 'table', severity: 'note', danger: false },
  'partition-detached': { about: 'table', severity: 'warning', danger: false },
  'partition-attached': { about: 'table', severity: 'warning', danger: false },
  'partition-bound-changed': { about: 'table', severity: 'warning', danger: false },
  'enum-renamed': { about: 'enum', severity: 'warning', danger: false },
  'enum-moved': { about: 'enum', severity: 'warning', danger: false },
  'enum-label-removed': { about: 'enum', severity: 'danger', danger: true },
  'enum-label-renamed': { about: 'enum', severity: 'warning', danger: false },
  'enum-labels-reordered': { about: 'enum', severity: 'note', danger: false },
  'constraint-added': { about: 'constraint', severity: 'warning', danger: false },
  'constraint-added-on-new-columns': { about: 'constraint', severity: 'note', danger: false },
  'constraint-added-not-valid': { about: 'constraint', severity: 'note', danger: false },
  'constraint-added-not-enforced': { about: 'constraint', severity: 'note', danger: false },
  'constraint-validated': { about: 'constraint', severity: 'warning', danger: false },
  'constraint-enforced': { about: 'constraint', severity: 'warning', danger: false },
  'constraint-not-valid': { about: 'constraint', severity: 'note', danger: false },
  'constraint-not-enforced': { about: 'constraint', severity: 'note', danger: false },
  'constraint-replaced': { about: 'constraint', severity: 'depends', danger: false },
  'constraint-retyped': { about: 'constraint', severity: 'note', danger: false },
  'constraint-deferral-changed': { about: 'constraint', severity: 'note', danger: false },
  'constraint-made-again': { about: 'constraint', severity: 'depends', danger: false },
  'constraint-removed': { about: 'constraint', severity: 'warning', danger: false },
  'unique-index-added': { about: 'index', severity: 'warning', danger: false },
  'index-added': { about: 'index', severity: 'note', danger: false },
  'index-invalid': { about: 'index', severity: 'warning', danger: false },
  'unique-index-removed': { about: 'index', severity: 'warning', danger: false },
  'index-removed': { about: 'index', severity: 'note', danger: false },
  'index-replaced': { about: 'index', severity: 'depends', danger: false }
} as const satisfies Record<string, FindingRow>;
