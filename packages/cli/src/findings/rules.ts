// The findings of a diff: which of its changes lose data, can fail mid-deploy, or can break code
// that is still running

import type {
  Change,
  ColumnAdded,
  ColumnChanged,
  ColumnRemoved,
  EnumName,
  PartitionAttached,
  PartitionBoundChanged,
  PartitionDetached,
  TableName
} from '../diff/types.ts';
import { constraintFindingsOf } from './constraint-rules.ts';
import { droppedIn, isDroppedWith } from './dropped-with.ts';
import { indexFindingsOf } from './index-rules.ts';
import { newUnfilledColumns } from './new-columns.ts';
import { severityOf, typeChangedSeverity } from './severity.ts';
import { typeChangeFacts } from './type-changes.ts';
import type {
  EnumFinding,
  EnumFindingCode,
  Finding,
  FindingFacts,
  TableFinding,
  TableFindingCode
} from './types.ts';

// A finding about a table or column, with the severity its code has
function finding(
  code: TableFindingCode,
  table: TableName,
  column: string | null,
  changes: Change[],
  facts: FindingFacts = {}
): TableFinding {
  return { code, severity: severityOf(code), table, column, changes, facts };
}

// A finding about an enum type, with the severity its code has
function enumFinding(
  code: EnumFindingCode,
  enumType: EnumName,
  change: Change,
  facts: FindingFacts = {}
): EnumFinding {
  return { code, severity: severityOf(code), enumType, changes: [change], facts };
}

// The findings of a column's type change, by what PostgreSQL does with it: it can lose data
// (danger), rewrites the table (warning), or does neither (note); unknown is a danger
function typeFinding(change: ColumnChanged, before: string, after: string): TableFinding {
  const { rewrites, canLoseData } = typeChangeFacts(before, after);
  const facts = { before, after, rewrites, canLoseData };
  if (rewrites === null || canLoseData === null) {
    return finding('type-changed-unknown', change.table, change.column, [change], facts);
  }
  return {
    code: 'type-changed',
    severity: typeChangedSeverity(rewrites, canLoseData),
    table: change.table,
    column: change.column,
    changes: [change],
    facts
  };
}

// The findings of one changed column, one per field that is a risk, in the fields' order
function changedFindings(change: ColumnChanged): TableFinding[] {
  const { type, notNull, notNullValidated, default: fallback, identity, generated } = change.fields;
  const found: TableFinding[] = [];
  const at = (code: TableFindingCode, facts: FindingFacts = {}) =>
    finding(code, change.table, change.column, [change], facts);

  // 1. The type
  if (type !== undefined) found.push(typeFinding(change, type.before, type.after));

  // 2. NOT NULL added (removing it is no risk): one added NOT VALID (`change.notNullNotValid`)
  // checks no row already there, so it is a note of its own and never also the danger. A virtual
  // column counts as filled (its `generated` is read), so a virtual expression added or dropped
  // fires `generated-added` or `generated-removed`, which a stored one did already.
  // TODO(postgres-18-kinds): `generatedKind` is not told yet; the card's last commit does
  if (notNull?.after === true) {
    found.push(at(change.notNullNotValid === true ? 'not-null-added-not-valid' : 'not-null-added'));
  }

  // 3. A NOT NULL that was NOT VALID is validated (listed only while the column stays NOT NULL):
  // the migration fails on a row that holds NULL. The snapshots cannot tell VALIDATE CONSTRAINT
  // from SET NOT NULL. A validation taken away (true to false) comes only of drift or of two
  // databases, never of a migration, and gives no finding
  if (notNullValidated?.before === false && notNullValidated.after) {
    found.push(at('not-null-validated'));
  }

  // 4. A default taken away
  if (fallback !== undefined && fallback.after === null) {
    found.push(at('default-removed', { before: fallback.before }));
  }

  // 5. Identity and generation, added or removed
  if (identity !== undefined && identity.before === null) {
    found.push(at('identity-added', { kind: identity.after }));
  } else if (identity !== undefined && identity.after === null) {
    found.push(at('identity-removed', { kind: identity.before }));
  }
  if (generated !== undefined && generated.before === null) {
    found.push(at('generated-added', { expression: generated.after }));
  } else if (generated !== undefined && generated.after === null) {
    found.push(at('generated-removed', { expression: generated.before }));
  }
  return found;
}

