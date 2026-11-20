// A change told in short words for the terminal's tree of changes, which `bfloo review` shows when a
// pull request has changes and no findings: where it sits, a sign for whether something was added,
// removed or changed, and a few words, with no Markdown. The longer line the comment lists is
// `change-words.ts`'s

import type { Change, ColumnFieldChanges, EnumName, TableName } from '../diff/types.ts';
import {
  columnTraits,
  constraintChangeTold,
  indexChangeTold,
  kindNoun,
  kindPhrase,
  labelList
} from './change-words.ts';
import { constraintNoun } from './constraint-words.ts';
import { PLAIN_MARKS } from './finding-marks.ts';
import type { FindingGroup } from './finding-parts.ts';
import { tableText } from './names.ts';

/** Whether a change adds something, removes something, or changes something that stays. */
export type ChangeSign = '+' | '-' | '~';

/** A change in the parts the tree shows. */
export interface ChangeParts {
  /** The table or enum type it belongs to. */
  group: FindingGroup;
  /** What it is about under the group; `null` when it is about the group itself. */
  object: string | null;
  /** `+` something is added, `-` removed, `~` changed. */
  sign: ChangeSign;
  /** A few words saying what happened, without the name and without Markdown. */
  text: string;
}

// A change about a table: the table is the group
function inTable(
  table: TableName,
  sign: ChangeSign,
  object: string | null,
  text: string
): ChangeParts {
  return { group: { kind: 'table', name: tableText(table) }, object, sign, text };
}

// A change about an enum type: the type is the group
function inType(
  enumType: EnumName,
  sign: ChangeSign,
  object: string | null,
  text: string
): ChangeParts {
  return { group: { kind: 'type', name: tableText(enumType) }, object, sign, text };
}

// A field that can be absent, told as added, dropped or changed: `default added: 0`
function fieldWords(label: string, before: string | null, after: string | null): string {
  if (before === null) return `${label} added: ${after ?? ''}`;
  if (after === null) return `${label} dropped: ${before}`;
  return `${label} changed: ${before} to ${after}`;
}

// What a changed column's fields come to, one part for each, in the order a column's keys are
// written
function columnFieldWords(fields: ColumnFieldChanges): string {
  const parts: string[] = [];
  if (fields.type !== undefined) {
    parts.push(`type changed: ${fields.type.before} to ${fields.type.after}`);
  }
  if (fields.notNull !== undefined) {
    parts.push(fields.notNull.after ? 'NOT NULL added' : 'NOT NULL dropped');
  }
  if (fields.default !== undefined) {
    parts.push(fieldWords('default', fields.default.before, fields.default.after));
  }
  if (fields.identity !== undefined) {
    parts.push(fieldWords('identity', fields.identity.before, fields.identity.after));
  }
  if (fields.generated !== undefined) {
    parts.push(fieldWords('expression', fields.generated.before, fields.generated.after));
  }
  if (fields.collation !== undefined) {
    parts.push(fieldWords('collation', fields.collation.before, fields.collation.after));
  }
  return parts.join('; ');
}

/**
 * Tells one change in the parts the terminal's tree of changes shows: its table or enum type, the
 * column, constraint, index or label it is about, a sign, and a few words.
 *
 * @param change - The change.
 * @returns Its group, object, sign and words.
 */
