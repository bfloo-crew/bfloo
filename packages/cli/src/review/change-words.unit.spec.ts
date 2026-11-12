// `changeLine`: the exact line of every change type, and a changed column's other fields

import { describe, expect, test } from 'bun:test';

import type { Change } from '../diff/types.ts';
import { changeLine } from './change-words.ts';
import { at, CHANGES, column } from './review.fixtures.ts';

// Each change type's fixture and the line it is told as
const ROWS: [Change['type'], string][] = [
  ['table-added', 'Table `users` is added.'],
  ['table-removed', 'Partitioned table `events` is removed.'],
  ['table-renamed', 'Table `users` is renamed to `people`.'],
  ['table-moved', 'Table `users` moves to `audit.users`.'],
  ['table-kind-changed', 'Table `events` changes from a plain table to a partitioned table.'],
  ['column-added', 'Column `users.age` is added (`integer`, NOT NULL, default `0`).'],
  ['column-removed', 'Column `users.email` is removed.'],
  ['column-renamed', 'Column `users.full_name` is renamed to `users.name`.'],
  [
    'column-changed',
    'Column `users.id` changes: type changes from `integer` to `bigint`; NOT NULL is added; default is added: `0`.'
  ]
];

describe('changeLine', () => {
  test.each(ROWS)('tells %s', (type, line) => {
    expect(changeLine(CHANGES[type])).toBe(line);
  });

  test('has words for exactly the types the fixtures hold, so none is left without', () => {
    expect(ROWS.map(([type]): string => type).sort()).toEqual(Object.keys(CHANGES).sort());
  });

  test('tells every other field of a changed column', () => {
    const line = changeLine({
      type: 'column-changed',
      table: at('users', 'audit'),
      column: 'id',
      fields: {
        notNull: { before: true, after: false },
        default: { before: '0', after: null },
        identity: { before: 'always', after: 'by default' },
        generated: { before: 'a + 1', after: 'a + 2' },
        collation: { before: null, after: '"C"' }
      }
    });

    expect(line).toBe(
      'Column `audit.users.id` changes: NOT NULL is dropped; default is dropped: `0`; identity changes from `always` to `by default`; expression changes from `a + 1` to `a + 2`; collation is added: `"C"`.'
    );
  });

  test('keeps hostile fields of a changed column, and a partitioned table added, in code spans', () => {
    const hostile = 'a`b\n# @x';
    const line = changeLine({
      type: 'column-changed',
      table: at('t'),
      column: 'c',
      fields: {
        default: { before: '1', after: hostile },
        generated: { before: 'a', after: hostile },
        collation: { before: '"C"', after: hostile }
      }
    });

    expect(line).toBe(
      'Column `t.c` changes: default changes from `1` to ``a`b\\n# @x``; expression changes from `a` to ``a`b\\n# @x``; collation changes from `"C"` to ``a`b\\n# @x``.'
    );
    expect(changeLine({ type: 'table-added', table: at('e'), tableKind: 'partitioned' })).toBe(
      'Partitioned table `e` is added.'
    );
  });

  test('shows a column added with no extras by its type alone', () => {
    const line = changeLine({ type: 'column-added', table: at('users'), column: column('age') });

    expect(line).toBe('Column `users.age` is added (`integer`).');
  });
});
