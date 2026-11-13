// The findings of the constraint changes of tables kept in both snapshots: a constraint added,
// removed, renamed, validated, made NOT VALID, or replaced by another rule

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

// The finding of a constraint added: none for a foreign key or unique constraint over columns the
// diff adds with nothing to fill them (every row holds NULL there, and NULL passes both), a note
// for one added NOT VALID, else a warning that it can fail on the rows and lock the table
function addedFindings(change: ConstraintAdded, unfilled: Set<string>): ConstraintFinding[] {
  const { table, constraint } = change;
  const { kind, definition, references } = constraint;

  // 1. The exemption; a unique key that counts NULLs as equal fails on the rows all the same. It
  // assumes the migration does not fill the column before adding the key, which the diff cannot
  // see (as of 2026-11-13)
  const nullsEqual = definition.includes('NULLS NOT DISTINCT');
  const keyed = kind === 'foreign-key' || (kind === 'unique' && !nullsEqual);
  if (keyed && isOnlyNewColumns(unfilled, table, constraint.columns)) return [];

  // 2. NOT VALID: the rows already there are not checked
  if (!constraint.validated) {
    const facts = { kind, definition };
    return [constraintFinding('constraint-added-not-valid', table, constraint.name, change, facts)];
  }

  // 3. Validated: the rows are checked, and the reference is a fact of a foreign key
  const facts = {
    kind,
    definition,
    referencesNamespace: references?.namespace ?? null,
    referencesName: references?.name ?? null
  };
  return [constraintFinding('constraint-added', table, constraint.name, change, facts)];
}

// The finding of a constraint removed: the database no longer enforces it
function removedFinding(change: ConstraintRemoved): ConstraintFinding {
  const { kind, definition, name } = change.constraint;
  const facts = { kind, definition };
  return constraintFinding('constraint-removed', change.table, name, change, facts);
}

// The findings of a constraint changed: a new rule, else its validity told by how it moved; a
// change of `deferrable` or `deferred` alone is none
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

  // Only flags: validity is the one that matters
  if (!fields.includes('validated')) return [];
  const code = after.validated ? 'constraint-validated' : 'constraint-not-valid';
  return [constraintFinding(code, table, name, change, { kind, definition })];
}

/**
 * The findings of one constraint change.
 *
 * @param change - The change: a constraint added, removed, renamed or changed.
 * @param unfilled - The columns the diff adds with nothing to fill them, from
 *   `newUnfilledColumns`.
 * @returns The finding of the change as a one-item list; empty when the change is none (only
 *   deferrable/deferred moved, or a foreign/unique key over only new unfilled columns).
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
    case 'constraint-renamed': {
      const facts = { before: change.before, after: change.after };
      return [constraintFinding('constraint-renamed', change.table, change.after, change, facts)];
    }
    case 'constraint-changed':
      return changedFindings(change);
  }
}
