// What a tool printed, made safe to read and to show: the terminal's control codes removed, so
// colour never hides a line from what reads it, and a name a test chose never moves the cursor,
// retitles the window or paints over the report

import { withoutEscapes } from '@bfloo/terminal';

/**
 * Removes every terminal control code from text: the escape sequences (`withoutEscapes`, in
 * `@bfloo/terminal`, which is the one grammar of them: colours, cursor moves, window titles and
 * the rest), then the other control characters, keeping only newlines, carriage returns and tabs.
 *
 * @param text - What a tool printed.
 * @returns The text without its control codes.
 */
export function withoutControlCodes(text: string): string {
  // The escape sequences first, as a lone control character taken out first would split one
  // eslint-disable-next-line no-control-regex -- the control characters are what this removes
  return withoutEscapes(text).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}
