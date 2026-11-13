// The findings of a diff: which of its changes lose data, can fail mid-deploy, or can break code
// that is still running

import type {
  Change,
  ColumnAdded,
  ColumnChanged,
  ColumnRemoved,
  EnumName,
  TableName
} from '../diff/types.ts';
import { typeChangeFacts } from './type-changes.ts';
import type {
  EnumFinding,
  EnumFindingCode,
  Finding,
  FindingCode,
  FindingFacts,
  FindingSeverity,
  TableFinding,
  TableFindingCode
} from './types.ts';

// The severity of each code that has one whatever its facts: a type change's depends on what
// PostgreSQL does, so `type-changed` is not here. A table or column dropped, a column replaced,
// a NOT NULL added and an enum label removed lose data or fail on a row; a rename (of a table, a
// column, an enum type or a label) or a move to another schema leaves code that still runs
// reading the old name; the rest changes behaviour without a risk to the data
const SEVERITY = new Map<FindingCode, FindingSeverity>([
  ['enum-label-removed', 'danger'],
  ['enum-renamed', 'warning'],
  ['enum-moved', 'warning'],
  ['enum-label-renamed', 'warning'],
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
  ['default-removed', 'note']
]);

// A finding about a table or column, with the severity its code has
function finding(
  code: TableFindingCode,
  table: TableName,
  column: string | null,
  changes: Change[],
  facts: FindingFacts = {}
): TableFinding {
  return { code, severity: SEVERITY.get(code) ?? 'note', table, column, changes, facts };
}

// A finding about an enum type, with the severity its code has
function enumFinding(
  code: EnumFindingCode,
  enumType: EnumName,
  change: Change,
  facts: FindingFacts = {}
): EnumFinding {
  return { code, severity: SEVERITY.get(code) ?? 'note', enumType, changes: [change], facts };
}

// The findings of a column's type change, by what PostgreSQL does with it: it can lose data
// (danger), rewrites the table (warning), or does neither (note); unknown is a danger
function typeFinding(change: ColumnChanged, before: string, after: string): TableFinding {
  const { rewrites, canLoseData } = typeChangeFacts(before, after);
  const facts = { before, after, rewrites, canLoseData };
  if (rewrites === null || canLoseData === null) {
    return finding('type-changed-unknown', change.table, change.column, [change], facts);
  }
  const severity = canLoseData ? 'danger' : rewrites ? 'warning' : 'note';
  return {
    code: 'type-changed',
    severity,
    table: change.table,
    column: change.column,
    changes: [change],
    facts
  };
}

// The findings of one changed column, one per field that is a risk, in the fields' order
function changedFindings(change: ColumnChanged): TableFinding[] {
  const { type, notNull, default: fallback, identity, generated } = change.fields;
  const found: TableFinding[] = [];
  const at = (code: TableFindingCode, facts: FindingFacts = {}) =>
    finding(code, change.table, change.column, [change], facts);

  // 1. The type
  if (type !== undefined) found.push(typeFinding(change, type.before, type.after));

  // 2. NOT NULL added (removing it is no risk)
  if (notNull?.after === true) found.push(at('not-null-added'));

  // 3. A default taken away
  if (fallback !== undefined && fallback.after === null) {
    found.push(at('default-removed', { before: fallback.before }));
  }

  // 4. Identity and generation, added or removed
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
// expression) fails on any table that has rows; any other is no risk of its own
function addedFindings(change: ColumnAdded): TableFinding[] {
  const { notNull, default: fallback, identity, generated, name } = change.column;
  const unfilled = notNull && fallback === null && identity === null && generated === null;
  return unfilled ? [finding('not-null-added', change.table, name, [change])] : [];
}

// A column as one key across the diff: its table's later name and its own
function columnKey(table: TableName, column: string): string {
  return JSON.stringify([table.namespace, table.name, column]);
}

// The findings of one change; `added` holds the columns that replace a removed one of their name
function findingsOfChange(change: Change, added: Map<string, ColumnAdded>): Finding[] {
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
    default:
      // A table or enum type added or removed, an enum label added, a table of another kind,
      // labels reordered, a partition attached, detached or with other bounds, and constraints
      // and indexes: no risk to a deploy of their own (as of 2026-11-13)
      return [];
  }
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
 * table with rows. An enum label removed is a `danger` (rows that still hold it fail the
 * migration), an enum type or a label renamed, or a type moved, a `warning`. These four are about
 * an enum type, not a table: their finding has an `enumType` and no `table` or `column`. No
 * finding comes of a table added, or changed in kind, a partition attached, detached or with
 * other bounds, a column added (unless it replaces a removed one, or is that NOT NULL one), NOT NULL removed, a default
 * added or changed, a collation change, an identity or generation changed from one kind to
 * another, an enum type added or removed, a label added, the labels reordered, or any constraint
 * or index change (as of 2026-11-13). Each finding's facts: `table-dropped` the table's `kind`;
 * `column-dropped` the column's `type`; `column-replaced` the `before` and `after` types;
 * `type-changed` and `type-changed-unknown` the `before` and `after` types, `rewrites` and
 * `canLoseData` (`null` for unknown); `table-renamed`, `column-renamed`, `enum-renamed` and
 * `enum-label-renamed` their `before` and `after` names; `table-moved` and `enum-moved` the `beforeNamespace`,
 * `beforeName`, `afterNamespace` and `afterName`; `enum-label-removed` the `label`;
 * `default-removed` the default `before`; identity the `kind` and generation the `expression`;
 * `not-null-added` none.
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

  // 2. Each change's findings; an added column that replaces a removed one is told with it, not
  // again as a NOT NULL added
  return changes.flatMap((change) => {
    const key = change.type === 'column-added' ? columnKey(change.table, change.column.name) : '';
    return removed.has(key) ? [] : findingsOfChange(change, added);
  });
}
