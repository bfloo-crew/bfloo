// A change told in short words for a report's list of changes, which `bfloo review` shows when a
// pull request has changes and no findings, and the pull request comment lists in full: where it
// sits, a sign for whether something was added, removed or changed, and a few words. The terminal
// shows its names as plain text, the comment in code spans (as of 2026-11-22). The words it shares
// with the gate's drift are `change-words.ts`'s

import { typeWords } from '../diff/type-words.ts';
import type { Change, ColumnChanged, EnumName, TableName } from '../diff/types.ts';
import { addedAs, constraintNoun } from '../review/constraint-words.ts';
import type { Marks } from '../review/finding-marks.ts';
import { tableText } from '../review/names.ts';
import {
  columnTraits,
  constraintChangeTold,
  expressionNoun,
  indexChangeTold,
  kindNoun,
  kindPhrase,
  labelList
} from './change-words.ts';
import type { FindingGroup } from './finding-parts.ts';
import { PLAIN_MARKS } from './plain-marks.ts';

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

// A field that can be absent, told as added, dropped or changed: `default added: 0`, its values
// shown as the marks show a printed value (a default, an expression, an identity, a collation)
function fieldWords(
  label: string,
  before: string | null,
  after: string | null,
  marks: Marks
): string {
  if (before === null) return `${label} added: ${marks.printed(after ?? '')}`;
  if (after === null) return `${label} dropped: ${marks.printed(before)}`;
  return `${label} changed: ${marks.printed(before)} to ${marks.printed(after)}`;
}

// What a changed column's fields come to, one part for each, in the order a column's keys are
// written
function columnFieldWords(change: ColumnChanged, marks: Marks): string {
  const { fields } = change;
  const parts: string[] = [];
  if (fields.type !== undefined) {
    const { before, after } = fields.type;
    const was = typeWords(before, change.typeOver?.before ?? null, marks.text);
    const is = typeWords(after, change.typeOver?.after ?? null, marks.text);
    parts.push(`type changed: ${was} to ${is}`);
  }
  if (fields.notNull !== undefined) {
    // A NOT NULL added NOT VALID checks no row already there, as a constraint added so
    const added =
      change.notNullNotValid === true ? 'NOT NULL added as NOT VALID' : 'NOT NULL added';
    parts.push(fields.notNull.after ? added : 'NOT NULL dropped');
  }
  if (fields.notNullValidated !== undefined) {
    parts.push(fields.notNullValidated.after ? 'NOT NULL validated' : 'NOT NULL made NOT VALID');
  }
  if (fields.default !== undefined) {
    parts.push(fieldWords('default', fields.default.before, fields.default.after, marks));
  }
  if (fields.identity !== undefined) {
    parts.push(fieldWords('identity', fields.identity.before, fields.identity.after, marks));
  }
  const kinds = fields.generatedKind;
  if (fields.generated !== undefined) {
    const { before, after } = fields.generated;
    // An expression added or dropped names how the column holds it; one that changes does not
    const noun = before === null || after === null ? expressionNoun(kinds) : 'expression';
    parts.push(fieldWords(noun, before, after, marks));
  }
  // A column that stays generated and changes how it holds its value
  if (kinds !== undefined && kinds.before !== null && kinds.after !== null) {
    parts.push(`generation changed: ${kinds.before} to ${kinds.after}`);
  }
  if (fields.collation !== undefined) {
    parts.push(fieldWords('collation', fields.collation.before, fields.collation.after, marks));
  }
  return parts.join('; ');
}

/**
 * Tells one change in the parts a report's list of changes shows: its table or enum type, the
 * column, constraint, index or label it is about, a sign, and a few words. The group and the
 * object are plain names; the names, types and definitions inside the words are shown as `marks`
 * show them.
 *
 * @param change - The change.
 * @param marks - How those are shown; left out: as plain text, for the terminal's tree.
 * @returns Its group, object, sign and words.
 */
