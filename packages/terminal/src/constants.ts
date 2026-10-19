// The spinner's named settings: what it is drawn with, the marks it ends with, how wide it is, and
// how fast it moves

/**
 * How many columns the spinner takes, and every mark that ends one: a line's text starts at the
 * same column whether it runs or has ended, so nothing moves.
 */
export const SLOT_WIDTH = 1;

/** How many dots long the snake is, as it weaves through the braille cell's eight. */
export const SNAKE_LENGTH = 4;

/**
 * The mark each ending shows in the slot, and its colour, as `node:util`'s `styleText` names
 * colours. A report that lists what a spinner showed uses these too, so the two read the same.
 *
 * | Key       | Mark | Colour   | When                                     |
 * | --------- | ---- | -------- | ---------------------------------------- |
 * | `succeed` | ✓    | `green`  | It worked                                |
 * | `warn`    | ⚠    | `yellow` | It worked, with something to know        |
 * | `fail`    | ✗    | `red`    | It didn't work                           |
 * | `skip`    | –    | `gray`   | There was nothing to do; its text grey   |
 * | `stopped` | ■    | `gray`   | Stopped before it ended; its text grey   |
 */
export const MARKS = {
  succeed: { mark: '✓', colour: 'green' },
  warn: { mark: '⚠', colour: 'yellow' },
  fail: { mark: '✗', colour: 'red' },
  skip: { mark: '–', colour: 'gray' },
  stopped: { mark: '■', colour: 'gray' }
} as const;

/** How long one frame of the spinner shows, in milliseconds. */
export const FRAME_MS = 80;