// The findings of a column added: a NOT NULL one with nothing to fill it (no default, identity or
// expression, stored or virtual) fails on any table that has rows, unless it was added NOT VALID
// (PostgreSQL 18: `ADD CONSTRAINT … NOT NULL col NOT VALID`, which can be in the statement that
// adds the column), which checks no row already there and is a note of its own; any other is no
// risk of its own.
// TODO(postgres-18-kinds): a virtual column now counts as filled (its `generated` is read), so a
// virtual NOT NULL column added with no default no longer fires `not-null-added` (it did, wrongly,
// before 2026-11-25), and a virtual expression added or dropped fires `generated-added` or
// `generated-removed`, which a stored one did already; commit 6 gives virtual columns their own
// code
function addedFindings(change: ColumnAdded): TableFinding[] {
  const { notNull, notNullValidated, default: fallback, identity, generated, name } = change.column;
  const unfilled = notNull && fallback === null && identity === null && generated === null;
  if (!unfilled) return [];
  const code = notNullValidated ? 'not-null-added' : 'not-null-added-not-valid';
  return [finding(code, change.table, name, [change])];
}

// A column as one key across the diff: its table's later name and its own
function columnKey(table: TableName, column: string): string {
  return JSON.stringify([table.namespace, table.name, column]);
}

// The findings of one change; `added` holds the columns that replace a removed one of their name,
// and `unfilled` the columns added with nothing to fill them
function findingsOfChange(
  change: Change,
  added: Map<string, ColumnAdded>,
  unfilled: Set<string>
): Finding[] {
  switch (change.type) {
    case 'table-removed':
      return [finding('table-dropped', change.table, null, [change], { kind: change.tableKind })];
    case 'column-removed':
      return [droppedFinding(change, added.get(columnKey(change.table, change.column.name)))];
    case 'table-renamed':
      return [
        finding('table-renamed', change.after, null, [change], {
          before: change.before.name,
          after: change.after.name
        })
      ];
    case 'column-renamed':
      return [
        finding('column-renamed', change.table, change.after, [change], {
          before: change.before,
          after: change.after
        })
      ];
    case 'table-moved':
      return [
        finding('table-moved', change.after, null, [change], {
          beforeNamespace: change.before.namespace,
          beforeName: change.before.name,
          afterNamespace: change.after.namespace,
          afterName: change.after.name
        })
      ];
    case 'column-added':
      return addedFindings(change);
    case 'column-changed':
      return changedFindings(change);
    case 'enum-renamed':
      return [
        enumFinding('enum-renamed', change.after, change, {
          before: change.before.name,
          after: change.after.name
        })
      ];
    case 'enum-moved':
      return [
        enumFinding('enum-moved', change.after, change, {
          beforeNamespace: change.before.namespace,
          beforeName: change.before.name,
          afterNamespace: change.after.namespace,
          afterName: change.after.name
        })
      ];
    case 'enum-label-removed':
      return [enumFinding('enum-label-removed', change.enumType, change, { label: change.label })];
    case 'enum-label-renamed':
      return [
        enumFinding('enum-label-renamed', change.enumType, change, {
          before: change.before,
          after: change.after
        })
      ];
    case 'enum-labels-reordered':
      return [enumFinding('enum-labels-reordered', change.enumType, change)];
    case 'partition-detached':
      return [finding('partition-detached', change.table, null, [change], parentFacts(change))];
    case 'partition-attached':
      return [
        finding('partition-attached', change.table, null, [change], {
          ...parentFacts(change),
          bound: change.bound
        })
      ];
    case 'partition-bound-changed':
      return [
        finding('partition-bound-changed', change.table, null, [change], {
          ...parentFacts(change),
          before: change.bound.before,
          after: change.bound.after
        })
      ];
    case 'constraint-added':
    case 'constraint-removed':
    case 'constraint-renamed':
    case 'constraint-made-again':
    case 'constraint-changed':
      return constraintFindingsOf(change, unfilled);
    case 'index-added':
    case 'index-removed':
    case 'index-renamed':
    case 'index-changed':
      return indexFindingsOf(change, unfilled);
    default:
      // A table or enum type added or removed, an enum label added, and a table of another kind:
      // no risk to a deploy of their own (as of 2026-11-13)
      return [];
  }
}

