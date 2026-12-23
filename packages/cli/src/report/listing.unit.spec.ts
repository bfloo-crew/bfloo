// `listed`: the first rows as a tree of tables, and a line counting the rest, in the singular for
// one, dim but for the option that writes them, which is a command (as of 2026-12-23)

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import type { TreeEntry } from './grouped-tree.ts';
import { listed } from './listing.ts';

// `count` rows about as many tables, `t00`, `t01`, and so on
function rows(count: number): TreeEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    group: { kind: 'table', name: `t${String(index).padStart(2, '0')}` },
    object: null,
    text: ['x']
  }));
}

describe('listed', () => {
  test('draws nothing for no rows', () => {
    expect(listed([], 3, 'finding')).toEqual([]);
  });

  test('draws every row when there are no more than it shows, with no count line', () => {
    expect(render(listed(rows(2), 2, 'finding'), 0)).toBe('t00   x\nt01   x\n');
  });

  test('draws the first rows and counts the rest, in the plural, saying how to see them', () => {
    const lines = listed(rows(5), 2, 'difference');

    expect(render(lines, 0)).toBe(
      't00   x\nt01   x\nand 3 more differences: --record <file> writes them all\n'
    );
  });

  test('draws the count dim and the option as a command, in colour', () => {
    const text = render(listed(rows(5), 2, 'difference'), 16);

    expect(text).toEndWith(
      '\x1b[2mand 3 more differences: \x1b[22m\x1b[1m--record\x1b[22m\x1b[2m <file> writes them all\x1b[22m\n'
    );
  });

  test('counts one row more than it shows in the singular', () => {
    expect(render(listed(rows(3), 2, 'change'), 0)).toEndWith(
      'and 1 more change: --record <file> writes them all\n'
    );
  });

  test('says the record holds them all when the run writes the record (as of 2026-12-23)', () => {
    const lines = listed(rows(6), 2, 'finding', true);

    expect(render(lines, 0)).toEndWith('and 4 more findings: the record holds them all\n');
    expect(render(lines, 16)).toEndWith(
      '\x1b[2mand 4 more findings: the record holds them all\x1b[22m\n'
    );
  });

  test('says the record holds the one more in the singular', () => {
    expect(render(listed(rows(3), 2, 'change', true), 0)).toEndWith(
      'and 1 more change: the record holds them all\n'
    );
  });

  test('says the same for findings', () => {
    expect(render(listed(rows(6), 2, 'finding'), 0)).toEndWith(
      'and 4 more findings: --record <file> writes them all\n'
    );
  });
});
