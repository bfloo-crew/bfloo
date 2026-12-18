// The findings of the constraint changes of tables kept in both snapshots: a constraint added,
// removed, validated, made NOT VALID, made NOT ENFORCED or enforced again, changed in when it is
// checked, made again as the same rule, replaced by another rule, or a check PostgreSQL re-wrote
// for its column's new type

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

// A constraint as the diff holds it, whole, in either snapshot
type SnapshotConstraint = ConstraintAdded['constraint'];

/**
 * Tells whether a key the later snapshot holds counts NULLs as equal (`NULLS NOT DISTINCT`), by
 * its table's later name and its own name, as the snapshot holds it on the index behind the key
 * (`BackingIndexTrees.nullsNotDistinct`, as of 2026-12-11): the constraint's own row does not.
 */
export type NullsEqual = (table: TableName, constraint: string) => boolean;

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

// The three states a constraint is in (PostgreSQL 18; before it, always `valid` or `not-valid`):
// enforced and valid, enforced and NOT VALID (new rows are checked, the rows already there are
// not), and NOT ENFORCED (no row is checked, and it is never validated)
type ConstraintState = 'valid' | 'not-valid' | 'not-enforced';

// What a constraint change says by the state it leaves (the row) and the state it ends in (the
// column), the one table of the six moves: a constraint made NOT ENFORCED is a note whichever
// state it leaves; enforced again and valid is the warning, as every row is checked; into NOT
// VALID, from valid or from NOT ENFORCED (dropped and added again NOT VALID, whose words say new
// rows are checked again), and out of it into valid, are the codes they had before NOT ENFORCED
// existed. A cell of the same state twice is `null`: no move
const STATE_MOVES: Record<
  ConstraintState,
  Record<ConstraintState, ConstraintFindingCode | null>
> = {
  valid: {
    valid: null,
    'not-valid': 'constraint-not-valid',
    'not-enforced': 'constraint-not-enforced'
  },
  'not-valid': {
    valid: 'constraint-validated',
    'not-valid': null,
    'not-enforced': 'constraint-not-enforced'
  },
  'not-enforced': {
    valid: 'constraint-enforced',
    'not-valid': 'constraint-not-valid',
    'not-enforced': null
  }
};

// The state a constraint is in, from the two flags
function stateOf(constraint: Pick<SnapshotConstraint, 'enforced' | 'validated'>): ConstraintState {
  if (!constraint.enforced) return 'not-enforced';
  return constraint.validated ? 'valid' : 'not-valid';
}

// A finding about a constraint, with the severity its code has unless one is given
function constraintFinding(
  code: ConstraintFindingCode,
  table: TableName,
  constraint: string,
  change: Change,
  facts: FindingFacts,
  severity = severityOf(code)
): ConstraintFinding {
  return { code, severity, table, constraint, changes: [change], facts, partitions: [] };
}

// The facts of a constraint's move between states: its kind and definition, and for the two codes
// that name the locks of a foreign key (`constraint-not-enforced`, `constraint-enforced`) the
// table it points at, and for `constraint-not-valid` whether it was NOT ENFORCED, whose words
// differ (new rows are checked again)
function stateMoveFacts(
  code: ConstraintFindingCode,
  before: SnapshotConstraint,
  after: SnapshotConstraint
): FindingFacts {
  const { kind, definition, references } = after;
  if (code === 'constraint-not-valid') {
    return { kind, definition, wasNotEnforced: !before.enforced };
  }
  if (code === 'constraint-not-enforced' || code === 'constraint-enforced') {
    return {
      kind,
      definition,
      referencesNamespace: references?.namespace ?? null,
      referencesName: references?.name ?? null
    };
  }
  return { kind, definition };
}

