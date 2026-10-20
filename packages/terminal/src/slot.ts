// A mark as it sits in the spinner's slot: padded by its measured width to the slot's columns, so
// the text after it starts where a running snake's text does, even for a mark a terminal draws
// wide

import { MARKS, SLOT_WIDTH } from './constants.ts';
import { padTo } from './width.ts';

/**
 * Gives a mark padded to the spinner's slot, uncoloured: a report that lists what a spinner showed
 * lays its marks out with it, so the two read the same.
 *
 * @param key - The mark's key in {@link MARKS}, such as `succeed`.
 * @returns The mark and its padding, {@link SLOT_WIDTH} columns wide.
 */
export function markSlot(key: keyof typeof MARKS): string {
  return padTo(MARKS[key].mark, SLOT_WIDTH);
}
