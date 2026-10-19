// The tide, pure: a wave across three columns, each column settling toward a level, and the
// braille cells levels are drawn as

import { describe, expect, test } from 'bun:test';

import { cellsOf, settleToward, waveAt } from './tide.ts';

describe('waveAt', () => {
  test('rolls a wave left to right, one level a column, each frame on', () => {
    expect([0, 1, 2, 3].map((frame) => waveAt(frame, 0))).toEqual([
      [4, 1, 0],
      [6, 3, 0],
      [8, 5, 2],
      [8, 7, 4]
    ]);
  });

  test('starts another phase elsewhere in the wave', () => {
    expect(waveAt(0, 1.3)).toEqual([8, 6, 2]);
  });
});

describe('settleToward', () => {
  test.each([
    { toward: 'full', target: 8, step: 1, levels: [4, 1, 0], next: [5, 2, 1] },
    { toward: 'empty', target: 0, step: 1, levels: [4, 1, 0], next: [3, 0, 0] },
    { toward: 'empty, fast', target: 0, step: 3, levels: [4, 1, 0], next: [1, 0, 0] },
    { toward: 'a level reached', target: 4, step: 1, levels: [4, 4, 4], next: [4, 4, 4] }
    // Each row's levels are copied out of the table, which Bun hands back read-only
  ])('moves each column a step toward $toward', ({ target, step, levels, next }) => {
    expect(settleToward(levels, target, step)).toEqual([...next]);
  });
});

describe('cellsOf', () => {
  test('draws each level as its braille cell, empty to full', () => {
    expect(cellsOf([0, 4, 8])).toBe('⠀⣤⣿');
  });
});
