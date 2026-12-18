// The findings of the index changes of tables kept in both snapshots: an index added, removed,
// made INVALID, or replaced by another

import type {
  Change,
  IndexAdded,
  IndexChanged,
  IndexField,
  IndexRemoved,
  IndexRenamed,
  TableName
} from '../diff/types.ts';
import { isOnlyNewColumns } from './new-columns.ts';
import { replacedSeverity, severityOf } from './severity.ts';
import type { FindingFacts, IndexFinding, IndexFindingCode } from './types.ts';

// The fields of an index that are no reason for a finding of their own: its validity is told by
// how it moved, and its storage options change nothing a query or a row can notice
const NO_REPLACEMENT_FIELDS = new Set<IndexField>(['valid', 'options']);

// A finding about an index, with the severity its code has unless one is given
function indexFinding(
  code: IndexFindingCode,
  table: TableName,
  index: string,
  change: Change,
  facts: FindingFacts,
  severity = severityOf(code)
): IndexFinding {
  return { code, severity, table, index, changes: [change], facts, partitions: [] };
}

// The finding of an index added: INVALID is the one that matters; a unique index warns, unless it
// is over only columns the diff adds with nothing to fill them (every row holds NULL there, and
// NULL passes, unless the index counts NULLs as equal), when it is a note like any other index,
// as PostgreSQL builds it all the same. The exemption assumes the migration does not fill the
// column before adding the index, which the diff cannot see (as of 2026-11-13)
function addedFindings(change: IndexAdded, unfilled: Set<string>): IndexFinding[] {
  const { table, index } = change;
  const facts = { definition: index.definition };
  if (!index.valid) return [indexFinding('index-invalid', table, index.name, change, facts)];
  const noteFacts = { ...facts, unique: index.unique };
  if (!index.unique) return [indexFinding('index-added', table, index.name, change, noteFacts)];
  if (!index.nullsNotDistinct && isOnlyNewColumns(unfilled, table, index.columns)) {
    return [indexFinding('index-added', table, index.name, change, noteFacts)];
  }
  return [indexFinding('unique-index-added', table, index.name, change, facts)];
}

// The finding of an index removed: a unique one took away a rule, any other may slow queries
function removedFinding(change: IndexRemoved): IndexFinding {
  const { index, table } = change;
  const code = index.unique ? 'unique-index-removed' : 'index-removed';
  return indexFinding(code, table, index.name, change, { definition: index.definition });
}

// The findings of an index changed: replaced by another when more than its validity or options
// differ, and INVALID when it went from valid to invalid, both when both happen
function changedFindings(change: IndexChanged): IndexFinding[] {
  const { table, before, after, fields } = change;
  const found: IndexFinding[] = [];

  // Replaced by another index; losing a unique rule warns as much as gaining one
  if (fields.some((field) => !NO_REPLACEMENT_FIELDS.has(field))) {
    const facts = {
      before: before.definition,
      after: after.definition,
      unique: after.unique,
      uniqueBefore: before.unique,
      fields: fields.join(',')
    };
    const severity = replacedSeverity(after.unique || before.unique);
    found.push(indexFinding('index-replaced', table, after.name, change, facts, severity));
  }

  // Gone INVALID (invalid going valid again is no risk)
  if (fields.includes('valid') && !after.valid) {
    const facts = { definition: after.definition };
    found.push(indexFinding('index-invalid', table, after.name, change, facts));
  }
  return found;
}

/**
 * The findings of one index change.
 *
 * @param change - The change: an index added, removed, renamed or changed.
 * @param unfilled - The columns the diff adds with nothing to fill them, from
 *   `newUnfilledColumns`.
 * @returns The findings: none (a rename, or a change of nothing but its storage options and an
 *   INVALID index going valid), one, or `index-replaced` then `index-invalid` when both apply.
 */
export function indexFindingsOf(
  change: IndexAdded | IndexRemoved | IndexRenamed | IndexChanged,
  unfilled: Set<string>
): IndexFinding[] {
  switch (change.type) {
    case 'index-added':
      return addedFindings(change, unfilled);
    case 'index-removed':
      return [removedFinding(change)];
    case 'index-renamed':
      // A rename in place is in the list of changes only: it takes no lock worth a finding
      return [];
    case 'index-changed':
      return changedFindings(change);
  }
}