// The facts of a partition's finding that name its parent
function parentFacts(
  change: PartitionDetached | PartitionAttached | PartitionBoundChanged
): FindingFacts {
  return { parentNamespace: change.parent.namespace, parentName: change.parent.name };
}

// A removed column's finding: a replaced column when one of its name was added in its table
function droppedFinding(removed: ColumnRemoved, added: ColumnAdded | undefined): TableFinding {
  const { table, column } = removed;
  if (added === undefined) {
    return finding('column-dropped', table, column.name, [removed], { type: column.type });
  }
  return finding('column-replaced', table, column.name, [removed, added], {
    before: column.type,
    after: added.column.type
  });
}

/**
 * The destructive and risky steps among a diff's changes. A column removed and a column added
 * under the same name in the same table are one `column-replaced` finding at the removal's place,
 * as in one database that is a column dropped and added again. A column added NOT NULL with no
 * default, identity or expression to fill it is a `not-null-added` finding, as it fails on a
 * table with rows, or `not-null-added-not-valid` when it is NOT VALID (PostgreSQL 18). A NOT NULL
 * validated later (`notNullValidated`, false to true) is `not-null-validated`; one that stops
 * being validated (true to false, only through drift or two databases) gives no finding. The five
 * `enum-` codes are about an enum type, not a table: their finding has an `enumType` and no
 * `table` or `column`. No finding comes of a table added, or changed in
 * kind, a column added (unless it replaces a removed one, or is that NOT NULL one), NOT NULL
 * removed, a default added or changed, a collation change, an identity or generation changed from
 * one kind to another, an enum type added or removed, a label added, a constraint or an index
 * renamed, a NOT VALID or NOT ENFORCED foreign key or check made again, a constraint changed in
 * none of the rule, state or deferral, an index changed in only its storage options or made valid
 * again, or a NOT VALID foreign key added over columns the same diff adds with no default,
 * identity or expression (every row holds NULL there, which it passes). A validated foreign key or
 * unique constraint, or a unique index, over only such columns is a note, as PostgreSQL still
 * scans the table or builds the index; a unique key that counts NULLs as equal is not exempt at
 * all. That exemption assumes the migration does not fill the column before adding the key, which
 * the diff cannot see (as of 2026-11-13). Nor does a constraint or index removed together with a
 * column or table it covers, or a foreign key removed with the table or column it points at:
 * PostgreSQL drops it with them (a replaced column's are told with it; `isDroppedWith` says what
 * is missed).
 *
 * **Findings** (no constraint, index or partition finding is a `danger` yet, as of 2026-11-13; the
 * severities are in `registry.ts`, and the rules of those that depend on a fact in `severity.ts`):
 *
 * | Code | Severity | Facts |
 * | --- | --- | --- |
 * | `table-dropped` | danger | the table's `kind` |
 * | `column-dropped` | danger | the column's `type` |
 * | `column-replaced` | danger | the `before` and `after` types |
 * | `not-null-added` | danger | none |
 * | `not-null-added-not-valid` | note | none |
 * | `not-null-validated` | warning | none |
 * | `type-changed` | danger, warning or note | `before`, `after`, `rewrites`, `canLoseData` |
 * | `type-changed-unknown` | danger | as `type-changed` |
 * | `table-renamed`, `column-renamed` | warning | `before` and `after` names |
 * | `table-moved` | warning | `beforeNamespace`, `beforeName`, `afterNamespace`, `afterName` |
 * | `identity-added`, `identity-removed` | note | the `kind` |
 * | `generated-added`, `generated-removed` | note | the `expression` |
 * | `default-removed` | note | the default `before` |
 * | `partition-detached` | warning | `parentNamespace`, `parentName` |
 * | `partition-attached` | warning | the parent's, and the `bound` |
 * | `partition-bound-changed` | warning | the parent's, and the `before` and `after` bounds |
 * | `enum-label-removed` | danger | the `label` |
 * | `enum-labels-reordered` | note | none |
 * | `enum-renamed`, `enum-label-renamed` | warning | `before` and `after` names |
 * | `enum-moved` | warning | as `table-moved` |
 * | `constraint-added` | warning | `kind`, `definition`, `referencesNamespace`, `referencesName` |
 * | `constraint-added-on-new-columns` | note | as `constraint-added` |
 * | `constraint-added-not-valid` | note | `kind`, `definition` |
 * | `constraint-added-not-enforced` | note | `kind`, `definition` |
 * | `constraint-validated` | warning | `kind`, `definition` |
 * | `constraint-enforced` | warning | `kind`, `definition`, `referencesNamespace`, `referencesName` |
 * | `constraint-not-valid` | note | `kind`, `definition`, `wasNotEnforced` |
 * | `constraint-not-enforced` | note | as `constraint-enforced` |
 * | `constraint-made-again` | warning or note | `kind`, `beforeName`, `afterName`, `referencesNamespace`, `referencesName` |
 * | `constraint-removed` | warning | `kind`, `definition` |
 * | `constraint-replaced` | warning or note | `kind`, `before`, `after`, `validated`, `enforced`, `fields` |
 * | `constraint-retyped` | note | `kind`, `before`, `after` |
 * | `constraint-deferral-changed` | note | `kind`, `before`, `after`, and four flags (below) |
 * | `unique-index-added` | warning | the `definition` |
 * | `index-added` | note | the `definition`, and whether the index is `unique` |
 * | `index-invalid` | warning | the `definition` |
 * | `unique-index-removed` | warning | the `definition` |
 * | `index-removed` | note | the `definition` |
 * | `index-replaced` | warning or note | `before`, `after`, `unique`, `uniqueBefore`, `fields` |
 *
 * `rewrites` and `canLoseData` are `null` for `type-changed-unknown`, `referencesNamespace` and
 * `referencesName` for a constraint that is not a foreign key. `fields` are the changed fields,
 * comma separated. The four flags of `constraint-deferral-changed` are `deferrableBefore`,
 * `deferrableAfter`, `deferredBefore` and `deferredAfter`, each `true` or `false`. A
 * `constraint-not-valid` has `wasNotEnforced` `true` when the constraint was NOT ENFORCED and is
 * enforced again but NOT VALID. A constraint is in one of three states (valid, NOT VALID, NOT
 * ENFORCED) and its move is the code of `STATE_MOVES` in `constraint-rules.ts`: a constraint
 * added NOT ENFORCED is told even over only new columns, as no new row is checked either.
 * `constraint-replaced` is a warning when the new constraint is validated, but not for a check
 * the diff marks `retyped` (made again for its column's new type, only its stored form
 * changed): PostgreSQL re-writes such a check itself, as far as the diff can tell, so that is one
 * `constraint-retyped` note, validated or not, and no `constraint-replaced`. `index-replaced` is
 * a warning when the old or new index is unique. `constraint-made-again` is a warning when the
 * constraint's name changed (it was dropped and added), else a note, as PostgreSQL also makes a
 * constraint again under its name, with no wait, when a column it covers is set to the type it
 * has, which the snapshots cannot tell from a drop and an add (as of 2026-11-13); see
 * `madeAgainSeverity`.
 *
 * A constraint finding (`ConstraintFinding`) has the `table` and `constraint` name, an index
 * finding (`IndexFinding`) the `table` and `index` name; a partition's is a `TableFinding` with a
 * `null` column. Only tables kept in both snapshots have them: a table added or removed tells no
 * constraint or index. An index that goes INVALID and also changes otherwise gets `index-replaced`
 * and then `index-invalid`.
 *
 * @param changes - The diff's changes, from `diffSnapshots`.
 * @returns The findings, in the changes' order, a changed column's in the fields' order.
 */
export function findingsOf(changes: Change[]): Finding[] {
  // 1. The columns added, by key, to pair with a removed column of the same name and table
  const added = new Map<string, ColumnAdded>();
  const removed = new Set<string>();
  for (const change of changes) {
    if (change.type === 'column-added') {
      added.set(columnKey(change.table, change.column.name), change);
    } else if (change.type === 'column-removed') {
      removed.add(columnKey(change.table, change.column.name));
    }
  }

  // 2. The columns added with nothing to fill them, which a new key or index can't be broken by
  const unfilled = newUnfilledColumns(changes);

  // 3. The columns and tables dropped, whose keys and indexes PostgreSQL drops with them
  const dropped = droppedIn(changes);

  // 4. Each change's findings; an added column that replaces a removed one is told with it, not
  // again as a NOT NULL added, and a key or index dropped with a column or table is not told
  return changes.flatMap((change) => {
    const key = change.type === 'column-added' ? columnKey(change.table, change.column.name) : '';
    if (removed.has(key) || isDroppedWith(change, dropped)) return [];
    return findingsOfChange(change, added, unfilled);
  });
}
