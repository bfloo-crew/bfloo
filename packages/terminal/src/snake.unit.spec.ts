// The snake, pure: four dots weaving through one braille cell, entering from top-left,
// bottom-right, top-right and bottom-left in turn, the cell blank between passes

import { describe, expect, test } from 'bun:test';

import { betweenPasses, PASS_FRAMES, snakeAt } from './snake.ts';

describe('snakeAt', () => {
  test.each([
    { corner: 'top-left', from: 0, pass: '⠁⠉⠙⠛⠞⠶⢦⣤⣠⣀⡀⠀' },
    { corner: 'bottom-right', from: 12, pass: '⢀⣀⣄⣤⡴⠶⠳⠛⠋⠉⠈⠀' },
    { corner: 'top-right', from: 24, pass: '⠈⠉⠋⠛⠳⠶⡴⣤⣄⣀⢀⠀' },
    { corner: 'bottom-left', from: 36, pass: '⡀⣀⣠⣤⢦⠶⠞⠛⠙⠉⠁⠀' }
  ])('weaves in from the $corner corner and out again', ({ from, pass }) => {
    expect(Array.from({ length: PASS_FRAMES }, (_, step) => snakeAt(from + step)).join('')).toBe(
      pass
    );
  });

  test('starts the cycle again after the fourth corner, before the first as after', () => {
    expect([snakeAt(48), snakeAt(-1), snakeAt(-12)]).toEqual(['⠁', '⠀', '⡀']);
  });
});

describe('betweenPasses', () => {
  test.each([
    { frame: 10, between: false },
    { frame: 11, between: true },
    { frame: 12, between: false },
    { frame: 47, between: true }
  ])('says frame $frame is between passes: $between', ({ frame, between }) => {
    expect(betweenPasses(frame)).toBe(between);
  });
});
