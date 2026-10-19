// The snake, pure: where a snake of braille dots is at a frame as it weaves through one cell's
// eight dots (along a row, a step down, back along the next), entering from a corner in a fixed
// cycle, top-left, bottom-right, top-right, bottom-left, the cell blank for a frame between passes

import { SNAKE_LENGTH } from './constants.ts';

// Each dot's bit in a braille character, by row then column (Unicode's braille block)
const DOTS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80]
] as const;

// The weave from the top-left corner, as [column, row]: right, down, left, down, right, down, left
const WEAVE: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
  [0, 2],
  [1, 2],
  [1, 3],
  [0, 3]
];

// The corners the snake enters from, in the order it cycles through them, each as the flips that
// turn the weave from the top-left into the weave from it
const CORNERS = [
  { column: false, row: false },
  { column: true, row: true },
  { column: true, row: false },
  { column: false, row: true }
] as const;

/** How many frames one pass takes: the snake in, through, and out, its last frame blank. */
export const PASS_FRAMES = WEAVE.length + SNAKE_LENGTH;

// How many frames before the cycle of corners begins again
const CYCLE_FRAMES = PASS_FRAMES * CORNERS.length;

/**
 * Draws the snake at a frame: its dots in the cell, as one braille character.
 *
 * @param frame - The frame's number, counted from 0; any number, the cycle repeating.
 * @returns The braille character, blank (`⠀`) on a pass's last frame.
 */
export function snakeAt(frame: number): string {
  // 1. Where the frame falls: which corner's pass, and where the head is in it
  const inCycle = ((frame % CYCLE_FRAMES) + CYCLE_FRAMES) % CYCLE_FRAMES;
  const corner = CORNERS[Math.floor(inCycle / PASS_FRAMES)] ?? CORNERS[0];
  const head = inCycle % PASS_FRAMES;

  // 2. The dots of the body, head and the dots behind it that are in the cell, as that corner
  // turns the weave
  let bits = 0;
  for (let at = head - SNAKE_LENGTH + 1; at <= head; at += 1) {
    const dot = WEAVE[at];
    if (dot !== undefined) {
      const column = corner.column ? 1 - dot[0] : dot[0];
      const row = corner.row ? 3 - dot[1] : dot[1];
      bits |= DOTS[row]?.[column] ?? 0;
    }
  }
  return String.fromCharCode(0x2800 + bits);
}

/**
 * Says whether a frame is a pass's last, the cell blank between passes: where an ending task's
 * snake has left, for its mark to take its place.
 *
 * @param frame - The frame's number, counted from 0.
 * @returns `true` on a pass's last frame.
 */
export function betweenPasses(frame: number): boolean {
  return ((frame % PASS_FRAMES) + PASS_FRAMES) % PASS_FRAMES === PASS_FRAMES - 1;
}
