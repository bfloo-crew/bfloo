// The text that puts a problem right, as every command shows it: `Fix:` and each line to write
// behind a dim edge, never wrapped, as it is copied

import { edged } from './layout.ts';
import type { Line } from './types.ts';

/** The word that opens a fix. */
const FIX_WORD = 'Fix:';

/**
 * The lines of a fix: `Fix:`, then each line of the text to write behind the dim edge
 * (`edged`), never wrapped, so it can be copied as it is.
 *
 * @param fix - The text to write, a line each.
 * @returns The lines. None for no text.
 */
export function fixLines(fix: readonly string[]): Line[] {
  return fix.length === 0 ? [] : [[FIX_WORD], ...fix.map(edged)];
}
