// How a label is shown: its text and look on a stream in colour, and on one without, one place for
// both the wrapper, which measures it, and the painter, which draws it

import { BADGES } from './constants.ts';
import type { Colours, Label, LookedText } from './types.ts';

/**
 * The text a label is shown as: with colour, the word with a space each side in the badge look of
 * its tone; without, the word between two middle dots and a space each side (`· failed ·`), in no
 * look.
 *
 * @param label - The label.
 * @param colours - How many colours the stream shows (`coloursOf`).
 * @returns The text, and its look where it has one, the text made safe by the caller.
 */
export function labelShown({ label, tone }: Label, colours: Colours): LookedText | string {
  return colours === 0 ? `· ${label} ·` : { text: ` ${label} `, look: BADGES[tone] };
}
