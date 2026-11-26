// The severity of a finding code, read from the table of every code (`registry.ts`), and the rules
// of the codes whose severity depends on a fact beside it

import { FINDINGS } from './registry.ts';
import type { FindingCode, FindingSeverity } from './types.ts';

/**
 * Whether a text is a finding code, whatever else it is: a key of the table of `registry.ts`, and
 * not one every object has (`constructor`, `__proto__`).
 *
 * @param text - Any text.
 * @returns `true` for a code.
 */
export function isFindingCode(text: string): text is FindingCode {
  return Object.hasOwn(FINDINGS, text);
}

/**
 * The severity of a code that has one whatever its facts.
 *
 * @param code - The finding's code.
 * @returns Its severity from the table; `note` for a code whose severity depends on the facts
 *   (`depends` in the table), which that code's own rule replaces (`typeChangedSeverity`,
 *   `virtualTypeChangedSeverity`, `droppedSeverity`, `replacedColumnSeverity`,
 *   `generatedChangedSeverity`, `replacedSeverity`, `madeAgainSeverity`).
 */
export function severityOf(code: FindingCode): FindingSeverity {
  const { severity } = FINDINGS[code];
  return severity === 'depends' ? 'note' : severity;
}

/**
 * What a code a person wrote is, for a file that names the codes of the findings it is about. A
 * code that is never a danger says so, so a person who names one is told why it can't be accepted.
 *
 * @param name - A code, as written.
 * @returns `danger` for a code of a danger, whatever the facts (`type-changed`, which is a danger
 * or not by what PostgreSQL does, is one, and so are `column-dropped` and `column-replaced`, which
 * are a warning or a note for a virtual column); `warning` or `note` for a code that is always
 * that;
 * `warning or note` for a code whose severity depends on the facts and is never a danger;
 * `undefined` for text that is no finding's code.
 */
export function severityNamed(name: string): FindingSeverity | 'warning or note' | undefined {
  // 1. Text that is no code of the table
  if (!isFindingCode(name)) {
    return undefined;
  }

  // 2. A code with a severity of its own: told by the table's row, a code whose severity depends
  // on the facts as a danger when it can be one, else as a warning or a note
  const { severity, danger } = FINDINGS[name];
  if (severity === 'depends') {
    return danger ? 'danger' : 'warning or note';
  }
  return severity;
}

/**
 * The severity of a `type-changed` finding, by what PostgreSQL does with the change: it can lose
 * data, rewrites the table, or does neither. A change PostgreSQL's behaviour is unknown for is a
 * `type-changed-unknown` finding instead, a danger of its own.
 *
 * @param rewrites - Whether the change rewrites the table.
 * @param canLoseData - Whether the change can fail on a row or lose data.
 * @returns `danger` when it can lose data, else `warning` when it rewrites the table, else `note`.
 */
export function typeChangedSeverity(rewrites: boolean, canLoseData: boolean): FindingSeverity {
  if (canLoseData) {
    return 'danger';
  }
  return rewrites ? 'warning' : 'note';
}

/**
 * The severity of a `type-changed` finding about a virtual generated column (PostgreSQL 18): it
 * stores nothing, so the change rewrites nothing and loses nothing, and the migration never fails
 * on a row. Only a later read can fail, where the expression computes a value the new type cannot
 * hold (SQLSTATE 22003), which the change itself does not check (as of 2026-11-26).
 *
 * @param readsCanFail - Whether a read of the column can fail after the change: the cast can lose
 *   data, or bfloo does not know whether it can.
 * @returns `warning` when a read can fail, else `note`.
 */
export function virtualTypeChangedSeverity(readsCanFail: boolean): FindingSeverity {
  return readsCanFail ? 'warning' : 'note';
}

/**
 * The severity of a `column-dropped` finding: a column that stores data loses it, which is a
 * danger; a virtual column stores none, so only code that still reads it fails.
 *
 * @param virtual - Whether the column dropped was a virtual generated column.
 * @returns `warning` for a virtual column, else `danger`.
 */
export function droppedSeverity(virtual: boolean): FindingSeverity {
  return virtual ? 'warning' : 'danger';
}

/**
 * The severity of a `column-replaced` finding: a column that stored data loses it, which is a
 * danger; a virtual column stored none, so it is a note when the new column is the same (a
 * virtual column of the same type and expression) and a warning when a read of it gives something
 * else.
 *
 * @param virtual - Whether the column dropped was a virtual generated column.
 * @param same - Whether the new column is virtual with the same type and the same expression.
 * @returns `danger` when the dropped column stored data, else `note` when `same`, else `warning`.
 */
export function replacedColumnSeverity(virtual: boolean, same: boolean): FindingSeverity {
  if (!virtual) return 'danger';
  return same ? 'note' : 'warning';
}

/**
 * The severity of a `generated-changed` finding, a virtual column whose expression changed:
 * nothing is rewritten, but a column that is NOT NULL has PostgreSQL check every row against the
 * new expression, and the migration fails if one computes NULL.
 *
 * @param notNull - Whether the column is NOT NULL after the change.
 * @returns `warning` when it is NOT NULL, else `note`.
 */
export function generatedChangedSeverity(notNull: boolean): FindingSeverity {
  return notNull ? 'warning' : 'note';
}

/**
 * The severity of a `constraint-replaced` or `index-replaced` finding: the migration can fail on
 * a row when the new rule is enforced on the rows already there (a constraint that is validated,
 * an index that is unique), and a rule the database enforced before and no longer does is lost,
 * so a rule enforced before or after warns; else it is worth a look.
 *
 * @param enforced - Whether a rule is enforced before or after: the new constraint validated (one
 *   that is NOT VALID or NOT ENFORCED is not, and checks no row already there), or the old or new
 *   index unique.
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
