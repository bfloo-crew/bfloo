// `driftLine`: the exact line of each drift change of tables, columns and enum types, each clause
// of a column that differs, and the types still told in `changeLine`'s words

import { describe, expect, test } from 'bun:test';

import type { Change, ColumnFieldChanges } from '../diff/types.ts';
import { changeLine } from './change-words.ts';
import { driftLine } from './drift-words.ts';
import { at, CHANGES, enumAt } from './review.fixtures.ts';

// A column of `t` that differs by the given fields
function differs(fields: ColumnFieldChanges): Change {
  return { type: 'column-changed', table: at('t'), column: 'c', fields };
}

// One row for each drift change of a table, a column or an enum type: its type and the line it is
// told as
const ROWS: [Change['type'], string][] = [
  ['table-added', 'Table `users` exists only on the target.'],
  ['table-removed', 'Partitioned table `events` is missing on the target.'],
  [
    'table-kind-changed',
    'Table `events` differs: a partitioned table on the target, a plain table expected.'
  ],
  [
    'column-added',
    'Column `users.age` exists only on the target (`integer`, NOT NULL, default `0`).'
  ],
  ['column-removed', 'Column `users.email` is missing on the target.'],
  [
    'column-changed',
    'Column `users.id` differs: type `bigint` on the target, `integer` expected; NOT NULL on the target, nullable expected; default `0` on the target, none expected.'
  ],
  ['enum-added', 'Enum type `status` exists only on the target, with `NEW`, `DONE`.'],
  ['enum-removed', 'Enum type `status` is missing on the target.'],
  [
    'enum-label-added',
    'Label `NO_SHOW` of enum type `status` exists only on the target, after `NEW`.'
  ],
  ['enum-label-removed', 'Label `ARCHIVED` of enum type `status` is missing on the target.'],
  [
    'enum-labels-reordered',
    'The shared labels of enum type `status` differ in order: `DONE`, `NEW` on the target, `NEW`, `DONE` expected.'
  ]
];

// The types told in `changeLine`'s words until the TODO(drift-words) in `driftLine` is done:
// constraints, indexes and partitions
const FALLBACK_TYPES: Change['type'][] = [
  'constraint-added',
  'constraint-removed',
  'constraint-changed',
  'index-added',
  'index-removed',
  'index-changed',
  'partition-attached',
  'partition-bound-changed',
  'partition-detached'
];

describe('driftLine', () => {
  test.each(ROWS)('tells %s', (type, line) => {
    expect(driftLine(CHANGES[type])).toBe(line);
  });

  test('tells a partitioned table only the target has, and a plain one it lacks', () => {
    expect(driftLine({ type: 'table-added', table: at('e'), tableKind: 'partitioned' })).toBe(
      'Partitioned table `e` exists only on the target.'
    );
    expect(driftLine({ type: 'table-removed', table: at('e'), tableKind: 'table' })).toBe(
      'Table `e` is missing on the target.'
    );
  });

  test('tells a table that is plain on the target and partitioned at the base', () => {
    expect(
      driftLine({
        type: 'table-kind-changed',
        table: at('e'),
        tableKind: { before: 'partitioned', after: 'table' }
      })
    ).toBe('Table `e` differs: a plain table on the target, a partitioned table expected.');
  });

  test('tells a type that differs, and NOT NULL both ways', () => {
    expect(driftLine(differs({ type: { before: 'integer', after: 'bigint' } }))).toBe(
      'Column `t.c` differs: type `bigint` on the target, `integer` expected.'
    );
    expect(driftLine(differs({ notNull: { before: false, after: true } }))).toBe(
      'Column `t.c` differs: NOT NULL on the target, nullable expected.'
    );
    expect(driftLine(differs({ notNull: { before: true, after: false } }))).toBe(
      'Column `t.c` differs: nullable on the target, NOT NULL expected.'
    );
  });

  test('tells a default only on the target, only expected, and a different one', () => {
    expect(driftLine(differs({ default: { before: null, after: 'x' } }))).toBe(
      'Column `t.c` differs: default `x` on the target, none expected.'
    );
    expect(driftLine(differs({ default: { before: 'x', after: null } }))).toBe(
      'Column `t.c` differs: no default on the target, `x` expected.'
    );
    expect(driftLine(differs({ default: { before: 'x', after: 'y' } }))).toBe(
      'Column `t.c` differs: default `y` on the target, `x` expected.'
    );
  });

  test('tells the other fields that may be absent by their own nouns', () => {
    const line = driftLine({
      type: 'column-changed',
      table: at('users', 'audit'),
      column: 'id',
      fields: {
        identity: { before: 'always', after: 'by default' },
        generated: { before: null, after: 'a + 1' },
        collation: { before: '"C"', after: null }
      }
    });

    expect(line).toBe(
      'Column `audit.users.id` differs: identity `by default` on the target, `always` expected; expression `a + 1` on the target, none expected; no collation on the target, `"C"` expected.'
    );
  });

  test('keeps a hostile default on the target in a code span', () => {
    expect(driftLine(differs({ default: { before: '1', after: 'a`b\n# @x' } }))).toBe(
      'Column `t.c` differs: default ``a`b\\n# @x`` on the target, `1` expected.'
    );
  });

  test('tells an enum type with no labels, in another schema, and a label that comes first', () => {
    const status = enumAt('status', 'billing');

    expect(driftLine({ type: 'enum-added', enumType: status, labels: [] })).toBe(
      'Enum type `billing.status` exists only on the target, with no labels.'
    );
    expect(
      driftLine({
        type: 'enum-label-added',
        enumType: status,
        label: 'FIRST',
        index: 0,
        precededBy: null
      })
    ).toBe(
      'Label `FIRST` of enum type `billing.status` exists only on the target, as its first label.'
    );
  });

  test.each(FALLBACK_TYPES)('leaves %s in the words of changeLine', (type) => {
    expect(driftLine(CHANGES[type])).toBe(changeLine(CHANGES[type]));
  });
});