export function changeParts(change: Change, marks: Marks = PLAIN_MARKS): ChangeParts {
  switch (change.type) {
    case 'table-added':
      return inTable(change.table, '+', null, `${kindNoun(change.tableKind)} added`);
    case 'table-removed':
      return inTable(change.table, '-', null, `${kindNoun(change.tableKind)} removed`);
    case 'table-renamed':
      return inTable(change.after, '~', null, `renamed from ${marks.table(change.before)}`);
    case 'table-moved':
      return inTable(change.after, '~', null, `moved from ${marks.table(change.before)}`);
    case 'table-kind-changed': {
      const { before, after } = change.tableKind;
      return inTable(
        change.table,
        '~',
        null,
        `changes from a ${kindPhrase(before)} to a ${kindPhrase(after)}`
      );
    }
    case 'partition-key-changed':
      // Never in a review, which compares one database by ids: a migration that changes a
      // partitioned table's key drops the table and makes it again (a table removed and one
      // added). The words are for a change told from two databases
      return inTable(
        change.table,
        '~',
        null,
        `partition key changes from ${marks.definition(change.partitionKey.before)} to ${marks.definition(change.partitionKey.after)}`
      );
    case 'partition-attached':
      return inTable(
        change.table,
        '~',
        null,
        `attached to ${marks.table(change.parent)} as a partition ${marks.definition(change.bound)}`
      );
    case 'partition-bound-changed':
      return inTable(
        change.table,
        '~',
        null,
        `partition of ${marks.table(change.parent)} changes its bounds from ${marks.definition(change.bound.before)} to ${marks.definition(change.bound.after)}`
      );
    case 'partition-detached':
      return inTable(
        change.table,
        '~',
        null,
        `detached from ${marks.table(change.parent)}: it is a table of its own now`
      );
    case 'column-added':
      return inTable(
        change.table,
        '+',
        change.column.name,
        `column added (${columnTraits(change.column, marks)})`
      );
    case 'column-removed':
      return inTable(change.table, '-', change.column.name, 'column removed');
    case 'column-renamed':
      return inTable(change.table, '~', change.after, `renamed from ${marks.text(change.before)}`);
    case 'column-changed':
      return inTable(change.table, '~', change.column.name, columnFieldWords(change, marks));
    case 'enum-added':
      return inType(change.enumType, '+', null, `added with ${labelList(change.labels, marks)}`);
    case 'enum-removed':
      return inType(change.enumType, '-', null, 'removed');
    case 'enum-renamed':
      return inType(change.after, '~', null, `renamed from ${marks.table(change.before)}`);
    case 'enum-moved':
      return inType(change.after, '~', null, `moved from ${marks.table(change.before)}`);
    case 'enum-label-added':
      return inType(
        change.enumType,
        '+',
        change.label,
        change.precededBy === null
          ? 'label added as the first label'
          : `label added after ${marks.text(change.precededBy)}`
      );
    case 'enum-label-removed':
      return inType(change.enumType, '-', change.label, 'label removed');
    case 'enum-label-renamed':
      return inType(
        change.enumType,
        '~',
        change.after,
        `label renamed from ${marks.text(change.before)}`
      );
    case 'enum-labels-reordered': {
      const { before, after } = change.labels;
      return inType(
        change.enumType,
        '~',
        null,
        `labels change order from ${labelList(before, marks)} to ${labelList(after, marks)}`
      );
    }
    case 'constraint-added':
    case 'constraint-removed': {
      const { constraint } = change;
      const added = change.type === 'constraint-added';
      const noun = constraintNoun(constraint.kind).toLowerCase();
      // A constraint added NOT ENFORCED checks no row, and one added NOT VALID none already there;
      // a removed one's definition says so
      const checked = added ? addedAs(constraint) : '';
      return inTable(
        change.table,
        added ? '+' : '-',
        constraint.name,
        `${noun} ${added ? 'added' : 'removed'}${checked}`
      );
    }
    case 'constraint-renamed':
      return inTable(
        change.table,
        '~',
        change.after,
        `constraint renamed from ${marks.text(change.before)}`
      );
    case 'constraint-made-again': {
      const { before, after } = change;
      const noun = constraintNoun(after.kind).toLowerCase();
      return inTable(
        change.table,
        '~',
        after.name,
        before.name === after.name
          ? `${noun} made again, the same rule`
          : `${noun} dropped and added again, the same rule (it was ${marks.text(before.name)})`
      );
    }
    case 'constraint-changed': {
      const noun = constraintNoun(change.after.kind).toLowerCase();
      return inTable(
        change.table,
        '~',
        change.after.name,
        `${noun} changes: ${constraintChangeTold(change, marks)}`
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
      return inTable(
        change.table,
        '~',
        change.after,
        `index renamed from ${marks.text(change.before)}`
      );
    case 'index-changed': {
      const noun = change.after.unique ? 'unique index' : 'index';
      return inTable(
        change.table,
        '~',
        change.after.name,
        `${noun} changes: ${indexChangeTold(change, marks)}`
      );
    }
    default: {
      // A change type added without words here is a type error
      const unreachable: never = change;
      return unreachable;
    }
  }
}
