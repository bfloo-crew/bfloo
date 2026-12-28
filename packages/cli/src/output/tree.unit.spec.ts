// `tree`: nodes drawn with their branches, names padded, texts wrapped under themselves with the
// branch kept, a code at the right, lines after a node, as a pipe and a terminal in colour show it

import { describe, expect, test } from 'bun:test';

import { asCommand, asVariable } from '@bfloo/words';

import { render } from './terminal.ts';
import { tree } from './tree.ts';
import type { TreeNode } from './tree.ts';

// A table with a danger and a note under it, as a review reports it
const USERS: TreeNode = {
  name: 'users',
  children: [
    { mark: 'fail', name: 'nickname', text: ['dropped: its data is lost'], code: 'column-dropped' },
    { mark: 'note', name: 'users_email_idx', text: ['index added'], code: 'index-added' }
  ]
};

describe('tree', () => {
  test('draws a root with its children under it, `├─ ` and `└─ `, names padded, codes at the edge', () => {
    expect(render(tree([USERS]), 0, 70)).toBe(
      [
        'users',
        '├─ ✗ nickname          dropped: its data is lost        column-dropped',
        '└─ • users_email_idx   index added                         index-added',
        ''
      ].join('\n')
    );
  });

  test('puts a code after two spaces in a pipe, where the line has no width', () => {
    expect(render(tree([USERS]), 0)).toBe(
      [
        'users',
        '├─ ✗ nickname          dropped: its data is lost  column-dropped',
        '└─ • users_email_idx   index added  index-added',
        ''
      ].join('\n')
    );
  });

  test('is no lines for no nodes', () => {
    expect(tree([])).toEqual([]);
  });

  test('draws a lone root as its line', () => {
    expect(render(tree([{ name: 'users', text: ['no changes'] }]), 0)).toBe('users   no changes\n');
  });

  test('draws a node with no text as its name, and its code at the edge', () => {
    expect(render(tree([{ name: 'users', code: 'x' }]), 0, 10)).toBe('users    x\n');
  });

  test('lines the texts up whatever the marks, a node with no mark leaving its slot empty', () => {
    const lines = tree([
      {
        name: 'users',
        children: [
          { mark: 'ok', name: 'a', text: ['one'] },
          { name: 'bbb', text: ['two'] }
        ]
      }
    ]);

    expect(render(lines, 0)).toBe('users\n├─ ✓ a     one\n└─   bbb   two\n');
  });

  test('leaves no slot for marks where no sibling has one', () => {
    const lines = tree([
      {
        name: 'users',
        children: [
          { name: 'a', text: ['one'] },
          { name: 'bb', text: ['two'] }
        ]
      }
    ]);

    expect(render(lines, 0)).toBe('users\n├─ a    one\n└─ bb   two\n');
  });

  test('pads names by the columns a terminal draws, a wide character two', () => {
    const lines = tree([
      {
        name: 'r',
        children: [
          { name: '表表', text: ['wide'] },
          { name: 'ab', text: ['narrow'] }
        ]
      }
    ]);

    expect(render(lines, 0)).toBe('r\n├─ 表表   wide\n└─ ab     narrow\n');
  });

  test('pads names by their siblings only, unless aligned by depth: then by every node at it', () => {
    const nodes: TreeNode[] = [
      { name: 'local', children: [{ mark: 'ok', name: 'analytics', text: ['reached'] }] },
      { name: 'production', children: [{ name: 'main', text: ['not set up'] }] }
    ];

    expect(render(tree(nodes), 0)).toBe(
      ['local', '└─ ✓ analytics   reached', 'production', '└─ main   not set up', ''].join('\n')
    );
    expect(render(tree(nodes, 'depth'), 0)).toBe(
      ['local', '└─ ✓ analytics   reached', 'production', '└─   main        not set up', ''].join(
        '\n'
      )
    );
  });

  test('puts every text in one column when aligned by tree, a mark’s slot in front of every name', () => {
    const nodes: TreeNode[] = [
      { name: 'one', text: ['root'], children: [{ mark: 'ok', name: 'a', text: ['marked'] }] },
      {
        name: 'other',
        children: [{ name: 'bbbb', text: ['longest'], children: [{ name: 'c', text: ['deep'] }] }]
      }
    ];

    expect(render(tree(nodes, 'tree'), 0)).toBe(
      [
        '  one       root',
        '└─ ✓ a      marked',
        '  other',
        '└─   bbbb   longest',
        '   └─   c   deep',
        ''
      ].join('\n')
    );
  });

  test('never sorts: the order given is the order drawn', () => {
    const lines = tree([{ name: 'z', children: [{ name: 'b' }, { name: 'a' }] }, { name: 'a' }]);

    expect(render(lines, 0)).toBe('z\n├─ b\n└─ a\na\n');
  });

  test('draws children of children indented under `│  ` or spaces, by whether a sibling follows', () => {
    const lines = tree([
      {
        name: 'env',
        children: [
          { name: 'one', children: [{ name: 'a' }, { name: 'b' }] },
          { name: 'two', children: [{ name: 'c' }] }
        ]
      }
    ]);

    expect(render(lines, 0)).toBe(
      ['env', '├─ one', '│  ├─ a', '│  └─ b', '└─ two', '   └─ c', ''].join('\n')
    );
  });

  test('keeps a wrapped text under itself, the `│` carrying on where a sibling follows', () => {
    const lines = tree([
      {
        name: 'users',
        children: [
          { name: 'a', text: ['one two three four'] },
          { name: 'b', text: ['five six seven eight'] }
        ]
      }
    ]);

    expect(render(lines, 0, 20)).toBe(
      [
        'users',
        '├─ a   one two three',
        '│      four',
        '└─ b   five six',
        '       seven eight',
        ''
      ].join('\n')
    );
  });

  test('keeps the branch dim where the text wraps, in 16 colours', () => {
    const lines = tree([
      { name: 'r', children: [{ name: 'a', text: ['one two three'] }, { name: 'b' }] }
    ]);

    expect(render(lines, 16, 12)).toBe(
      [
        '\x1b[1mr\x1b[22m',
        '\x1b[2m├─ \x1b[22m\x1b[1ma\x1b[22m   one',
        '\x1b[2m│  \x1b[22m    two',
        '\x1b[2m│  \x1b[22m    three',
        '\x1b[2m└─ \x1b[22m\x1b[1mb\x1b[22m',
        ''
      ].join('\n')
    );
  });

  test('keeps the branches of every level where a deep text wraps', () => {
    const lines = tree([
      {
        name: 'r',
        children: [
          {
            name: 'a',
            children: [{ name: 'b', text: ['one two three'] }, { name: 'c' }]
          },
          { name: 'd' }
        ]
      }
    ]);

    expect(render(lines, 0, 18)).toBe(
      ['r', '├─ a', '│  ├─ b   one two', '│  │      three', '│  └─ c', '└─ d', ''].join('\n')
    );
  });

  test('moves a code too long for the line under the text, with the text wrapped', () => {
    const lines = tree([
      { name: 'r', children: [{ name: 'a', text: ['x'], code: 'a-very-long-code' }] }
    ]);

    expect(render(lines, 0, 14)).toBe('r\n└─ a   x\n       a-very-long-code\n');
  });

  test('puts the lines after a node in the column of its text, under its branch', () => {
    const lines = tree([
      {
        name: 'users',
        children: [
          { mark: 'fail', name: 'a', text: ['dropped'], after: [['Next: fix it']] },
          { mark: 'note', name: 'bbb', text: ['added'], after: [['one'], ['two']] }
        ]
      }
    ]);

    expect(render(lines, 0)).toBe(
      [
        'users',
        '├─ ✗ a     dropped',
        '│          Next: fix it',
        '└─ • bbb   added',
        '           one',
        '           two',
        ''
      ].join('\n')
    );
  });

  test('wraps a line after a node under itself, the branch kept', () => {
    const lines = tree([
      {
        name: 'r',
        children: [{ name: 'a', text: ['x'], after: [['Next: one two three']] }, { name: 'b' }]
      }
    ]);

    expect(render(lines, 0, 16)).toBe(
      ['r', '├─ a   x', '│      Next: one', '│      two three', '└─ b', ''].join('\n')
    );
  });

  test('keeps marked words in a text, a command whole', () => {
    const lines = tree([
      { name: 'r', children: [{ name: 'a', text: ['run ', asCommand('bfloo env now')] }] }
    ]);

    expect(render(lines, 0, 20)).toBe('r\n└─ a   run\n       bfloo env now\n');
  });

  test('pads names by the columns drawn once made safe, a tab one space', () => {
    const lines = tree([
      {
        name: 'r',
        children: [
          { name: 'a\tb', text: ['x'] },
          { name: 'plain', text: ['y'] }
        ]
      }
    ]);

    expect(render(lines, 0, 40)).toBe('r\n├─ a b     x\n└─ plain   y\n');
  });

  test('leaves no padding after a name whose text is empty', () => {
    expect(render(tree([{ name: 'r', children: [{ name: 'a', text: [] }] }]), 0, 40)).toBe(
      'r\n└─ a\n'
    );
  });

  test('draws a name longer than the line whole, its text after it as the hang gives way', () => {
    const lines = tree([
      { name: 'r', children: [{ name: 'a_very_long_name_indeed', text: ['x'] }] }
    ]);

    expect(render(lines, 0, 12)).toBe('r\n└─ a_very_long_name_indeed   x\n');
  });

  test('draws a root’s count in parentheses after its bold name, plain', () => {
    const lines = tree([{ name: 'auth', count: 2, children: [{ name: 'users' }] }]);

    expect(render(lines, 0)).toBe('auth (2)\n└─ users\n');
    expect(render(lines, 16)).toBe(
      '\x1b[1mauth\x1b[22m (2)\n\x1b[2m└─ \x1b[22m\x1b[1musers\x1b[22m\n'
    );
  });

  test('draws a count of zero as `(0)`, a node with no count as it always was', () => {
    expect(render(tree([{ name: 'auth', count: 0 }]), 0)).toBe('auth (0)\n');
    expect(render(tree([{ name: 'auth' }]), 0)).toBe('auth\n');
  });

  test('counts the count in the width a node’s text lines up after', () => {
    const lines = tree([
      { name: 'auth', count: 12, text: ['x'] },
      { name: 'extensions', text: ['y'] }
    ]);

    expect(render(lines, 0)).toBe('auth (12)    x\nextensions   y\n');
  });

  test('keeps the count with its root when the children are laid out in a column per depth', () => {
    const lines = tree([{ name: 'a', count: 1, children: [{ name: 'b', text: ['t'] }] }], 'depth');

    expect(render(lines, 0)).toBe('a (1)\n└─ b   t\n');
  });

  test('draws a version after its bold name, dim, before the count', () => {
    const lines = tree([{ name: 'Bun', version: '1.4.5', count: 2 }]);

    expect(render(lines, 0)).toBe('Bun 1.4.5 (2)\n');
    expect(render(lines, 16)).toBe('\x1b[1mBun\x1b[22m\x1b[2m 1.4.5\x1b[22m (2)\n');
  });

  test('counts the version in the width a node’s text lines up after', () => {
    const lines = tree([
      { name: 'pg', version: '8.23.1', text: ['MIT'] },
      { name: 'pgpass', text: ['ISC'] }
    ]);

    expect(render(lines, 0)).toBe('pg 8.23.1   MIT\npgpass      ISC\n');
  });

  test('shows a name in the look its span gives, padded by the name it stands for', () => {
    const lines = tree([
      {
        name: 'local',
        children: [
          { mark: 'ok', name: 'DB_URL', nameSpan: asVariable('DB_URL'), text: ['set'] },
          { mark: 'ok', name: 'PW', nameSpan: asVariable('PW'), text: ['set'] }
        ]
      }
    ]);

    expect(render(lines, 0)).toBe('local\n├─ ✓ DB_URL   set\n└─ ✓ PW       set\n');
    expect(render(lines, 16)).toContain('\x1b[35mDB_URL\x1b[39m');
  });
});
