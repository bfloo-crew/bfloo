// `nodes`: every value of a document with its path, in the order it is written

import { describe, expect, test } from 'bun:test';

import { nodes } from './nodes.ts';

describe('nodes', () => {
  test('gives a scalar as the one value, at the empty path', () => {
    expect(nodes('text')).toEqual([{ path: [], node: 'text' }]);
  });

  test('gives the value itself first, then each entry and item in the order written', () => {
    expect(nodes({ a: [1, { b: 2 }], c: 3 })).toEqual([
      { path: [], node: { a: [1, { b: 2 }], c: 3 } },
      { path: ['a'], node: [1, { b: 2 }] },
      { path: ['a', 0], node: 1 },
      { path: ['a', 1], node: { b: 2 } },
      { path: ['a', 1, 'b'], node: 2 },
      { path: ['c'], node: 3 }
    ]);
  });

  test('starts the paths from the one given', () => {
    expect(nodes(1, ['x', 2])).toEqual([{ path: ['x', 2], node: 1 }]);
  });
});
