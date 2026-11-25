// The findings of the constraint changes of tables kept in both snapshots: a constraint added,
// removed, validated, made NOT VALID, changed in when it is checked, made again as the same rule,
// replaced by another rule, or a check PostgreSQL re-wrote for its column's new type

import type {
  Change,
  ConstraintAdded,
  ConstraintChanged,
  ConstraintField,
  ConstraintMadeAgain,
  ConstraintRemoved,
  ConstraintRenamed,
  TableName
} from '../diff/types.ts';
import { isOnlyNewColumns } from './new-columns.ts';
import { madeAgainSeverity, replacedSeverity, severityOf } from './severity.ts';
import type { ConstraintFinding, ConstraintFindingCode, FindingFacts } from './types.ts';

// The fields of a constraint whose change is a new rule: the rows already there may break it. The
// others are flags (`deferrable`, `deferred`, `enforced`, `validated`), told by what they do
const RULE_FIELDS = new Set<ConstraintField>([
  'columns',
  'references',
  'onUpdate',
  'onDelete',
  'match',
  'check',
  'definition'
]);

// A finding about a constraint, with the severity its code has unless one is given
function constraintFinding(
  code: ConstraintFindingCode,
  table: TableName,
  constraint: string,
  change: Change,
  facts: FindingFacts,
  severity = severityOf(code)
): ConstraintFinding {
  return { code, severity, table, constraint, changes: [change], facts };
}

// The finding of a constraint added: a note for one added NOT VALID, and none for a NOT VALID
// foreign key over columns the diff adds with nothing to fill them (every row holds NULL there,
// and NULL passes it); for a validated foreign key or unique constraint over only such columns a
// note, as the rows pass but PostgreSQL still scans the table or builds the index; else a warning
// that it can fail on the rows and lock the table
function addedFindings(change: ConstraintAdded, unfilled: Set<string>): ConstraintFinding[] {
  const { table, constraint } = change;
  const { kind, definition, references } = constraint;

  // 1. The facts of a validated constraint: its kind and definition, and the table a foreign key
  // points at
  const facts = {
    kind,
    definition,
    referencesNamespace: references?.namespace ?? null,
    referencesName: references?.name ?? null
  };

  // 2. Over only new unfilled columns: every row holds NULL there, which a foreign key and a
  // unique key pass. The exemption assumes the migration does not fill the column before adding
  // the key, which the diff cannot see (as of 2026-11-13)
  // A key that counts NULLs as equal fails on the rows all the same. The snapshot does not hold
  // NULLS NOT DISTINCT for a constraint, so it is read from the printed definition: a wrong match
  // (a column named like those words) only gives a finding that was not needed
  const nullsEqual = definition.includes('NULLS NOT DISTINCT');
  const keyed = kind === 'foreign-key' || (kind === 'unique' && !nullsEqual);
  if (keyed && isOnlyNewColumns(unfilled, table, constraint.columns)) {
    if (!constraint.validated) return [];
    return [
      constraintFinding('constraint-added-on-new-columns', table, constraint.name, change, facts)
    ];
  }

  // 3. NOT VALID: the rows already there are not checked. TODO(postgres-18-kinds): a constraint
  // added NOT ENFORCED has `validated: false` and is told here as NOT VALID; commit 5 gives it
  // codes of its own
  if (!constraint.validated) {
    const notValidFacts = { kind, definition };
    return [
      constraintFinding('constraint-added-not-valid', table, constraint.name, change, notValidFacts)
    ];
  }

  // 4. Validated: the rows are checked
  return [constraintFinding('constraint-added', table, constraint.name, change, facts)];
}

// The finding of a constraint removed: the database no longer enforces it
function removedFinding(change: ConstraintRemoved): ConstraintFinding {
  const { kind, definition, name } = change.constraint;
  const facts = { kind, definition };
  return constraintFinding('constraint-removed', change.table, name, change, facts);
}

