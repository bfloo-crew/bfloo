// The words for the gate's drift: one line for each change between what the deployed commit makes
// (the base) and the target database, told as a difference between two databases

import type { Change, ColumnChanged, ColumnFieldChanges } from '../diff/types.ts';
import { changeLine, columnTraits, kindNoun, kindPhrase, labelList } from './change-words.ts';
import { inlineCode } from './inline-code.ts';
import { columnCode, enumCode, tableCode } from './names.ts';

// A field that can be absent, told on the target and as expected: `default `x` on the target,
// none expected`, `no default on the target, `x` expected`, or both values when they differ. The
// expected value is the base's, the target's value is the one the target holds
function optionalClause(noun: string, expected: string | null, target: string | null): string {
  if (expected === null) return `${noun} ${inlineCode(target ?? '')} on the target, none expected`;
  if (target === null) return `no ${noun} on the target, ${inlineCode(expected)} expected`;
  return `${noun} ${inlineCode(target)} on the target, ${inlineCode(expected)} expected`;
}

// The clauses of a column that differs, one per differing field, in the fields' order: the
// change's `before` is what the base makes (expected) and its `after` what the target holds
function driftFieldParts(fields: ColumnFieldChanges): string[] {
  const parts: string[] = [];
  // Each differing field, in the order a column's keys are written
  if (fields.type !== undefined) {
    const { before, after } = fields.type;
    parts.push(`type ${inlineCode(after)} on the target, ${inlineCode(before)} expected`);
  }
  if (fields.notNull !== undefined) {
    parts.push(
      fields.notNull.after
        ? 'NOT NULL on the target, nullable expected'
        : 'nullable on the target, NOT NULL expected'
    );
  }
  if (fields.default !== undefined) {
    parts.push(optionalClause('default', fields.default.before, fields.default.after));
  }
  if (fields.identity !== undefined) {
    parts.push(optionalClause('identity', fields.identity.before, fields.identity.after));
  }
  if (fields.generated !== undefined) {
    parts.push(optionalClause('expression', fields.generated.before, fields.generated.after));
  }
  if (fields.collation !== undefined) {
    parts.push(optionalClause('collation', fields.collation.before, fields.collation.after));
  }
  return parts;
}

// The line of a column that differs: the clauses of its differing fields after a colon
function columnDiffers(change: ColumnChanged): string {
  const name = columnCode(change.table, change.column);
  return `Column ${name} differs: ${driftFieldParts(change.fields).join('; ')}.`;
}

/**
 * Tells one change of the gate's drift as a line. The drift runs from what the deployed commit
 * makes to the target, across two databases, so a change is not something done: an addition is
 * a thing only the target has, a removal one the target lacks, and a changed thing gives the
 * target's value first and the expected one, the base's, after it.
 *
 * Tables, columns and enum types have words of their own. Every other type is told by
 * {@link changeLine}: constraints, indexes and partitions until the TODO in the last cases below
 * is done, and renames, moves, made-again constraints and renamed labels never appear across two
 * databases.
 *
 * @param change - The change, from the base to the target.
 * @returns The line, ended with its stop, on one line.
 */
export function driftLine(change: Change): string {
  switch (change.type) {
    case 'table-added':
      return `${kindNoun(change.tableKind)} ${tableCode(change.table)} exists only on the target.`;
    case 'table-removed':
      return `${kindNoun(change.tableKind)} ${tableCode(change.table)} is missing on the target.`;
    case 'table-kind-changed': {
      const { before, after } = change.tableKind;
      return `Table ${tableCode(change.table)} differs: a ${kindPhrase(after)} on the target, a ${kindPhrase(before)} expected.`;
    }
    case 'column-added':
      return `Column ${columnCode(change.table, change.column.name)} exists only on the target (${columnTraits(change.column)}).`;
    case 'column-removed':
      return `Column ${columnCode(change.table, change.column.name)} is missing on the target.`;
    case 'column-changed':
      return columnDiffers(change);
    case 'enum-added':
      return `Enum type ${enumCode(change.enumType)} exists only on the target, with ${labelList(change.labels)}.`;
    case 'enum-removed':
      return `Enum type ${enumCode(change.enumType)} is missing on the target.`;
    case 'enum-label-added': {
      const place =
        change.precededBy === null
          ? 'as its first label'
          : `after ${inlineCode(change.precededBy)}`;
      return `Label ${inlineCode(change.label)} of enum type ${enumCode(change.enumType)} exists only on the target, ${place}.`;
    }
    case 'enum-label-removed':
      return `Label ${inlineCode(change.label)} of enum type ${enumCode(change.enumType)} is missing on the target.`;
    case 'enum-labels-reordered': {
      const { before, after } = change.labels;
      return `The shared labels of enum type ${enumCode(change.enumType)} differ in order: ${labelList(after)} on the target, ${labelList(before)} expected.`;
    }
    // TODO(drift-words): give constraints, indexes and partitions drift words of their own, as
    // tables, columns and enum types have (as of 2026-11-17); until then they are told in the
    // words of a change made to one database, and the rest never appears across two databases
    case 'table-renamed':
    case 'table-moved':
    case 'partition-attached':
    case 'partition-bound-changed':
    case 'partition-detached':
    case 'column-renamed':
    case 'enum-renamed':
    case 'enum-moved':
    case 'enum-label-renamed':
    case 'constraint-added':
    case 'constraint-removed':
    case 'constraint-renamed':
    case 'constraint-made-again':
    case 'constraint-changed':
    case 'index-added':
    case 'index-removed':
    case 'index-renamed':
    case 'index-changed':
      return changeLine(change);
    default: {
      // A change type added without drift words here is a type error
      const unreachable: never = change;
      return unreachable;
    }
  }
}
