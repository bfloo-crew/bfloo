// The tide, pure: how high each column of the spinner is at a frame, how a column settles at the
// height that ends it, and the cells a set of heights is drawn as

import { SLOT_WIDTH, TIDE_LEVELS } from './constants.ts';

/** The highest level a column reaches, full, which a success settles at. */
export const FULL_LEVEL = TIDE_LEVELS.length - 1;

/**
 * Gives the height of each column at a frame: a wave rolling left to right, each column a little
 * behind the one before it.
 *
 * @param frame - The frame's number, counted from 0.
 * @param phase - Where this spinner's wave starts, so spinners shown together don't move in step.
 * @returns A level for each of the {@link SLOT_WIDTH} columns, from 0, empty, to full.
 */
export function waveAt(frame: number, phase: number): number[] {
  return Array.from({ length: SLOT_WIDTH }, (_, column) =>
    Math.round(((Math.sin(frame * 0.6 - column * 0.9 + phase) + 1) / 2) * FULL_LEVEL)
  );
}

/**
 * Moves each column one step toward the height a spinner ends at: up to full for success, down
 * to empty for a failure.
 *
 * @param levels - Each column's level now.
 * @param target - The level every column ends at.
 * @param step - How many levels a column moves in a frame.
 * @returns Each column's level one frame on; the same levels once every column is there.
 */
export function settleToward(levels: readonly number[], target: number, step: number): number[] {
  return levels.map((level) =>
    level < target ? Math.min(target, level + step) : Math.max(target, level - step)
  );
}

/**
 * Draws columns as the braille cells of their levels.
 *
 * @param levels - Each column's level, from 0 to the last of {@link TIDE_LEVELS}.
 * @returns The cells, one a column.
 */
export function cellsOf(levels: readonly number[]): string {
  return levels.map((level) => TIDE_LEVELS[level] ?? TIDE_LEVELS[0]).join('');
}
