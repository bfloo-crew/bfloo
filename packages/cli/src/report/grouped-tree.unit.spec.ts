// `groupedTree`: rows grouped under their table or enum type, a row about the group itself as its
// root's own line, in the order given

import { describe, expect, test } from 'bun:test';

import { groupedTree, type TreeEntry } from './grouped-tree.ts';

// A row about a column of `users`
function column(object: string, text: string): TreeEntry {
  return { group: { kind: 'table', name: 'users' }, object, text: [text] };
}

describe('groupedTree', () => {
  test('hangs the rows about a table’s columns under the table, in the order given', () => {
    expect(groupedTree([column('b', 'one'), column('a', 'two')])).toEqual([
      {
        name: 'users',
        children: [
          { name: 'b', text: ['one'] },
          { name: 'a', text: ['two'] }
        ]
      }
    ]);
  });

  test('makes a row about the table itself the root’s own line, with its mark and code', () => {
    const own: TreeEntry = {
      group: { kind: 'table', name: 'users' },
      object: null,
      mark: 'fail',
      text: ['dropped'],
      code: 'table-dropped'
    };

    expect(groupedTree([column('a', 'one'), own])).toEqual([
      {
        mark: 'fail',
        name: 'users',
        text: ['dropped'],
        code: 'table-dropped',
        children: [{ name: 'a', text: ['one'] }]
      }
    ]);
  });

  test('puts a second row about the table itself under the root, named as the root is', () => {
    const first: TreeEntry = { group: { kind: 'table', name: 'users' }, object: null, text: ['x'] };
    const second: TreeEntry = { ...first, text: ['y'] };

    expect(groupedTree([first, second])).toEqual([
      { name: 'users', text: ['x'], children: [{ name: 'users', text: ['y'] }] }
    ]);
  });

  test('puts the sign before the name of a row, the root’s own line too', () => {
    const own: TreeEntry = {
      group: { kind: 'table', name: 'orders' },
      object: null,
      sign: '+',
      text: ['table added']
    };
    const child: TreeEntry = {
      ...column('a', 'column added'),
      group: { kind: 'table', name: 'orders' },
      sign: '+'
    };

    expect(groupedTree([own, child])).toEqual([
      {
        name: '+ orders',
        text: ['table added'],
        children: [{ name: '+ a', text: ['column added'] }]
      }
    ]);
  });

  test('names an enum type’s root after the word `type`, apart from a table of the same name', () => {
    const type: TreeEntry = {
      group: { kind: 'type', name: 'status' },
      object: 'ARCHIVED',
      text: ['label removed']
    };
    const table: TreeEntry = {
      group: { kind: 'table', name: 'status' },
      object: 'id',
      text: ['x']
    };

    expect(groupedTree([type, table]).map(({ name }) => name)).toEqual(['type status', 'status']);
  });

  test('keeps the groups in the order they first appear, gathering a group’s rows together', () => {
    const other: TreeEntry = { group: { kind: 'table', name: 'posts' }, object: 'a', text: [] };

    expect(groupedTree([column('a', ''), other, column('b', '')]).map(({ name }) => name)).toEqual([
      'users',
      'posts'
    ]);
  });

  test('draws nothing for no rows', () => {
    expect(groupedTree([])).toEqual([]);
  });
});
