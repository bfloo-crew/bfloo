// The findings of the constraint changes of tables kept in both snapshots: a constraint added,
// removed, validated, made NOT VALID, changed in when it is checked, or replaced by another rule

import type {
  Change,
  ConstraintAdded,
  ConstraintChanged,
  ConstraintField,
  ConstraintRemoved,
  ConstraintRenamed,
  TableName
} from '../diff/types.ts';
import { isOnlyNewColumns } from './new-columns.ts';
import { replacedSeverity, severityOf } from './severity.ts';
import type { ConstraintFinding, ConstraintFindingCode, FindingFacts } from './types.ts';

// The fields of a constraint whose change is a new rule: the rows already there may break it. The
// others are flags (`deferrable`, `deferred`, `validated`), told by what they do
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

  // 3. NOT VALID: the rows already there are not checked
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

// The findings of a constraint changed: a new rule, else its validity told by how it moved, and
// beside it a note when `deferrable` or `deferred` moved
function changedFindings(change: ConstraintChanged): ConstraintFinding[] {
  const { table, before, after, fields } = change;
  const { kind, name, definition } = after;

  // A new rule: the severity depends on whether it is checked against the rows already there
  if (fields.some((field) => RULE_FIELDS.has(field))) {
    const facts = {
      kind,
      before: before.definition,
      after: definition,
      validated: after.validated,
      fields: fields.join(',')
    };
    const severity = replacedSeverity(after.validated);
    return [constraintFinding('constraint-replaced', table, name, change, facts, severity)];
  }

  // Only flags: validity first, then when it is checked
  const found: ConstraintFinding[] = [];
  if (fields.includes('validated')) {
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
 * @param change - The change: a constraint added, removed, renamed or changed.
 * @param unfilled - The columns the diff adds with nothing to fill them, from
 *   `newUnfilledColumns`.
 * @returns The findings of the change; empty when it is none (a rename, a NOT VALID foreign key
 *   over only new unfilled columns, or a flag the rules do not tell). A change that moves both
 *   `validated` and `deferrable` or `deferred` has two.
 */
export function constraintFindingsOf(
  change: ConstraintAdded | ConstraintRemoved | ConstraintRenamed | ConstraintChanged,
  unfilled: Set<string>
): ConstraintFinding[] {
  switch (change.type) {
    case 'constraint-added':
      return addedFindings(change, unfilled);
    case 'constraint-removed':
      return [removedFinding(change)];
    case 'constraint-renamed':
      // A rename is in the list of changes only: a model rename renames the keys, whose names
      // nobody writes by hand (as of 2026-11-13)
      return [];
    case 'constraint-changed':
      return changedFindings(change);
  }
}