// The finding of a constraint added: a note for one added NOT ENFORCED or NOT VALID, and none for a
// NOT VALID foreign key over columns the diff adds with nothing to fill them (every row holds NULL
// there, and NULL passes it); for a validated foreign key or unique constraint over only such
// columns a note, as the rows pass but PostgreSQL still scans the table or builds the index; else
// a warning that it can fail on the rows and lock the table
function addedFindings(
  change: ConstraintAdded,
  unfilled: Set<string>,
  nullsEqual: NullsEqual
): ConstraintFinding[] {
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
  // The facts of a constraint that checks no row already there: its kind and definition
  const stateFacts = { kind, definition };

  // 2. Over only new unfilled columns: every row holds NULL there, which a foreign key and a
  // unique key pass. The exemption assumes the migration does not fill the column before adding
  // the key, which the diff cannot see (as of 2026-11-13)
  // A key that counts NULLs as equal fails on the rows all the same, as the index behind it says
  // (`nullsEqual`), never its printed definition, which a column's name can read like.
  // A NOT ENFORCED one is not exempt, though a NOT VALID one is: the exemption holds because the
  // rows already there pass, and a NOT VALID key still checks every new row. A NOT ENFORCED key
  // checks none, new rows included, so its note tells a gap the new columns do not close
  const keyed =
    kind === 'foreign-key' || (kind === 'unique' && !nullsEqual(table, constraint.name));
  if (constraint.enforced && keyed && isOnlyNewColumns(unfilled, table, constraint.columns)) {
    if (!constraint.validated) return [];
    return [
      constraintFinding('constraint-added-on-new-columns', table, constraint.name, change, facts)
    ];
  }

  // 3. NOT ENFORCED: no row is checked, new or old
  if (!constraint.enforced) {
    return [
      constraintFinding('constraint-added-not-enforced', table, constraint.name, change, stateFacts)
    ];
  }

  // 4. NOT VALID: the rows already there are not checked
  if (!constraint.validated) {
    return [
      constraintFinding('constraint-added-not-valid', table, constraint.name, change, stateFacts)
    ];
  }

  // 5. Validated: the rows are checked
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
// (`madeAgainSeverity`). None for one that is NOT VALID or NOT ENFORCED, which checks no row
// already there: a made-again change keeps its state (`sameMadeAgain`), so what it is after, it
// was before, and the state table (`STATE_MOVES`) tells a move between states. The facts hold the
// earlier and the later name
function madeAgainFindings(change: ConstraintMadeAgain): ConstraintFinding[] {
  const { table, before, after } = change;
  const { kind, references } = after;
  // A foreign key or a check that is NOT VALID or NOT ENFORCED (never validated) checks no row; a
  // key or exclusion builds its index
  const checksRows = kind === 'foreign-key' || kind === 'check';
  if (checksRows && stateOf(after) !== 'valid') return [];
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
// new type (marked `retyped`), else a new rule, else its state told by how it moved (`STATE_MOVES`:
// validated, NOT VALID, NOT ENFORCED, enforced again), and beside it a note when `deferrable` or
// `deferred` moved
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
      enforced: after.enforced,
      fields: fields.join(',')
    };
    // A rule replaced by one that is NOT ENFORCED (never validated) is a note, as one replaced by
    // a NOT VALID one is: no row can fail it, so it is no warning, and a note is the lowest. The
    // words say that no row at all is checked (`enforced`)
    const severity = replacedSeverity(after.validated);
    return [constraintFinding('constraint-replaced', table, name, change, facts, severity)];
  }

  // Only flags: the state first, then when it is checked. The state is read from the two sides,
  // never from `fields`, as a move into or out of NOT ENFORCED is `enforced` alone and one between
  // the enforced states `validated` alone
  const found: ConstraintFinding[] = [];
  const code = STATE_MOVES[stateOf(before)][stateOf(after)];
  if (code !== null) {
    const facts = stateMoveFacts(code, before, after);
    found.push(constraintFinding(code, table, name, change, facts));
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
 * @param nullsEqual - Whether a key the later snapshot holds counts NULLs as equal, which keeps a
 *   unique key over only new unfilled columns a finding.
 * @returns The findings of the change; empty when it is none (a rename, a NOT VALID or NOT
 *   ENFORCED foreign key or check made again, a NOT VALID foreign key over only new unfilled
 *   columns, or a flag the rules do not tell). A change that moves both the constraint's state
 *   (`validated` or `enforced`) and `deferrable` or `deferred` has two.
 */
export function constraintFindingsOf(
  change:
    | ConstraintAdded
    | ConstraintRemoved
    | ConstraintRenamed
    | ConstraintMadeAgain
    | ConstraintChanged,
  unfilled: Set<string>,
  nullsEqual: NullsEqual
): ConstraintFinding[] {
  switch (change.type) {
    case 'constraint-added':
      return addedFindings(change, unfilled, nullsEqual);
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