// The finding of a constraint made again as the same rule. Under two names it was dropped and
// added, so PostgreSQL checked a foreign key's or a check's rows again or built a key's index
// again, and the table waited: a warning. Under one name PostgreSQL may have made it again by
// itself, with no wait (a column set to the type it has), which the snapshots cannot tell: a note
// (`madeAgainSeverity`). None for one that is NOT VALID, which checks no row. The facts hold the
// earlier and the later name
function madeAgainFindings(change: ConstraintMadeAgain): ConstraintFinding[] {
  const { table, before, after } = change;
  const { kind, references } = after;
  // A foreign key or a check that is NOT VALID checks no row; a key or exclusion builds its index
  const checksRows = kind === 'foreign-key' || kind === 'check';
  if (checksRows && !after.validated) return [];
  const facts = {
    kind,
    beforeName: before.name,
    afterName: after.name,
    referencesNamespace: references?.namespace ?? null,
    referencesName: references?.name ?? null
  };
  // The severity from whether the name changed
  const severity = madeAgainSeverity(before.name !== after.name);
  return [constraintFinding('constraint-made-again', table, after.name, change, facts, severity)];
}

// The findings of a constraint changed: one note for a check PostgreSQL re-wrote for its column's
// new type (marked `retyped`), else a new rule, else its validity told by how it moved, and beside
// it a note when `deferrable` or `deferred` moved
function changedFindings(change: ConstraintChanged): ConstraintFinding[] {
  const { table, before, after, fields } = change;
  const { kind, name, definition } = after;

  // A check PostgreSQL re-wrote for its column's new type: one note with both forms, as the diff
  // cannot tell whether the migration also edited it
  if (change.retyped === true) {
    const facts = { kind, before: before.definition, after: definition };
    return [constraintFinding('constraint-retyped', table, name, change, facts)];
  }

  // A new rule: the severity depends on whether it is checked against the rows already there
  if (fields.some((field) => RULE_FIELDS.has(field))) {
    const facts = {
      kind,
      before: before.definition,
      after: definition,
      validated: after.validated,
      fields: fields.join(',')
    };
    // TODO(postgres-18-kinds): a constraint replaced NOT ENFORCED has `validated: false` and takes
    // the severity of a NOT VALID one; commit 5 gives it codes of its own
    const severity = replacedSeverity(after.validated);
    return [constraintFinding('constraint-replaced', table, name, change, facts, severity)];
  }

  // Only flags: validity first, then when it is checked. A move into or out of NOT ENFORCED is
  // the field `enforced` alone (never `validated` too) and still moves `validated`, which this
  // told before the diff named it, so it is told as before. TODO(postgres-18-kinds): some moves
  // are told as NOT VALID or validated, and a move between NOT VALID and NOT ENFORCED is told not
  // at all, which is imprecise; the card's later commits give them codes of their own
  const found: ConstraintFinding[] = [];
  const validityMoved =
    fields.includes('validated') ||
    (fields.includes('enforced') && before.validated !== after.validated);
  if (validityMoved) {
    const code = after.validated ? 'constraint-validated' : 'constraint-not-valid';
    found.push(constraintFinding(code, table, name, change, { kind, definition }));
  }
  if (fields.includes('deferrable') || fields.includes('deferred')) {
    // The flags before and after, for the sentence to tell which way the check moved
    const facts = {
      kind,
      before: before.definition,
      after: definition,
      deferrableBefore: before.deferrable,
      deferrableAfter: after.deferrable,
      deferredBefore: before.deferred,
      deferredAfter: after.deferred
    };
    found.push(constraintFinding('constraint-deferral-changed', table, name, change, facts));
  }
  return found;
}

/**
 * The findings of one constraint change.
 *
 * @param change - The change: a constraint added, removed, renamed, made again or changed.
 * @param unfilled - The columns the diff adds with nothing to fill them, from
 *   `newUnfilledColumns`.
 * @returns The findings of the change; empty when it is none (a rename, a NOT VALID foreign key
 *   or check made again, a NOT VALID foreign key over only new unfilled columns, or a flag the
 *   rules do not tell). A change that moves both `validated` and `deferrable` or `deferred` has
 *   two.
 */
export function constraintFindingsOf(
  change:
    | ConstraintAdded
    | ConstraintRemoved
    | ConstraintRenamed
    | ConstraintMadeAgain
    | ConstraintChanged,
  unfilled: Set<string>
): ConstraintFinding[] {
  switch (change.type) {
    case 'constraint-added':
      return addedFindings(change, unfilled);
    case 'constraint-removed':
      return [removedFinding(change)];
    case 'constraint-renamed':
      // A rename in place is in the list of changes only: it takes no lock worth a finding
      return [];
    case 'constraint-made-again':
      return madeAgainFindings(change);
    case 'constraint-changed':
      return changedFindings(change);
  }
}
