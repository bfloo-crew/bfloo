// `listed`: the first rows as a tree of tables, and a dim line counting the rest, in the singular
// for one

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

  test('draws the first rows and counts the rest dim, in the plural', () => {
    const lines = listed(rows(5), 2, 'difference');

    expect(render(lines, 0)).toBe('t00   x\nt01   x\nand 3 more differences in the record\n');
    expect(render(lines, 16)).toContain('\x1b[2mand 3 more differences in the record\x1b[22m');
  });

  test('counts one row more than it shows in the singular', () => {
    expect(render(listed(rows(3), 2, 'change'), 0)).toEndWith('and 1 more change in the record\n');
  });
});