export function changeParts(change: Change): ChangeParts {
  switch (change.type) {
    case 'table-added':
      return inTable(change.table, '+', null, `${kindNoun(change.tableKind).toLowerCase()} added`);
    case 'table-removed':
      return inTable(
        change.table,
        '-',
        null,
        `${kindNoun(change.tableKind).toLowerCase()} removed`
      );
    case 'table-renamed':
      return inTable(change.after, '~', null, `renamed from ${tableText(change.before)}`);
    case 'table-moved':
      return inTable(change.after, '~', null, `moved from ${tableText(change.before)}`);
    case 'table-kind-changed': {
      const { before, after } = change.tableKind;
      return inTable(
        change.table,
        '~',
        null,
        `changes from a ${kindPhrase(before)} to a ${kindPhrase(after)}`
      );
    }
    case 'partition-attached':
      return inTable(
        change.table,
        '~',
        null,
        `attached to ${tableText(change.parent)} as a partition ${PLAIN_MARKS.definition(change.bound)}`
      );
    case 'partition-bound-changed':
      return inTable(
        change.table,
        '~',
        null,
        `partition of ${tableText(change.parent)} changes its bounds from ${PLAIN_MARKS.definition(change.bound.before)} to ${PLAIN_MARKS.definition(change.bound.after)}`
      );
    case 'partition-detached':
      return inTable(
        change.table,
        '~',
        null,
        `detached from ${tableText(change.parent)}: it is a table of its own now`
      );
    case 'column-added':
      return inTable(
        change.table,
        '+',
        change.column.name,
        `column added (${columnTraits(change.column, PLAIN_MARKS)})`
      );
    case 'column-removed':
      return inTable(change.table, '-', change.column.name, 'column removed');
    case 'column-renamed':
      return inTable(change.table, '~', change.after, `renamed from ${change.before}`);
    case 'column-changed':
      return inTable(change.table, '~', change.column, columnFieldWords(change.fields));
    case 'enum-added':
      return inType(
        change.enumType,
        '+',
        null,
        `added with ${labelList(change.labels, PLAIN_MARKS)}`
      );
    case 'enum-removed':
      return inType(change.enumType, '-', null, 'removed');
    case 'enum-renamed':
      return inType(change.after, '~', null, `renamed from ${tableText(change.before)}`);
    case 'enum-moved':
      return inType(change.after, '~', null, `moved from ${tableText(change.before)}`);
    case 'enum-label-added':
      return inType(
        change.enumType,
        '+',
        change.label,
        change.precededBy === null
          ? 'label added as the first label'
          : `label added after ${change.precededBy}`
      );
    case 'enum-label-removed':
      return inType(change.enumType, '-', change.label, 'label removed');
    case 'enum-label-renamed':
      return inType(change.enumType, '~', change.after, `label renamed from ${change.before}`);
    case 'enum-labels-reordered': {
      const { before, after } = change.labels;
      return inType(
        change.enumType,
        '~',
        null,
        `labels change order from ${labelList(before, PLAIN_MARKS)} to ${labelList(after, PLAIN_MARKS)}`
      );
    }
    case 'constraint-added':
    case 'constraint-removed': {
      const { constraint } = change;
      const added = change.type === 'constraint-added';
      const noun = constraintNoun(constraint.kind).toLowerCase();
      // A constraint added NOT VALID checks no row already there; a removed one's definition says so
      const notValid = !constraint.validated && added ? ' as NOT VALID' : '';
      return inTable(
        change.table,
        added ? '+' : '-',
        constraint.name,
        `${noun} ${added ? 'added' : 'removed'}${notValid}`
      );
    }
    case 'constraint-renamed':
      return inTable(change.table, '~', change.after, `constraint renamed from ${change.before}`);
    case 'constraint-made-again': {
      const { before, after } = change;
      const noun = constraintNoun(after.kind).toLowerCase();
      return inTable(
        change.table,
        '~',
        after.name,
        before.name === after.name
          ? `${noun} made again, the same rule`
          : `${noun} dropped and added again, the same rule (it was ${before.name})`
      );
    }
    case 'constraint-changed': {
      const noun = constraintNoun(change.after.kind).toLowerCase();
      return inTable(
        change.table,
        '~',
        change.after.name,
        `${noun} changes: ${constraintChangeTold(change, PLAIN_MARKS)}`
      );
    }
    case 'index-added':
    case 'index-removed': {
      const { index } = change;
      const added = change.type === 'index-added';
      const noun = index.unique ? 'unique index' : 'index';
      // An index PostgreSQL holds invalid is told so: its printed statement does not say it
      const invalid = index.valid ? '' : ' as INVALID';
      return inTable(
        change.table,
        added ? '+' : '-',
        index.name,
        `${noun} ${added ? 'added' : 'removed'}${invalid}`
      );
    }
    case 'index-renamed':
      return inTable(change.table, '~', change.after, `index renamed from ${change.before}`);
    case 'index-changed': {
      const noun = change.after.unique ? 'unique index' : 'index';
      return inTable(
        change.table,
        '~',
        change.after.name,
        `${noun} changes: ${indexChangeTold(change, PLAIN_MARKS)}`
      );
    }
    default: {
      // A change type added without words here is a type error
      const unreachable: never = change;
      return unreachable;
    }
  }
}
