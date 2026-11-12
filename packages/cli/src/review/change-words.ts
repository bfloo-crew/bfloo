// The words for each type of change: one line each, for the comment's list of every change

import type { Change, ColumnChanged, ColumnFieldChanges } from '../diff/types.ts';
import type { SnapshotColumn, TableKind } from '../snapshot/types.ts';
import { inlineCode } from './inline-code.ts';
import { columnCode, tableCode } from './names.ts';

// A table kind as a noun: `table` and `partitioned` are the snapshot's words, not a person's
function kindNoun(kind: TableKind): string {
  return kind === 'partitioned' ? 'Partitioned table' : 'Table';
}

// A table kind as a phrase after "a": the plain table the snapshot calls `table`, or partitioned
function kindPhrase(kind: TableKind): string {
  return kind === 'partitioned' ? 'partitioned table' : 'plain table';
}

// A field that can be absent, told as added, dropped or changed: `default `0` is added`
function optionalField(label: string, before: string | null, after: string | null): string {
  if (before === null) return `${label} is added: ${inlineCode(after ?? '')}`;
  if (after === null) return `${label} is dropped: ${inlineCode(before)}`;
  return `${label} changes from ${inlineCode(before)} to ${inlineCode(after)}`;
}

// The parts of a changed column's line, one per changed field, in the fields' order
function fieldParts(fields: ColumnFieldChanges): string[] {
  const parts: string[] = [];
  // Each changed field, in the order a column's keys are written
  if (fields.type !== undefined) {
    parts.push(
      `type changes from ${inlineCode(fields.type.before)} to ${inlineCode(fields.type.after)}`
    );
  }
  if (fields.notNull !== undefined) {
    parts.push(fields.notNull.after ? 'NOT NULL is added' : 'NOT NULL is dropped');
  }
  if (fields.default !== undefined) {
    parts.push(optionalField('default', fields.default.before, fields.default.after));
  }
  if (fields.identity !== undefined) {
    parts.push(optionalField('identity', fields.identity.before, fields.identity.after));
  }
  if (fields.generated !== undefined) {
    parts.push(optionalField('expression', fields.generated.before, fields.generated.after));
  }
  if (fields.collation !== undefined) {
    parts.push(optionalField('collation', fields.collation.before, fields.collation.after));
  }
  return parts;
}

// The line of a changed column: its changed fields after a colon
function columnChanged(change: ColumnChanged): string {
  const name = columnCode(change.table, change.column);
  return `Column ${name} changes: ${fieldParts(change.fields).join('; ')}.`;
}

// What a column added shows of it: its type, NOT NULL and default, in brackets
function columnTraits(column: SnapshotColumn): string {
  const traits = [inlineCode(column.type)];
  if (column.notNull) traits.push('NOT NULL');
  if (column.default !== null) traits.push(`default ${inlineCode(column.default)}`);
  return traits.join(', ');
}

/**
 * Tells one change as a line, naming its table and column and what differs, with every name, type
 * and default a team wrote in a code span.
 *
 * @param change - The change.
 * @returns The line, ended with its stop, on one line.
 */
export function changeLine(change: Change): string {
  switch (change.type) {
    case 'table-added':
      return `${kindNoun(change.tableKind)} ${tableCode(change.table)} is added.`;
    case 'table-removed':
      return `${kindNoun(change.tableKind)} ${tableCode(change.table)} is removed.`;
    case 'table-renamed':
      return `Table ${tableCode(change.before)} is renamed to ${tableCode(change.after)}.`;
    case 'table-moved':
      return `Table ${tableCode(change.before)} moves to ${tableCode(change.after)}.`;
    case 'table-kind-changed': {
      const { before, after } = change.tableKind;
      return `Table ${tableCode(change.table)} changes from a ${kindPhrase(before)} to a ${kindPhrase(after)}.`;
    }
    case 'column-added':
      return `Column ${columnCode(change.table, change.column.name)} is added (${columnTraits(change.column)}).`;
    case 'column-removed':
      return `Column ${columnCode(change.table, change.column.name)} is removed.`;
    case 'column-renamed':
      return `Column ${columnCode(change.table, change.before)} is renamed to ${columnCode(change.table, change.after)}.`;
    case 'column-changed':
      return columnChanged(change);
    default: {
      // A change type added without words here is a type error
      const unreachable: never = change;
      return unreachable;
    }
  }
}
